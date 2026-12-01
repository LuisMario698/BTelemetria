import { TransportError, type Transport, type TransportEvents, type TransportKind } from './Transport'

/** UUID del perfil Serial Port Profile (SPP) que usa el HC-05 */
export const SPP_UUID = '00001101-0000-1000-8000-00805f9b34fb'

export function isWebSerialSupported(): boolean {
  return typeof navigator !== 'undefined' && 'serial' in navigator && !!navigator.serial
}

/**
 * Conexión por Web Serial. Sirve para:
 *  - Bluetooth: Chrome/Edge 117+ abren el HC-05 directo por RFCOMM (SPP).
 *  - Serial: puerto COM virtual del HC-05 emparejado en Windows, o cable USB del Nano.
 */
export class WebSerialTransport implements Transport {
  readonly kind: TransportKind
  label = 'Puerto serie'

  private readonly events: TransportEvents
  private readonly baudRate: number
  private port: SerialPort | null = null
  private reader: ReadableStreamDefaultReader<Uint8Array> | null = null
  private writeChain: Promise<void> = Promise.resolve()
  private closing = false
  private readonly encoder = new TextEncoder()
  private readonly onNavigatorDisconnect = (e: Event) => {
    if ((e.target as SerialPort | null) === this.port) void this.teardown('El dispositivo se desconectó')
  }

  constructor(kind: 'bluetooth' | 'serial', events: TransportEvents, baudRate = 115200) {
    this.kind = kind
    this.events = events
    this.baudRate = baudRate
  }

  async connect(): Promise<void> {
    if (!isWebSerialSupported()) {
      throw new TransportError('Este navegador no soporta Web Serial. Usa Chrome o Edge en PC.')
    }
    const serial = navigator.serial!
    try {
      this.port =
        this.kind === 'bluetooth'
          ? await serial.requestPort({
              filters: [{ bluetoothServiceClassId: SPP_UUID }],
              allowedBluetoothServiceClassIds: [SPP_UUID],
            })
          : await serial.requestPort({ allowedBluetoothServiceClassIds: [SPP_UUID] })
    } catch (err) {
      if (err instanceof DOMException && err.name === 'NotFoundError') {
        throw new TransportError('No se eligió ningún dispositivo.')
      }
      throw new TransportError(errorMessage(err))
    }

    try {
      await this.port.open({ baudRate: this.baudRate, bufferSize: 4096 })
    } catch (err) {
      this.port = null
      throw new TransportError(
        `No se pudo abrir el puerto: ${errorMessage(err)}. ¿Está encendido el carrito y libre el puerto (cierra el Serial Monitor)?`,
      )
    }

    const info = this.port.getInfo()
    this.label = info.bluetoothServiceClassId
      ? 'HC-05 · Bluetooth'
      : info.usbVendorId
        ? `USB ${hex(info.usbVendorId)}:${hex(info.usbProductId ?? 0)}`
        : 'Puerto COM'
    this.closing = false
    serial.addEventListener('disconnect', this.onNavigatorDisconnect)
    void this.readLoop()
  }

  private async readLoop() {
    const decoder = new TextDecoder()
    while (this.port?.readable && !this.closing) {
      this.reader = this.port.readable.getReader()
      try {
        for (;;) {
          const { value, done } = await this.reader.read()
          if (done) break
          if (value) this.events.onData(decoder.decode(value, { stream: true }))
        }
      } catch (err) {
        // Errores no fatales (p. ej. BufferOverrunError) permiten volver a leer
        if (!this.closing && !(err instanceof DOMException && err.name === 'BufferOverrunError')) {
          this.reader.releaseLock()
          this.reader = null
          await this.teardown(`Se perdió la conexión: ${errorMessage(err)}`)
          return
        }
      } finally {
        this.reader?.releaseLock()
        this.reader = null
      }
    }
  }

  write(text: string): Promise<void> {
    this.writeChain = this.writeChain.then(async () => {
      const writable = this.port?.writable
      if (!writable) throw new TransportError('No hay conexión')
      const writer = writable.getWriter()
      try {
        await writer.write(this.encoder.encode(text))
      } finally {
        writer.releaseLock()
      }
    })
    // Que un fallo no bloquee las escrituras siguientes
    const result = this.writeChain
    this.writeChain = this.writeChain.catch(() => undefined)
    return result
  }

  disconnect(): Promise<void> {
    return this.teardown()
  }

  private async teardown(reason?: string) {
    if (this.closing || !this.port) return
    this.closing = true
    navigator.serial?.removeEventListener('disconnect', this.onNavigatorDisconnect)
    try {
      await this.reader?.cancel()
    } catch {
      /* ignorar */
    }
    await this.writeChain.catch(() => undefined)
    try {
      await this.port.close()
    } catch {
      /* el puerto pudo desaparecer */
    }
    this.port = null
    this.events.onClose(reason)
  }
}

function hex(n: number) {
  return n.toString(16).padStart(4, '0')
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err)
}
