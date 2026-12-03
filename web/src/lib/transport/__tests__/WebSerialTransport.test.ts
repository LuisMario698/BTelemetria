import { describe, expect, it } from 'vitest'
import { TransportError } from '../Transport'
import { buildRequestOptions, DEFAULT_BAUD, describePort, listKnownPorts, portLinkKey, SPP_UUID, WebSerialTransport } from '../WebSerialTransport'

// ------------------------------------------------------------- Web Serial falso

class FakePort extends EventTarget {
  readonly info: SerialPortInfo
  opened: SerialOptions | null = null
  readable: ReadableStream<Uint8Array> | null = null
  writable: WritableStream<Uint8Array> | null = null
  readonly written: string[] = []
  /** Llamadas a open() y close() */
  openCalls = 0
  closeCalls = 0
  /** Errores de los siguientes open(), en orden (después abre bien) */
  openErrors: Error[] = []
  /** Si existe, open() espera a que se resuelva (open lento de RFCOMM) */
  openGate: Promise<void> | null = null
  /** Si existe, close() espera a que se resuelva (cierre lento de RFCOMM) */
  closeGate: Promise<void> | null = null
  private ctrl: ReadableStreamDefaultController<Uint8Array> | null = null
  private readonly openError: Error | null

  constructor(info: SerialPortInfo = {}, openError: Error | null = null) {
    super()
    this.info = info
    this.openError = openError
  }

  getInfo() {
    return this.info
  }

  async open(options: SerialOptions) {
    this.openCalls++
    if (this.openGate) await this.openGate
    if (this.openError) throw this.openError
    const next = this.openErrors.shift()
    if (next) throw next
    if (this.opened) throw new DOMException('The port is already open.', 'InvalidStateError')
    this.opened = options
    this.readable = new ReadableStream<Uint8Array>({ start: (c) => void (this.ctrl = c) })
    const dec = new TextDecoder()
    this.writable = new WritableStream<Uint8Array>({ write: (chunk) => void this.written.push(dec.decode(chunk)) })
  }

  async close() {
    this.closeCalls++
    if (this.closeGate) await this.closeGate
    if (this.readable?.locked) throw new TypeError('Cannot cancel a locked stream')
    this.opened = null
    this.readable = null
    this.writable = null
  }

  /** El carrito manda texto */
  feed(text: string) {
    this.ctrl?.enqueue(new TextEncoder().encode(text))
  }
}

function fakeSerial(ports: FakePort[] = [], picked?: FakePort | Error) {
  const requests: (SerialPortRequestOptions | undefined)[] = []
  const serial = Object.assign(new EventTarget(), {
    requests,
    async getPorts() {
      return ports as unknown as SerialPort[]
    },
    async requestPort(opts?: SerialPortRequestOptions) {
      requests.push(opts)
      if (!picked) throw new DOMException('No port selected by the user.', 'NotFoundError')
      if (picked instanceof Error) throw picked
      return picked as unknown as SerialPort
    },
  })
  return serial as unknown as Serial & { requests: typeof requests }
}

const tick = () => new Promise((r) => setTimeout(r, 5))
const noEvents = { onData: () => {}, onClose: () => {} }
const networkError = () => new DOMException('Failed to open serial port.', 'NetworkError')
const BT_INFO: SerialPortInfo = { bluetoothServiceClassId: SPP_UUID }

// ------------------------------------------------------------- pruebas

describe('buildRequestOptions', () => {
  it('Bluetooth: filtro SPP', () => {
    expect(buildRequestOptions('bluetooth', true)).toEqual({
      filters: [{ bluetoothServiceClassId: SPP_UUID }],
      allowedBluetoothServiceClassIds: [SPP_UUID],
    })
  })

  it('Todos los puertos: sin filtros pero permitiendo RFCOMM', () => {
    expect(buildRequestOptions('any', true)).toEqual({ allowedBluetoothServiceClassIds: [SPP_UUID] })
  })

  it('Navegador sin filtros Bluetooth (Firefox): nunca manda bluetoothServiceClassId', () => {
    expect(buildRequestOptions('bluetooth', false)).toEqual({})
    expect(buildRequestOptions('any', false)).toEqual({})
  })
})

