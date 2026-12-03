import { describe, expect, it } from 'vitest'
import { BLE_CHUNK_SIZE, BLE_PROFILES, BleTransport, buildBleRequestOptions, chunkBytes, findUart, noUartError, shortUuid } from '../BleTransport'
import { TransportError } from '../Transport'

// ------------------------------------------------------------- Web Bluetooth falso

class FakeChar extends EventTarget {
  readonly uuid: string
  readonly properties: BluetoothCharacteristicProperties
  value: DataView | null = null
  notifying = false
  readonly writes: { method: string; bytes: number[] }[] = []
  readonly withoutResponse: boolean
  private busy = false

  constructor(
    uuid: string,
    opts: { writeWithoutResponse?: boolean; hasNewMethods?: boolean; props?: Partial<BluetoothCharacteristicProperties> } = {},
  ) {
    super()
    this.uuid = uuid
    this.withoutResponse = opts.writeWithoutResponse ?? true
    this.properties = { read: true, write: true, writeWithoutResponse: this.withoutResponse, notify: true, indicate: false, ...opts.props }
    if (opts.hasNewMethods === false) {
      // Chrome viejo: solo writeValue
      Object.defineProperty(this, 'writeValueWithoutResponse', { value: undefined })
      Object.defineProperty(this, 'writeValueWithResponse', { value: undefined })
    }
  }

  private async record(method: string, data: BufferSource) {
    // Simula "GATT operation already in progress" si se escribe en paralelo
    if (this.busy) throw new DOMException('GATT operation already in progress.', 'NetworkError')
    this.busy = true
    await new Promise((r) => setTimeout(r, 1))
    const view = data instanceof ArrayBuffer ? new Uint8Array(data) : new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
    this.writes.push({ method, bytes: [...view] })
    this.busy = false
  }

  writeValue(data: BufferSource) {
    return this.record('writeValue', data)
  }
  writeValueWithResponse(data: BufferSource) {
    return this.record('withResponse', data)
  }
  writeValueWithoutResponse(data: BufferSource) {
    return this.record('withoutResponse', data)
  }
  async startNotifications() {
    this.notifying = true
    return this as unknown as BluetoothRemoteGATTCharacteristic
  }
  async stopNotifications() {
    this.notifying = false
    return this as unknown as BluetoothRemoteGATTCharacteristic
  }
  /** El módulo manda bytes al navegador */
  notify(bytes: number[]) {
    this.value = new DataView(new Uint8Array(bytes).buffer)
    this.dispatchEvent(new Event('characteristicvaluechanged'))
  }
}

class FakeService {
  readonly uuid: string
  readonly chars: Map<string, FakeChar>
  constructor(uuid: string, chars: FakeChar[]) {
    this.uuid = uuid
    this.chars = new Map(chars.map((c) => [c.uuid, c]))
    // Como en Chrome: cada característica sabe a qué servicio pertenece
    for (const c of chars) Object.defineProperty(c, 'service', { value: this, configurable: true })
  }
  async getCharacteristic(uuid: BluetoothCharacteristicUUID) {
    const c = this.chars.get(norm(uuid))
    if (!c) throw new DOMException('No Characteristics matching UUID found in Service.', 'NotFoundError')
    return c as unknown as BluetoothRemoteGATTCharacteristic
  }
  async getCharacteristics() {
    return [...this.chars.values()] as unknown as BluetoothRemoteGATTCharacteristic[]
  }
}

function norm(uuid: BluetoothServiceUUID): string {
  return typeof uuid === 'number' ? `0000${uuid.toString(16).padStart(4, '0')}-0000-1000-8000-00805f9b34fb` : uuid.toLowerCase()
}

class FakeDevice extends EventTarget {
  readonly id = 'dev1'
  readonly name: string
  readonly gatt: BluetoothRemoteGATTServer
  readonly services: Map<string, FakeService>
  connected = false
  /** Servicios que la página declaró en optionalServices (Chrome solo deja ver esos) */
  allowed: Set<string> | null = null

  constructor(name: string, services: FakeService[]) {
    super()
    this.name = name
    this.services = new Map(services.map((s) => [s.uuid, s]))
    this.gatt = makeGatt(this)
  }

  /** El módulo se apaga o se aleja */
  drop() {
    this.connected = false
    this.dispatchEvent(new Event('gattserverdisconnected'))
  }
}

