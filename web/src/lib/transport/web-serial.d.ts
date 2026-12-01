// Tipos mínimos de la Web Serial API (Chrome/Edge 89+, Bluetooth RFCOMM desde 117+)
interface SerialPortInfo {
  usbVendorId?: number
  usbProductId?: number
  bluetoothServiceClassId?: number | string
}

interface SerialPortFilter {
  usbVendorId?: number
  usbProductId?: number
  bluetoothServiceClassId?: number | string
}

interface SerialPortRequestOptions {
  filters?: SerialPortFilter[]
  allowedBluetoothServiceClassIds?: (number | string)[]
}

interface SerialOptions {
  baudRate: number
  dataBits?: 7 | 8
  stopBits?: 1 | 2
  parity?: 'none' | 'even' | 'odd'
  bufferSize?: number
  flowControl?: 'none' | 'hardware'
}

interface SerialPort extends EventTarget {
  readonly readable: ReadableStream<Uint8Array> | null
  readonly writable: WritableStream<Uint8Array> | null
  readonly connected?: boolean
  open(options: SerialOptions): Promise<void>
  close(): Promise<void>
  forget?(): Promise<void>
  getInfo(): SerialPortInfo
}

interface Serial extends EventTarget {
  getPorts(): Promise<SerialPort[]>
  requestPort(options?: SerialPortRequestOptions): Promise<SerialPort>
}

interface Navigator {
  readonly serial?: Serial
}