describe('describePort', () => {
  it('nombra los puertos conocidos', () => {
    expect(describePort({ bluetoothServiceClassId: SPP_UUID })).toBe('Módulo Bluetooth (SPP)')
    expect(describePort({ usbVendorId: 0x1a86, usbProductId: 0x7523 })).toBe('Arduino Nano · USB (CH340)')
    expect(describePort({ usbVendorId: 0x1234, usbProductId: 0x5678 })).toBe('USB 1234:5678')
    expect(describePort({}, 'mac')).toBe('Puerto serie (cu.*)')
    expect(describePort({}, 'windows')).toBe('Puerto COM')
  })
})

describe('portLinkKey', () => {
  it('RFCOMM y los puertos del sistema sin USB son el mismo enlace Bluetooth; cada USB tiene el suyo', () => {
    expect(portLinkKey({ bluetoothServiceClassId: SPP_UUID })).toBe('spp')
    // cu.HC-05 de macOS o el COM saliente de Windows
    expect(portLinkKey({})).toBe('spp')
    expect(portLinkKey({ usbVendorId: 0x1a86, usbProductId: 0x7523 })).toBe('usb:1a86:7523')
    expect(portLinkKey({ usbVendorId: 0x2341, usbProductId: 0x0043 })).not.toBe(portLinkKey({ usbVendorId: 0x1a86, usbProductId: 0x7523 }))
  })
})

describe('listKnownPorts', () => {
  it('pone primero los módulos Bluetooth autorizados', async () => {
    const usb = new FakePort({ usbVendorId: 0x1a86 })
    const bt = new FakePort({ bluetoothServiceClassId: SPP_UUID })
    const list = await listKnownPorts('mac', fakeSerial([usb, bt]))
    expect(list.map((p) => p.label)).toEqual(['Módulo Bluetooth (SPP)', 'Arduino Nano · USB (CH340)'])
    expect(list[0].bluetooth).toBe(true)
  })

  it('numera los módulos SPP repetidos para distinguirlos', async () => {
    const a = new FakePort({ bluetoothServiceClassId: SPP_UUID })
    const b = new FakePort({ bluetoothServiceClassId: SPP_UUID })
    const list = await listKnownPorts('windows', fakeSerial([a, b]))
    expect(list.map((p) => p.label)).toEqual(['Módulo Bluetooth (SPP) · 1', 'Módulo Bluetooth (SPP) · 2'])
  })

  it('si getPorts falla (iframe) devuelve una lista vacía', async () => {
    const serial = fakeSerial()
    serial.getPorts = () => Promise.reject(new DOMException('disallowed by permissions policy', 'SecurityError'))
    expect(await listKnownPorts('mac', serial)).toEqual([])
  })
})