function makeGatt(dev: FakeDevice): BluetoothRemoteGATTServer {
  const gatt: BluetoothRemoteGATTServer = {
    get connected() {
      return dev.connected
    },
    device: dev as unknown as BluetoothDevice,
    async connect() {
      dev.connected = true
      return gatt
    },
    disconnect() {
      if (!dev.connected) return
      dev.connected = false
      dev.dispatchEvent(new Event('gattserverdisconnected'))
    },
    async getPrimaryService(uuid: BluetoothServiceUUID) {
      if (!dev.connected) throw new DOMException('GATT Server is disconnected. Cannot retrieve services.', 'NetworkError')
      if (dev.allowed && !dev.allowed.has(norm(uuid))) {
        throw new DOMException("Origin is not allowed to access the service. Tip: Add the service UUID to 'optionalServices'.", 'SecurityError')
      }
      const s = dev.services.get(norm(uuid))
      if (!s) throw new DOMException(`No Services matching UUID ${norm(uuid)} found in Device.`, 'NotFoundError')
      return s as unknown as BluetoothRemoteGATTService
    },
    async getPrimaryServices() {
      const list = [...dev.services.values()].filter((s) => !dev.allowed || dev.allowed.has(s.uuid))
      if (!list.length) throw new DOMException('No Services found in device.', 'NotFoundError')
      return list as unknown as BluetoothRemoteGATTService[]
    },
  }
  return gatt
}

function fakeBluetooth(device: FakeDevice | Error) {
  const calls: RequestDeviceOptions[] = []
  const bt = {
    calls,
    async requestDevice(opts: RequestDeviceOptions) {
      calls.push(opts)
      if (device instanceof Error) throw device
      device.allowed = new Set((opts.optionalServices ?? []).map(norm))
      return device as unknown as BluetoothDevice
    },
  }
  return bt as unknown as Bluetooth & { calls: RequestDeviceOptions[] }
}

const HM10 = norm(0xffe0)
const HM10_CHAR = norm(0xffe1)
const NUS = '6e400001-b5a3-f393-e0a9-e50e24dcca9e'
const NUS_RX = '6e400002-b5a3-f393-e0a9-e50e24dcca9e'
const NUS_TX = '6e400003-b5a3-f393-e0a9-e50e24dcca9e'

function setup(device: FakeDevice | Error) {
  const data: string[] = []
  const closes: (string | undefined)[] = []
  const bluetooth = fakeBluetooth(device)
  const t = new BleTransport({ onData: (c) => data.push(c), onClose: (r) => closes.push(r) }, { bluetooth, os: 'mac' })
  return { t, data, closes, bluetooth }
}

// ------------------------------------------------------------- pruebas

describe('chunkBytes', () => {
  it('trocea en paquetes de 20 bytes', () => {
    const bytes = new TextEncoder().encode('$SET,vrecta,120*4A\n$SET,kd,4.2*00\n')
    const parts = chunkBytes(bytes)
    expect(parts.every((p) => p.length <= BLE_CHUNK_SIZE)).toBe(true)
    expect(parts.map((p) => p.length)).toEqual([20, 14])
    expect(new TextDecoder().decode(new Uint8Array(parts.flatMap((p) => [...p])))).toBe('$SET,vrecta,120*4A\n$SET,kd,4.2*00\n')
  })

  it('cadena vacía = sin paquetes', () => {
    expect(chunkBytes(new Uint8Array(0))).toEqual([])
  })
})

