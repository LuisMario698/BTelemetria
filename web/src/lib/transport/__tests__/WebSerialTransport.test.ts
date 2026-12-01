import { describe, expect, it } from 'vitest'
import { buildRequestOptions, DEFAULT_BAUD, describePort, listKnownPorts, SPP_UUID, WebSerialTransport } from '../WebSerialTransport'

// ------------------------------------------------------------- Web Serial falso

class FakePort extends EventTarget {
  readonly info: SerialPortInfo
  opened: SerialOptions | null = null
  readable: ReadableStream<Uint8Array> | null = null
  writable: WritableStream<Uint8Array> | null = null
  readonly written: string[] = []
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
    if (this.openError) throw this.openError
    this.opened = options
    this.readable = new ReadableStream<Uint8Array>({ start: (c) => void (this.ctrl = c) })
    const dec = new TextDecoder()
    this.writable = new WritableStream<Uint8Array>({ write: (chunk) => void this.written.push(dec.decode(chunk)) })
  }

  async close() {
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
    expect(describePort({ bluetoothServiceClassId: SPP_UUID })).toBe('Bluetooth (SPP)')
    expect(describePort({ usbVendorId: 0x1a86, usbProductId: 0x7523 })).toBe('Arduino Nano · USB (CH340)')
    expect(describePort({ usbVendorId: 0x1234, usbProductId: 0x5678 })).toBe('USB 1234:5678')
    expect(describePort({}, 'mac')).toBe('Puerto serie (cu.*)')
    expect(describePort({}, 'windows')).toBe('Puerto COM')
  })
})

describe('listKnownPorts', () => {
  it('pone primero los HC-05 autorizados', async () => {
    const usb = new FakePort({ usbVendorId: 0x1a86 })
    const bt = new FakePort({ bluetoothServiceClassId: SPP_UUID })
    const list = await listKnownPorts('mac', fakeSerial([usb, bt]))
    expect(list.map((p) => p.label)).toEqual(['Bluetooth (SPP)', 'Arduino Nano · USB (CH340)'])
    expect(list[0].bluetooth).toBe(true)
  })

  it('numera los módulos SPP repetidos para distinguirlos', async () => {
    const a = new FakePort({ bluetoothServiceClassId: SPP_UUID })
    const b = new FakePort({ bluetoothServiceClassId: SPP_UUID })
    const list = await listKnownPorts('windows', fakeSerial([a, b]))
    expect(list.map((p) => p.label)).toEqual(['Bluetooth (SPP) · 1', 'Bluetooth (SPP) · 2'])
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