describe('WebSerialTransport', () => {
  it('abre a 9600 baud por defecto, igual que config.h', async () => {
    const port = new FakePort({ usbVendorId: 0x1a86 })
    const serial = fakeSerial([], port)
    const t = new WebSerialTransport('serial', { onData: () => {}, onClose: () => {} }, { serial, os: 'windows' })
    await t.connect()
    expect(DEFAULT_BAUD).toBe(9600)
    expect(port.opened?.baudRate).toBe(9600)
    expect(serial.requests[0]).toEqual({ allowedBluetoothServiceClassIds: [SPP_UUID] })
    expect(t.label).toBe('Arduino Nano · USB (CH340)')
    await t.disconnect()
  })

  it('reconecta a un puerto autorizado sin abrir el selector', async () => {
    const port = new FakePort({ bluetoothServiceClassId: SPP_UUID })
    const serial = fakeSerial([port])
    const t = new WebSerialTransport('bluetooth', { onData: () => {}, onClose: () => {} }, { serial, port: port as unknown as SerialPort })
    await t.connect()
    expect(serial.requests.length).toBe(0)
    expect(port.opened).not.toBeNull()
    await t.disconnect()
  })

  it('recibe datos, escribe y cierra el puerto al desconectar', async () => {
    const port = new FakePort({ bluetoothServiceClassId: SPP_UUID })
    const data: string[] = []
    const closes: (string | undefined)[] = []
    const t = new WebSerialTransport('bluetooth', { onData: (c) => data.push(c), onClose: (r) => closes.push(r) }, { serial: fakeSerial([], port) })
    await t.connect()
    port.feed('$L,hola*00\n')
    await tick()
    expect(data.join('')).toBe('$L,hola*00\n')
    await t.write('$GET*47\n')
    expect(port.written).toEqual(['$GET*47\n'])
    await t.disconnect()
    // close() no falla por el lector bloqueado: el puerto queda cerrado de verdad
    expect(port.opened).toBeNull()
    expect(closes).toEqual([undefined])
  })

  it('el evento disconnect del puerto cierra con motivo', async () => {
    const port = new FakePort({ bluetoothServiceClassId: SPP_UUID })
    const closes: (string | undefined)[] = []
    const t = new WebSerialTransport('bluetooth', { onData: () => {}, onClose: (r) => closes.push(r) }, { serial: fakeSerial([], port) })
    await t.connect()
    port.dispatchEvent(new Event('disconnect'))
    await tick()
    expect(closes).toEqual(['Se perdió la conexión Bluetooth con el carrito. ¿Se apagó o se alejó?'])
  })

  it('traduce la cancelación y el puerto ocupado', async () => {
    const cancel = new WebSerialTransport('bluetooth', { onData: () => {}, onClose: () => {} }, { serial: fakeSerial(), os: 'mac' })
    await expect(cancel.connect()).rejects.toMatchObject({ code: 'cancelled' })

    const busyPort = new FakePort({}, new DOMException('The port is already open.', 'InvalidStateError'))
    const busy = new WebSerialTransport('serial', { onData: () => {}, onClose: () => {} }, { serial: fakeSerial([], busyPort) })
    await expect(busy.connect()).rejects.toMatchObject({ code: 'busy' })
  })

  it('sin Web Serial: unsupported', async () => {
    const t = new WebSerialTransport('serial', { onData: () => {}, onClose: () => {} }, { serial: null })
    await expect(t.connect()).rejects.toMatchObject({ code: 'unsupported' })
  })
})