describe('BleTransport', () => {
  it('pide todos los dispositivos con los servicios UART en optionalServices', async () => {
    const char = new FakeChar(HM10_CHAR)
    const { t, bluetooth } = setup(new FakeDevice('BT05', [new FakeService(HM10, [char])]))
    await t.connect()
    const opts = bluetooth.calls[0]
    expect(opts.acceptAllDevices).toBe(true)
    expect(opts.optionalServices).toContain(0xffe0)
    expect(opts.optionalServices).toContain(NUS)
    expect(buildBleRequestOptions().filters).toBeUndefined()
    expect(t.label).toBe('BT05 · Bluetooth LE')
    expect(char.notifying).toBe(true)
  })

  it('elige el perfil disponible (Nordic UART)', async () => {
    const rx = new FakeChar(NUS_RX)
    const tx = new FakeChar(NUS_TX)
    const { t } = setup(new FakeDevice('nRF', [new FakeService(NUS, [rx, tx])]))
    await t.connect()
    expect(t.profile?.name).toBe('Nordic UART')
    await t.write('$GET*47\n')
    expect(rx.writes.length).toBe(1)
    expect(tx.writes.length).toBe(0)
  })

  it('escribe en serie, troceado, con writeValueWithoutResponse', async () => {
    const char = new FakeChar(HM10_CHAR)
    const { t } = setup(new FakeDevice('HMSoft', [new FakeService(HM10, [char])]))
    await t.connect()
    const a = '$SET,vrecta,120*4A\n'
    const b = '$SET,velocidadMaxima,255*11\n'
    // Sin await entre las dos: deben salir en orden y sin escrituras simultáneas
    await Promise.all([t.write(a), t.write(b)])
    expect(char.writes.every((w) => w.method === 'withoutResponse')).toBe(true)
    expect(char.writes.every((w) => w.bytes.length <= 20)).toBe(true)
    const sent = new TextDecoder().decode(new Uint8Array(char.writes.flatMap((w) => w.bytes)))
    expect(sent).toBe(a + b)
  })

  it('usa writeValueWithResponse si el módulo no acepta sin respuesta', async () => {
    const char = new FakeChar(HM10_CHAR, { writeWithoutResponse: false })
    const { t } = setup(new FakeDevice('JDY-08', [new FakeService(HM10, [char])]))
    await t.connect()
    await t.write('$STOP*0F\n')
    expect(char.writes[0].method).toBe('withResponse')
  })

  it('Chrome viejo (solo writeValue) también funciona', async () => {
    const char = new FakeChar(HM10_CHAR, { hasNewMethods: false })
    const { t } = setup(new FakeDevice('CC41-A', [new FakeService(HM10, [char])]))
    await t.connect()
    await t.write('$STOP*0F\n')
    expect(char.writes[0].method).toBe('writeValue')
  })

  it('reensambla notificaciones partidas (incluso un carácter UTF-8 a la mitad)', async () => {
    const char = new FakeChar(HM10_CHAR)
    const { t, data } = setup(new FakeDevice('BT05', [new FakeService(HM10, [char])]))
    await t.connect()
    const bytes = [...new TextEncoder().encode('$L,Listo á*00\n')]
    const cut = bytes.indexOf(0xc3) + 1 // parte la "á" (0xC3 0xA1)
    char.notify(bytes.slice(0, cut))
    char.notify(bytes.slice(cut))
    expect(data.join('')).toBe('$L,Listo á*00\n')
    expect(data.join('')).not.toContain('�')
  })

  it('avisa si el módulo se desconecta solo', async () => {
    const dev = new FakeDevice('BT05', [new FakeService(HM10, [new FakeChar(HM10_CHAR)])])
    const { t, closes } = setup(dev)
    await t.connect()
    dev.drop()
    await new Promise((r) => setTimeout(r, 5))
    expect(closes.length).toBe(1)
    expect(closes[0]).toContain('Se perdió la conexión Bluetooth LE')
    await expect(t.write('x')).rejects.toBeInstanceOf(TransportError)
  })

  it('si el módulo se cae mientras conecta, solo falla connect() (sin aviso de conexión perdida)', async () => {
    const char = new FakeChar(HM10_CHAR)
    const dev = new FakeDevice('BT05', [new FakeService(HM10, [char])])
    char.startNotifications = async () => {
      dev.drop()
      throw new DOMException('GATT Server is disconnected. Cannot perform GATT operations.', 'NetworkError')
    }
    const { t, closes } = setup(dev)
    await expect(t.connect()).rejects.toMatchObject({ code: 'open-failed' })
    await new Promise((r) => setTimeout(r, 5))
    expect(closes).toEqual([])
  })

  it('disconnect() cierra limpio, sin motivo de error y una sola vez', async () => {
    const char = new FakeChar(HM10_CHAR)
    const dev = new FakeDevice('BT05', [new FakeService(HM10, [char])])
    const { t, closes } = setup(dev)
    await t.connect()
    await t.disconnect()
    await t.disconnect()
    expect(closes).toEqual([undefined])
    expect(dev.connected).toBe(false)
    expect(char.notifying).toBe(false)
  })

  it('sin servicio UART conocido: error no-service y se desconecta', async () => {
    const dev = new FakeDevice('Audífonos', [new FakeService(norm(0x180f), [])])
    const { t } = setup(dev)
    await expect(t.connect()).rejects.toMatchObject({ code: 'no-service' })
    expect(dev.connected).toBe(false)
  })

  it('traduce el adaptador apagado y la cancelación', async () => {
    const off = setup(new DOMException('Bluetooth adapter not available.', 'NotFoundError'))
    await expect(off.t.connect()).rejects.toMatchObject({ code: 'adapter-off' })
    const cancel = setup(new DOMException('User cancelled the requestDevice() chooser.', 'NotFoundError'))
    await expect(cancel.t.connect()).rejects.toMatchObject({ code: 'cancelled' })
  })

  it('sin Web Bluetooth: unsupported', async () => {
    const t = new BleTransport({ onData: () => {}, onClose: () => {} }, { bluetooth: null })
    await expect(t.connect()).rejects.toMatchObject({ code: 'unsupported' })
  })
})

describe('BleTransport: reintento y cancelación', () => {
  const gattFails = (dev: FakeDevice, errors: Error[]) => {
    const connect = dev.gatt.connect.bind(dev.gatt)
    let calls = 0
    dev.gatt.connect = async () => {
      calls++
      const e = errors.shift()
      if (e) throw e
      return connect()
    }
    return () => calls
  }
  const netError = () => new DOMException('Connection failed for unknown reason.', 'NetworkError')

  it('si gatt.connect() falla una vez con NetworkError, reintenta y conecta', async () => {
    const char = new FakeChar(HM10_CHAR)
    const dev = new FakeDevice('BT05', [new FakeService(HM10, [char])])
    const calls = gattFails(dev, [netError()])
    const progress: string[] = []
    const t = new BleTransport(
      { onData: () => {}, onClose: () => {} },
      { bluetooth: fakeBluetooth(dev), os: 'mac', retryDelaysMs: [1], onProgress: (text) => progress.push(text) },
    )
    await t.connect()
    expect(calls()).toBe(2)
    expect(progress).toEqual(['No respondió. Intento 2 de 2…'])
    expect(char.notifying).toBe(true)
  })

  it('solo un reintento: si vuelve a fallar, open-failed', async () => {
    const dev = new FakeDevice('BT05', [new FakeService(HM10, [new FakeChar(HM10_CHAR)])])
    const calls = gattFails(dev, [netError(), netError(), netError()])
    const t = new BleTransport({ onData: () => {}, onClose: () => {} }, { bluetooth: fakeBluetooth(dev), os: 'mac', retryDelaysMs: [1] })
    await expect(t.connect()).rejects.toMatchObject({ code: 'open-failed' })
    expect(calls()).toBe(2)
  })

  it('cancelar durante la espera: aborta y no queda conectado', async () => {
    const dev = new FakeDevice('BT05', [new FakeService(HM10, [new FakeChar(HM10_CHAR)])])
    const calls = gattFails(dev, [netError()])
    const ac = new AbortController()
    const t = new BleTransport(
      { onData: () => {}, onClose: () => {} },
      { bluetooth: fakeBluetooth(dev), retryDelaysMs: [10_000], signal: ac.signal, onProgress: () => ac.abort() },
    )
    await expect(t.connect()).rejects.toMatchObject({ code: 'aborted' })
    expect(calls()).toBe(1)
    expect(dev.connected).toBe(false)
  })

  it('beforeOpen va después de la lista y antes de gatt.connect()', async () => {
    const dev = new FakeDevice('BT05', [new FakeService(HM10, [new FakeChar(HM10_CHAR)])])
    const bluetooth = fakeBluetooth(dev)
    let state: { listed: number; connected: boolean } | null = null
    const t = new BleTransport(
      { onData: () => {}, onClose: () => {} },
      {
        bluetooth,
        beforeOpen: async () => {
          state = { listed: bluetooth.calls.length, connected: dev.connected }
        },
      },
    )
    await t.connect()
    expect(state).toEqual({ listed: 1, connected: false })
  })

  it('cancelar con startNotifications() colgado: termina de inmediato y suelta GATT', async () => {
    const char = new FakeChar(HM10_CHAR)
    // Algunos clones en macOS nunca responden
    char.startNotifications = () => new Promise<BluetoothRemoteGATTCharacteristic>(() => {})
    const dev = new FakeDevice('BT05', [new FakeService(HM10, [char])])
    const ac = new AbortController()
    const t = new BleTransport({ onData: () => {}, onClose: () => {} }, { bluetooth: fakeBluetooth(dev), signal: ac.signal })
    const p = t.connect()
    await new Promise((r) => setTimeout(r, 5))
    expect(dev.connected).toBe(true)
    ac.abort()
    await expect(p).rejects.toMatchObject({ code: 'aborted' })
    expect(dev.connected).toBe(false)
  })

  it('beforeOpen recibe la huella del módulo (su id)', async () => {
    const dev = new FakeDevice('BT05', [new FakeService(HM10, [new FakeChar(HM10_CHAR)])])
    const keys: string[] = []
    const t = new BleTransport(
      { onData: () => {}, onClose: () => {} },
      { bluetooth: fakeBluetooth(dev), beforeOpen: async (key) => void keys.push(key) },
    )
    await t.connect()
    expect(keys).toEqual(['ble:dev1'])
    expect(t.linkKey).toBe('ble:dev1')
  })

  it('un segundo disconnect() espera el mismo cierre', async () => {
    const char = new FakeChar(HM10_CHAR)
    const dev = new FakeDevice('BT05', [new FakeService(HM10, [char])])
    const { t, closes } = setup(dev)
    await t.connect()
    let finish: () => void = () => {}
    char.stopNotifications = () =>
      new Promise<BluetoothRemoteGATTCharacteristic>((r) => {
        finish = () => r(char as unknown as BluetoothRemoteGATTCharacteristic)
      })
    const first = t.disconnect()
    expect(t.closing).toBe(true)
    let secondDone = false
    const second = t.disconnect().then(() => {
      secondDone = true
    })
    await new Promise((r) => setTimeout(r, 5))
    expect(secondDone).toBe(false)
    finish()
    await Promise.all([first, second])
    expect(closes).toEqual([undefined])
    expect(dev.connected).toBe(false)
  })
})