describe('WebSerialTransport: reintentos de apertura', () => {
  it('Bluetooth: si open() falla 2 veces con NetworkError, el tercer intento conecta', async () => {
    const port = new FakePort(BT_INFO)
    port.openErrors = [networkError(), networkError()]
    const progress: string[] = []
    const t = new WebSerialTransport('bluetooth', noEvents, {
      serial: fakeSerial([], port),
      os: 'mac',
      retryDelaysMs: [5, 5],
      onProgress: (text) => progress.push(text),
    })
    await t.connect()
    expect(port.openCalls).toBe(3)
    expect(port.opened).not.toBeNull()
    expect(progress).toEqual(['No respondió. Intento 2 de 3…', 'No respondió. Intento 3 de 3…'])
    await t.disconnect()
  })

  it('el detalle del navegador va aparte del texto de progreso', async () => {
    const port = new FakePort(BT_INFO)
    port.openErrors = [networkError()]
    const details: (string | undefined)[] = []
    const t = new WebSerialTransport('bluetooth', noEvents, {
      serial: fakeSerial([], port),
      retryDelaysMs: [1, 1],
      onProgress: (_text, detail) => details.push(detail),
    })
    await t.connect()
    expect(details).toEqual(['NetworkError: Failed to open serial port.'])
    await t.disconnect()
  })

  it('si los 3 intentos fallan, lanza el error de mapSerialOpenError', async () => {
    const port = new FakePort(BT_INFO)
    port.openErrors = [networkError(), networkError(), networkError(), networkError()]
    const t = new WebSerialTransport('bluetooth', noEvents, { serial: fakeSerial([], port), os: 'mac', retryDelaysMs: [1, 1] })
    const err = await t.connect().then(
      () => null,
      (e: unknown) => e,
    )
    expect(port.openCalls).toBe(3)
    expect(err).toBeInstanceOf(TransportError)
    // El título dice que ya se reintentó: no es un fallo pasajero
    expect(err).toMatchObject({ code: 'open-failed', message: 'El módulo Bluetooth no respondió después de 3 intentos.' })
    expect((err as TransportError).steps?.[3]).toContain('Ajustes del Sistema')
    expect(port.opened).toBeNull()
  })

  it('InvalidStateError (ya abierto) no se reintenta', async () => {
    const port = new FakePort(BT_INFO)
    port.openErrors = [new DOMException('The port is already open.', 'InvalidStateError')]
    const t = new WebSerialTransport('bluetooth', noEvents, { serial: fakeSerial([], port), retryDelaysMs: [1, 1] })
    await expect(t.connect()).rejects.toMatchObject({ code: 'busy' })
    expect(port.openCalls).toBe(1)
  })

  it('SecurityError no se reintenta', async () => {
    const port = new FakePort(BT_INFO)
    port.openErrors = [new DOMException('Access denied.', 'SecurityError')]
    const t = new WebSerialTransport('bluetooth', noEvents, { serial: fakeSerial([], port), retryDelaysMs: [1, 1] })
    await expect(t.connect()).rejects.toBeInstanceOf(TransportError)
    expect(port.openCalls).toBe(1)
  })

  it('cable USB: no se reintenta', async () => {
    const port = new FakePort({ usbVendorId: 0x1a86 })
    port.openErrors = [networkError()]
    const progress: string[] = []
    const t = new WebSerialTransport('serial', noEvents, {
      serial: fakeSerial([], port),
      os: 'mac',
      retryDelaysMs: [1, 1],
      onProgress: (text) => progress.push(text),
    })
    await expect(t.connect()).rejects.toMatchObject({ code: 'open-failed', message: 'No se pudo abrir el puerto.' })
    expect(port.openCalls).toBe(1)
    expect(progress).toEqual([])
  })

  it('"Puerto serie" con un puerto RFCOMM elegido sí reintenta', async () => {
    const port = new FakePort(BT_INFO)
    port.openErrors = [networkError()]
    const t = new WebSerialTransport('serial', noEvents, { serial: fakeSerial([], port), retryDelaysMs: [1, 1] })
    await t.connect()
    expect(port.openCalls).toBe(2)
    await t.disconnect()
  })

  it('cancelar durante la espera entre intentos aborta sin dejar el puerto abierto', async () => {
    const port = new FakePort(BT_INFO)
    port.openErrors = [networkError(), networkError()]
    const ac = new AbortController()
    const t = new WebSerialTransport('bluetooth', noEvents, {
      serial: fakeSerial([], port),
      retryDelaysMs: [10_000, 10_000],
      retryBudgetMs: 60_000,
      signal: ac.signal,
      onProgress: () => ac.abort(),
    })
    const started = Date.now()
    await expect(t.connect()).rejects.toMatchObject({ code: 'aborted' })
    expect(Date.now() - started).toBeLessThan(1000)
    expect(port.openCalls).toBe(1)
    expect(port.opened).toBeNull()
  })

  it('cancelar con un open() en curso: si abre tarde, se cierra; la siguiente conexión espera y abre', async () => {
    const port = new FakePort(BT_INFO)
    let release: () => void = () => {}
    port.openGate = new Promise<void>((r) => {
      release = r
    })
    const ac = new AbortController()
    const t = new WebSerialTransport('bluetooth', noEvents, { serial: fakeSerial([], port), signal: ac.signal })
    const p = t.connect()
    await tick()
    ac.abort()
    await expect(p).rejects.toMatchObject({ code: 'aborted' })

    // La siguiente conexión al mismo puerto espera a que el open() cancelado se cierre
    const t2 = new WebSerialTransport('bluetooth', noEvents, { serial: fakeSerial([port]), port: port as unknown as SerialPort })
    const p2 = t2.connect()
    await tick()
    expect(port.openCalls).toBe(1)
    port.openGate = null
    release()
    await p2
    expect(port.closeCalls).toBe(1)
    expect(port.openCalls).toBe(2)
    expect(port.opened).not.toBeNull()
    await t2.disconnect()
  })

  it('beforeOpen va después del selector y antes de abrir', async () => {
    const port = new FakePort(BT_INFO)
    const order: string[] = []
    const serial = fakeSerial([], port)
    const requestPort = serial.requestPort.bind(serial)
    serial.requestPort = async (o) => {
      order.push('selector')
      return requestPort(o)
    }
    const open = port.open.bind(port)
    port.open = async (o) => {
      order.push('open')
      return open(o)
    }
    const t = new WebSerialTransport('bluetooth', noEvents, {
      serial,
      beforeOpen: async () => {
        order.push('beforeOpen')
        await tick()
      },
    })
    await t.connect()
    expect(order).toEqual(['selector', 'beforeOpen', 'open'])
    await t.disconnect()
  })

  it('puerto ya autorizado: beforeOpen va antes de open, sin selector', async () => {
    const port = new FakePort(BT_INFO)
    const serial = fakeSerial([port])
    let openedBefore: boolean | null = null
    const t = new WebSerialTransport('bluetooth', noEvents, {
      serial,
      port: port as unknown as SerialPort,
      beforeOpen: async () => {
        openedBefore = port.openCalls > 0
      },
    })
    await t.connect()
    expect(openedBefore).toBe(false)
    expect(serial.requests.length).toBe(0)
    await t.disconnect()
  })

  it('cancelar durante beforeOpen no abre el puerto', async () => {
    const port = new FakePort(BT_INFO)
    const ac = new AbortController()
    const t = new WebSerialTransport('bluetooth', noEvents, {
      serial: fakeSerial([], port),
      signal: ac.signal,
      beforeOpen: () => new Promise<void>(() => ac.abort()),
    })
    await expect(t.connect()).rejects.toMatchObject({ code: 'aborted' })
    expect(port.openCalls).toBe(0)
  })

  it('con fallos lentos (carrito apagado o lejos) deja de reintentar al pasar el tope de tiempo', async () => {
    const port = new FakePort(BT_INFO)
    port.openErrors = [networkError(), networkError(), networkError()]
    const open = port.open.bind(port)
    port.open = async (o) => {
      await new Promise((r) => setTimeout(r, 40))
      return open(o)
    }
    const progress: string[] = []
    const t = new WebSerialTransport('bluetooth', noEvents, {
      serial: fakeSerial([], port),
      os: 'mac',
      retryDelaysMs: [1, 1],
      // El 1º falla a los ~40 ms: cabe otro intento. El 2º falla a los ~80 ms: ya no
      retryBudgetMs: 65,
      onProgress: (text) => progress.push(text),
    })
    await expect(t.connect()).rejects.toMatchObject({ code: 'open-failed', message: 'El módulo Bluetooth no respondió después de 2 intentos.' })
    expect(port.openCalls).toBe(2)
    expect(progress).toEqual(['No respondió. Intento 2 de 3…'])
  })

  it('un solo intento lento: el error no dice "intentos"', async () => {
    const port = new FakePort(BT_INFO)
    port.openErrors = [networkError()]
    const open = port.open.bind(port)
    port.open = async (o) => {
      await new Promise((r) => setTimeout(r, 30))
      return open(o)
    }
    const t = new WebSerialTransport('bluetooth', noEvents, { serial: fakeSerial([], port), os: 'mac', retryDelaysMs: [1, 1], retryBudgetMs: 10 })
    await expect(t.connect()).rejects.toMatchObject({ message: 'El módulo Bluetooth no respondió.' })
    expect(port.openCalls).toBe(1)
  })

  it('cu.HC-05 de macOS (puerto del sistema, sin USB) también reintenta', async () => {
    const port = new FakePort({})
    port.openErrors = [networkError()]
    const t = new WebSerialTransport('serial', noEvents, { serial: fakeSerial([], port), os: 'mac', retryDelaysMs: [1, 1] })
    await t.connect()
    expect(port.openCalls).toBe(2)
    await t.disconnect()
  })

  it('cu.HC-05 de macOS: si los 3 intentos fallan, el error lo dice y conserva la pista del puerto', async () => {
    const port = new FakePort({})
    port.openErrors = [networkError(), networkError(), networkError()]
    const t = new WebSerialTransport('serial', noEvents, { serial: fakeSerial([], port), os: 'mac', retryDelaysMs: [1, 1] })
    // Es el enlace Bluetooth del sistema (sin USB): el diálogo ofrecerá Bluetooth LE
    await expect(t.connect()).rejects.toMatchObject({ message: 'No se pudo abrir el puerto después de 3 intentos.', bluetoothPort: true })
    expect(port.openCalls).toBe(3)
  })

  it('cable USB en Mac que no abre: no se marca como puerto Bluetooth', async () => {
    const port = new FakePort({ usbVendorId: 0x1a86, usbProductId: 0x7523 })
    port.openErrors = [networkError()]
    const t = new WebSerialTransport('serial', noEvents, { serial: fakeSerial([], port), os: 'mac', retryDelaysMs: [1, 1] })
    const err = await t.connect().then(
      () => null,
      (e: unknown) => e as TransportError,
    )
    expect(err).toMatchObject({ code: 'open-failed' })
    expect(err?.bluetoothPort).toBeUndefined()
  })

  it('beforeOpen recibe la huella del dispositivo elegido', async () => {
    const keys: string[] = []
    const bt = new WebSerialTransport('bluetooth', noEvents, {
      serial: fakeSerial([], new FakePort(BT_INFO)),
      beforeOpen: async (key) => void keys.push(key),
    })
    await bt.connect()
    expect(bt.linkKey).toBe('spp')
    await bt.disconnect()
    const usb = new WebSerialTransport('serial', noEvents, {
      serial: fakeSerial([], new FakePort({ usbVendorId: 0x1a86, usbProductId: 0x7523 })),
      beforeOpen: async (key) => void keys.push(key),
    })
    await usb.connect()
    expect(usb.linkKey).toBe('usb:1a86:7523')
    await usb.disconnect()
    expect(keys).toEqual(['spp', 'usb:1a86:7523'])
  })
})