// ------------------------------------------------------------- módulos chinos (BT04-A y clones)

const u = (n: number) => norm(n)
/** Solo notifica (TX del módulo) */
const notifyOnly = (uuid: string) => new FakeChar(uuid, { props: { write: false, writeWithoutResponse: false, notify: true } })
/** Solo recibe (RX del módulo) */
const writeOnly = (uuid: string) => new FakeChar(uuid, { props: { read: false, notify: false, write: true, writeWithoutResponse: true } })

describe('BleTransport: perfiles de módulos chinos', () => {
  it('pide en optionalServices todos los servicios de los perfiles (también los de escritura aparte) y Device Information', () => {
    const opts = buildBleRequestOptions()
    expect(opts.acceptAllDevices).toBe(true)
    const listed = new Set((opts.optionalServices ?? []).map(norm))
    for (const p of BLE_PROFILES) {
      expect(listed.has(norm(p.service))).toBe(true)
      if (p.writeService !== undefined) expect(listed.has(norm(p.writeService))).toBe(true)
    }
    for (const svc of [0xffe0, 0xffe5, 0xfff0, 0x180a, NUS, '49535343-fe7d-4ae5-8fa9-9fafd205e455']) expect(listed.has(norm(svc))).toBe(true)
    // Sin repetidos
    expect(listed.size).toBe(opts.optionalServices?.length)
  })

  it('DX-BT04-A: recibe de FFE1 (notify) y escribe en FFE2', async () => {
    const ffe1 = notifyOnly(u(0xffe1))
    const ffe2 = writeOnly(u(0xffe2))
    const { t, data } = setup(new FakeDevice('BT04-A', [new FakeService(HM10, [ffe1, ffe2])]))
    await t.connect()
    expect(t.label).toBe('BT04-A · Bluetooth LE')
    expect(t.profile?.name).toMatch(/^FFE0/)
    expect(ffe1.notifying).toBe(true)
    await t.write('$SET,vrecta,120*4A\n$GET*47\n')
    expect(ffe1.writes).toEqual([])
    expect(ffe2.writes.every((w) => w.method === 'withoutResponse' && w.bytes.length <= BLE_CHUNK_SIZE)).toBe(true)
    expect(new TextDecoder().decode(new Uint8Array(ffe2.writes.flatMap((w) => w.bytes)))).toBe('$SET,vrecta,120*4A\n$GET*47\n')
    ffe1.notify([...new TextEncoder().encode('$L,Listo*00\n')])
    expect(data.join('')).toBe('$L,Listo*00\n')
    expect(t.canWrite).toBe(true)
    expect(t.diagnostics.join('\n')).toMatch(/Dispositivo BLE: "BT04-A"[\s\S]*recibe de ffe1 \(read\/notify\); escribe en ffe2 \(write\/writeNoResp\)/)
  })

  it('HM-10 (FFE1 para todo) sigue escribiendo en FFE1 aunque el perfil prefiera FFE2', async () => {
    const ffe1 = new FakeChar(HM10_CHAR)
    const { t } = setup(new FakeDevice('HMSoft', [new FakeService(HM10, [ffe1])]))
    await t.connect()
    await t.write('$STOP*0F\n')
    expect(ffe1.writes.length).toBe(1)
  })

  it('servicios divididos: escribe en FFE9 (servicio FFE5) y recibe de FFE4 (servicio FFE0)', async () => {
    const ffe4 = notifyOnly(u(0xffe4))
    const ffe9 = writeOnly(u(0xffe9))
    const dev = new FakeDevice('BLE-SPP', [new FakeService(HM10, [ffe4]), new FakeService(u(0xffe5), [ffe9])])
    const { t } = setup(dev)
    await t.connect()
    expect(t.profile?.name).toMatch(/FFE5/)
    expect(ffe4.notifying).toBe(true)
    await t.write('$GET*47\n')
    expect(ffe9.writes.length).toBe(1)
  })

  it('FFF0: escribe en FFF2 y recibe de FFF1', async () => {
    const fff1 = notifyOnly(u(0xfff1))
    const fff2 = writeOnly(u(0xfff2))
    const { t } = setup(new FakeDevice('FSC-BT', [new FakeService(u(0xfff0), [fff1, fff2])]))
    await t.connect()
    await t.write('$GET*47\n')
    expect(fff2.writes.length).toBe(1)
    expect(fff1.notifying).toBe(true)
  })

  it('características distintas a las esperadas: las elige por sus propiedades', async () => {
    const rx = notifyOnly('0000abc1-0000-1000-8000-00805f9b34fb')
    const tx = writeOnly('0000abc2-0000-1000-8000-00805f9b34fb')
    // FFE1 existe pero solo se lee: no sirve para notificar ni para escribir
    const ro = new FakeChar(HM10_CHAR, { props: { notify: false, write: false, writeWithoutResponse: false } })
    const { t } = setup(new FakeDevice('BT04-A', [new FakeService(HM10, [ro, rx, tx])]))
    await t.connect()
    expect(rx.notifying).toBe(true)
    await t.write('$GET*47\n')
    expect(tx.writes.length).toBe(1)
    expect(ro.writes.length).toBe(0)
  })

  it('notificar y escribir en servicios conocidos distintos: los combina', async () => {
    const ffe1 = notifyOnly(HM10_CHAR)
    const fff2 = writeOnly(u(0xfff2))
    const { t } = setup(new FakeDevice('Clon', [new FakeService(HM10, [ffe1]), new FakeService(u(0xfff0), [fff2])]))
    await t.connect()
    expect(t.profile?.name).toMatch(/propiedades/)
    await t.write('$GET*47\n')
    expect(fff2.writes.length).toBe(1)
  })

  it('solo notifica: conecta en modo solo lectura y avisa que los comandos no llegan', async () => {
    const ffe1 = notifyOnly(HM10_CHAR)
    const { t, data } = setup(new FakeDevice('BT04-A', [new FakeService(HM10, [ffe1])]))
    await t.connect()
    expect(t.canWrite).toBe(false)
    expect(t.notices.join(' ')).toMatch(/solo envía datos/)
    ffe1.notify([...new TextEncoder().encode('$T*00\n')])
    expect(data.join('')).toBe('$T*00\n')
    await expect(t.write('$GET*47\n')).rejects.toMatchObject({ code: 'no-service' })
  })

  it('sin perfil conocido: no-service y el detalle lista los servicios visibles (no los que no se pidieron)', async () => {
    const dev = new FakeDevice('BT04-A', [
      new FakeService(HM10, [new FakeChar(u(0xffe3), { props: { notify: false, write: false, writeWithoutResponse: false } })]),
      new FakeService(u(0x180a), [new FakeChar(u(0x2a29), { props: { notify: false, write: false, writeWithoutResponse: false } })]),
      new FakeService(norm(0x180f), [new FakeChar(u(0x2a19))]),
    ])
    const { t } = setup(dev)
    const err = await t.connect().then(
      () => null,
      (e: unknown) => e as TransportError,
    )
    // Ya eligió su BT04-A: no se le pide "elige el módulo del carrito"
    expect(err).toMatchObject({ code: 'no-service', message: 'Tu BT04-A usa un servicio Bluetooth LE que la página no conoce.' })
    expect(err?.detail).toBe('Servicios BLE visibles: ffe0: ffe3 (read) · 180a: 2a29 (read)')
    expect(err?.hint).toMatch(/copia el diagnóstico/)
    expect(err?.hint).not.toMatch(/Elige el módulo/)
    expect(err?.hint).toMatch(/nRF Connect o LightBlue/)
    expect(t.diagnostics.join('\n')).toContain('Servicios BLE visibles: ffe0: ffe3 (read)')
    // El diagnóstico explica por qué no aparece el servicio real del módulo
    expect(t.diagnostics.join('\n')).toMatch(/solo muestra los servicios que la página conoce/)
    expect(dev.connected).toBe(false)
  })

  it('si el módulo se cae mientras busca los servicios: "no respondió", no "sin servicio"', async () => {
    const dev = new FakeDevice('BT04-A', [new FakeService(HM10, [new FakeChar(HM10_CHAR)])])
    dev.gatt.getPrimaryService = async () => {
      dev.drop()
      throw new DOMException('GATT Server is disconnected. Cannot retrieve services.', 'NetworkError')
    }
    const { t } = setup(dev)
    await expect(t.connect()).rejects.toMatchObject({ code: 'open-failed' })
  })

  it('startNotifications() que nunca responde: sigue tras el tope, con aviso', async () => {
    const char = new FakeChar(HM10_CHAR)
    char.startNotifications = () => new Promise<BluetoothRemoteGATTCharacteristic>(() => {})
    const dev = new FakeDevice('BT04-A', [new FakeService(HM10, [char])])
    const data: string[] = []
    const t = new BleTransport({ onData: (c) => data.push(c), onClose: () => {} }, { bluetooth: fakeBluetooth(dev), os: 'mac', notifyTimeoutMs: 10 })
    await t.connect()
    expect(t.notices.join(' ')).toMatch(/no confirmó las notificaciones/)
    char.notify([...new TextEncoder().encode('$T*00\n')])
    expect(data.join('')).toBe('$T*00\n')
  })

  it('con otro nombre, el error pide elegir el módulo del carrito', () => {
    const e = noUartError('Mi Banda', 'ninguno de los servicios conocidos')
    expect(e.message).toBe('Mi Banda no tiene un servicio UART conocido.')
    expect(e.hint).toMatch(/^Elige el módulo del carrito \(BT04-A/)
    for (const name of ['BT04-A', 'DX-BT04-A', 'BT04-E', 'HMSoft', 'BT05', 'MLT-BT05', 'JDY-08', 'AT-09']) {
      expect(noUartError(name, '').message).toMatch(/^Tu /)
    }
  })

  it('JDY-08: escribe en FFE1, no en FFE2 (en los JDY, FFE2 configura el módulo)', async () => {
    const ffe1 = new FakeChar(HM10_CHAR)
    const ffe2 = writeOnly(u(0xffe2))
    const { t } = setup(new FakeDevice('JDY-08', [new FakeService(HM10, [ffe1, ffe2])]))
    await t.connect()
    await t.write('$GET*47\n')
    expect(ffe1.writes.length).toBe(1)
    expect(ffe2.writes.length).toBe(0)
  })

  it('BT04-A con FFE1 que también acepta escritura: sigue escribiendo en FFE2 (el UART del DX-BT04)', async () => {
    const ffe1 = new FakeChar(HM10_CHAR)
    const ffe2 = writeOnly(u(0xffe2))
    const { t } = setup(new FakeDevice('BT04-A', [new FakeService(HM10, [ffe1, ffe2])]))
    await t.connect()
    await t.write('$GET*47\n')
    expect(ffe2.writes.length).toBe(1)
    expect(ffe1.writes.length).toBe(0)
  })

  it('si el módulo se cae mientras busca una característica (NotFoundError): "se desconectó", no "sin servicio"', async () => {
    const svc = new FakeService(HM10, [notifyOnly(HM10_CHAR), writeOnly(u(0xffe2))])
    const dev = new FakeDevice('BT04-A', [svc])
    const orig = svc.getCharacteristic.bind(svc)
    svc.getCharacteristic = async (x: BluetoothCharacteristicUUID) => {
      dev.drop()
      return orig(x)
    }
    const { t } = setup(dev)
    await expect(t.connect()).rejects.toMatchObject({ code: 'open-failed', message: 'El módulo Bluetooth LE se desconectó mientras se abría la conexión.' })
  })

  it('tras conectar, el diagnóstico lista todos los servicios y características visibles', async () => {
    const ffe1 = notifyOnly(HM10_CHAR)
    const ffe2 = writeOnly(u(0xffe2))
    const dev = new FakeDevice('BT04-A', [new FakeService(HM10, [ffe1, ffe2])])
    const lines: string[] = []
    const t = new BleTransport({ onData: () => {}, onClose: () => {} }, { bluetooth: fakeBluetooth(dev), os: 'mac', onDiagnostic: (l) => lines.push(l) })
    await t.connect()
    await new Promise((r) => setTimeout(r, 5))
    expect(lines.join('\n')).toContain('Servicios BLE visibles: ffe0: ffe1 (read/notify), ffe2 (write/writeNoResp)')
    expect(t.deviceName).toBe('BT04-A')
    expect(t.deviceId).toBe('dev1')
  })

  it('desconectar no se cuelga si stopNotifications() (y la última escritura) nunca responden', async () => {
    const char = new FakeChar(HM10_CHAR)
    const never = () => new Promise<never>(() => {})
    char.startNotifications = never
    char.stopNotifications = never
    const dev = new FakeDevice('BT04-A', [new FakeService(HM10, [char])])
    const closes: (string | undefined)[] = []
    const t = new BleTransport(
      { onData: () => {}, onClose: (r) => closes.push(r) },
      { bluetooth: fakeBluetooth(dev), os: 'mac', notifyTimeoutMs: 10, closeStepTimeoutMs: 20 },
    )
    await t.connect()
    expect(t.notices.join(' ')).toMatch(/no confirmó las notificaciones/)
    // Una escritura con respuesta que el módulo nunca confirma
    char.writeValueWithoutResponse = never
    void t.write('$GET*47\n').catch(() => undefined)
    const r = await Promise.race([t.disconnect().then(() => 'ok'), new Promise((res) => setTimeout(() => res('HANG'), 500))])
    expect(r).toBe('ok')
    expect(closes).toEqual([undefined])
    expect(dev.connected).toBe(false)
  })

  it('findUart sin nada que notifique devuelve null', async () => {
    const dev = new FakeDevice('X', [new FakeService(HM10, [writeOnly(u(0xffe2))])])
    dev.connected = true
    expect(await findUart(dev.gatt)).toBeNull()
  })

  it('shortUuid acorta los UUID del rango Bluetooth SIG', () => {
    expect(shortUuid(0xffe0)).toBe('ffe0')
    expect(shortUuid('0000FFE1-0000-1000-8000-00805F9B34FB')).toBe('ffe1')
    expect(shortUuid(NUS)).toBe(NUS)
  })
})

describe('escritura con un módulo que rechaza FFE1 aunque la declare (BT04-A real)', () => {
  class RejectingChar extends FakeChar {
    override writeValue(): Promise<void> {
      return Promise.reject(new DOMException('GATT operation not permitted.', 'NotSupportedError'))
    }
    override writeValueWithResponse(): Promise<void> {
      return this.writeValue()
    }
    override writeValueWithoutResponse(): Promise<void> {
      return this.writeValue()
    }
  }

  it('cambia a otra característica escribible y se queda con ella', async () => {
    const ffe1 = new RejectingChar(HM10_CHAR)
    const other = new FakeChar(norm(0xffe3), { props: { notify: false } })
    const dev = new FakeDevice('BT04-A', [new FakeService(HM10, [ffe1, other])])
    const { t } = setup(dev)
    await t.connect()
    await t.write('$STOP*00\n')
    await t.write('$SET,kd,4.2*00\n')
    const sent = new TextDecoder().decode(new Uint8Array(other.writes.flatMap((w) => w.bytes)))
    expect(sent).toBe('$STOP*00\n$SET,kd,4.2*00\n')
  })

  it('si solo hay una característica y rechaza un modo, prueba el otro', async () => {
    class NoRespRejects extends FakeChar {
      override writeValueWithoutResponse(): Promise<void> {
        return Promise.reject(new DOMException('GATT operation not permitted.', 'NotSupportedError'))
      }
    }
    const c = new NoRespRejects(HM10_CHAR)
    const { t } = setup(new FakeDevice('HMSoft', [new FakeService(HM10, [c])]))
    await t.connect()
    await t.write('$PING,1*00\n')
    expect(c.writes.map((w) => w.method)).toContain('withResponse')
  })
})