describe('WebSerialTransport: cierre', () => {
  it('un segundo disconnect() espera a que el puerto quede cerrado', async () => {
    const port = new FakePort(BT_INFO)
    const t = new WebSerialTransport('bluetooth', noEvents, { serial: fakeSerial([], port) })
    await t.connect()
    let finish: () => void = () => {}
    port.closeGate = new Promise<void>((r) => {
      finish = r
    })
    const first = t.disconnect()
    expect(t.closing).toBe(true)
    let secondDone = false
    const second = t.disconnect().then(() => {
      secondDone = true
    })
    await tick()
    expect(secondDone).toBe(false)
    finish()
    await Promise.all([first, second])
    expect(port.opened).toBeNull()
    expect(port.closeCalls).toBe(1)
  })

  it('si el enlace se pierde y luego se pide desconectar, disconnect() espera el mismo cierre y avisa una sola vez', async () => {
    const port = new FakePort(BT_INFO)
    const closes: (string | undefined)[] = []
    const t = new WebSerialTransport('bluetooth', { onData: () => {}, onClose: (r) => closes.push(r) }, { serial: fakeSerial([], port) })
    await t.connect()
    let finish: () => void = () => {}
    port.closeGate = new Promise<void>((r) => {
      finish = r
    })
    port.dispatchEvent(new Event('disconnect'))
    expect(t.closing).toBe(true)
    let done = false
    const p = t.disconnect().then(() => {
      done = true
    })
    await tick()
    expect(done).toBe(false)
    finish()
    await p
    expect(closes).toEqual(['Se perdió la conexión Bluetooth con el carrito. ¿Se apagó o se alejó?'])
  })
})
