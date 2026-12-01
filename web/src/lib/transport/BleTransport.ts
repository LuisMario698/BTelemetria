import type { OsName } from '../env'
import { mapBleError } from './errors'
import { TransportError, type Transport, type TransportEvents } from './Transport'

/**
 * Conexión por Web Bluetooth para módulos Bluetooth LE en la placa ZS-040 o similar
 * (HM-10, AT-09, CC41-A, BT05, JDY-08, HC-08). No se emparejan en el sistema:
 * se eligen directo en la lista del navegador.
 */

export interface BleProfile {
  name: string
  service: BluetoothServiceUUID
  /** Característica donde escribe la página (RX del módulo) */
  write: BluetoothCharacteristicUUID
  /** Característica que notifica lo que manda el carrito (TX del módulo) */
  notify: BluetoothCharacteristicUUID
}

const NUS = (n: string) => `6e40000${n}-b5a3-f393-e0a9-e50e24dcca9e`

export const BLE_PROFILES: readonly BleProfile[] = [
  { name: 'HM-10 / AT-09 / BT05 / JDY / HC-08', service: 0xffe0, write: 0xffe1, notify: 0xffe1 },
  { name: 'Nordic UART', service: NUS('1'), write: NUS('2'), notify: NUS('3') },
  {
    name: 'Microchip Transparent UART',
    service: '49535343-fe7d-4ae5-8fa9-9fafd205e455',
    write: '49535343-8841-43f4-a8d4-ecbe34729bb3',
    notify: '49535343-1e4d-4bd9-ba61-23c647249616',
  },
]

/** Con el MTU por defecto (23) caben 20 bytes de datos por escritura */
export const BLE_CHUNK_SIZE = 20

/** Tiempo máximo para gatt.connect(): en macOS puede quedarse colgado si el módulo no está */
const GATT_TIMEOUT_MS = 15000

export function chunkBytes<T extends ArrayBufferLike>(bytes: Uint8Array<T>, size = BLE_CHUNK_SIZE): Uint8Array<T>[] {
  const out: Uint8Array<T>[] = []
  for (let i = 0; i < bytes.length; i += size) out.push(bytes.subarray(i, i + size))
  return out
}

/** acceptAllDevices: la lista muestra todo lo cercano, así el módulo aparece aunque tenga otro nombre */
export function buildBleRequestOptions(): RequestDeviceOptions {
  return { acceptAllDevices: true, optionalServices: BLE_PROFILES.map((p) => p.service) }
}

interface UartLink {
  profile: BleProfile
  write: BluetoothRemoteGATTCharacteristic
  notify: BluetoothRemoteGATTCharacteristic
}

/** Busca el primer perfil UART que exista en el dispositivo */
export async function findUart(server: BluetoothRemoteGATTServer): Promise<UartLink | null> {
  for (const profile of BLE_PROFILES) {
    let service: BluetoothRemoteGATTService
    try {
      service = await server.getPrimaryService(profile.service)
    } catch {
      continue
    }
    try {
      const write = await service.getCharacteristic(profile.write)
      const notify = profile.notify === profile.write ? write : await service.getCharacteristic(profile.notify)
      return { profile, write, notify }
    } catch {
      // Algunos clones usan otras características dentro del mismo servicio
      const all = (await service.getCharacteristics?.().catch(() => [])) ?? []
      const notify = all.find((c) => c.properties.notify || c.properties.indicate)
      const write = all.find((c) => c.properties.writeWithoutResponse || c.properties.write)
      if (notify && write) return { profile, write, notify }
    }
  }
  return null
}

function writeChunk(c: BluetoothRemoteGATTCharacteristic, chunk: Uint8Array<ArrayBuffer>): Promise<void> {
  if (c.properties.writeWithoutResponse && c.writeValueWithoutResponse) return c.writeValueWithoutResponse(chunk)
  if (c.properties.write && c.writeValueWithResponse) return c.writeValueWithResponse(chunk)
  return c.writeValue(chunk)
}

function withTimeout<T>(p: Promise<T>, ms: number, onTimeout: () => Error): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(onTimeout()), ms)
    p.then(
      (v) => {
        clearTimeout(t)
        resolve(v)
      },
      (e: unknown) => {
        clearTimeout(t)
        reject(e)
      },
    )
  })
}

export interface BleOptions {
  /** Dispositivo ya autorizado (getDevices): no se muestra la lista */
  device?: BluetoothDevice
  os?: OsName
  /** Para pruebas */
  bluetooth?: Bluetooth | null
}

export function isWebBluetoothSupported(): boolean {
  return typeof navigator !== 'undefined' && !!navigator.bluetooth
}

/** Dispositivos BLE ya autorizados. En Chrome getDevices() sigue detrás de una flag. */
export async function listKnownBleDevices(bluetooth: Bluetooth | null | undefined = globalThis.navigator?.bluetooth): Promise<BluetoothDevice[]> {
  if (!bluetooth?.getDevices) return []
  try {
    return await bluetooth.getDevices()
  } catch {
    return []
  }
}

export class BleTransport implements Transport {
  readonly kind = 'ble' as const
  label = 'Bluetooth LE'
  /** Perfil UART detectado al conectar */
  profile: BleProfile | null = null

  private readonly events: TransportEvents
  private readonly options: BleOptions
  private device: BluetoothDevice | null = null
  private rx: BluetoothRemoteGATTCharacteristic | null = null
  private tx: BluetoothRemoteGATTCharacteristic | null = null
  private writeChain: Promise<void> = Promise.resolve()
  private closing = false
  /** true solo cuando connect() terminó (notificaciones activas) */
  private ready = false
  /** El módulo se cayó mientras connect() seguía en curso */
  private droppedWhileConnecting = false
  private readonly encoder = new TextEncoder()
  private decoder = new TextDecoder()

  private readonly onValue = (e: Event) => {
    const value = (e.target as BluetoothRemoteGATTCharacteristic | null)?.value
    if (!value || this.closing) return
    const bytes = new Uint8Array(value.buffer, value.byteOffset, value.byteLength)
    const text = this.decoder.decode(bytes, { stream: true })
    if (text) this.events.onData(text)
  }

  private readonly onGattDisconnected = () => {
    if (this.closing) return
    // Durante connect() no se avisa "se perdió la conexión": connect() falla y
    // el diálogo muestra un solo error
    if (!this.ready) {
      this.droppedWhileConnecting = true
      return
    }
    const name = this.device?.name?.trim()
    void this.teardown(`Se perdió la conexión Bluetooth LE${name ? ` con ${name}` : ''}. ¿Se apagó el carrito o se alejó?`)
  }

  constructor(events: TransportEvents, options: BleOptions = {}) {
    this.events = events
    this.options = options
  }

  private get bluetooth(): Bluetooth | null {
    if (this.options.bluetooth !== undefined) return this.options.bluetooth
    return typeof navigator !== 'undefined' ? (navigator.bluetooth ?? null) : null
  }

  async connect(): Promise<void> {
    const os = this.options.os ?? 'other'
    const bt = this.bluetooth
    if (!bt) {
      throw new TransportError('Este navegador no tiene Web Bluetooth.', 'unsupported', 'Usa Chrome o Edge en Mac, Windows, Android o ChromeOS.')
    }

    // requestDevice debe ser lo primero: el permiso del clic dura ~5 s
    let device = this.options.device ?? null
    if (!device) {
      try {
        device = await bt.requestDevice(buildBleRequestOptions())
      } catch (err) {
        throw mapBleError(err, os, 'request')
      }
    }

    this.device = device
    this.closing = false
    this.ready = false
    this.droppedWhileConnecting = false
    this.decoder = new TextDecoder()
    device.addEventListener('gattserverdisconnected', this.onGattDisconnected)
    try {
      const gatt = device.gatt
      if (!gatt) throw new TransportError('El dispositivo no permite conexión GATT.', 'no-service')
      const server = await withTimeout(
        gatt.connect(),
        GATT_TIMEOUT_MS,
        () => new TransportError('El módulo Bluetooth LE no respondió a tiempo.', 'open-failed', 'Acércalo, revisa que el carrito esté encendido y vuelve a intentar.'),
      )
      const uart = await findUart(server)
      if (!uart) {
        throw new TransportError(
          `${device.name?.trim() || 'El dispositivo'} no tiene un servicio UART conocido (FFE0, Nordic UART o Microchip).`,
          'no-service',
          'Elige el módulo del carrito (HMSoft, BT05, MLT-BT05, CC41-A, AT-09, JDY-08). Si es un HC-05 o HC-06, es Bluetooth clásico: usa esa opción.',
        )
      }
      this.profile = uart.profile
      this.tx = uart.write
      this.rx = uart.notify
      uart.notify.addEventListener('characteristicvaluechanged', this.onValue)
      await uart.notify.startNotifications()
      if (this.droppedWhileConnecting || gatt.connected === false) {
        throw new TransportError(
          'El módulo Bluetooth LE se desconectó mientras se abría la conexión.',
          'open-failed',
          'Acércalo, revisa que el carrito esté encendido y vuelve a intentar.',
        )
      }
      this.ready = true
    } catch (err) {
      this.rx?.removeEventListener('characteristicvaluechanged', this.onValue)
      device.removeEventListener('gattserverdisconnected', this.onGattDisconnected)
      try {
        device.gatt?.disconnect()
      } catch {
        /* ignorar */
      }
      this.device = null
      this.rx = null
      this.tx = null
      throw err instanceof TransportError ? err : mapBleError(err, os, 'connect')
    }
    this.label = `${device.name?.trim() || 'Módulo'} · BLE`
  }

  /** Trocea en paquetes de 20 bytes y los manda uno tras otro, en orden */
  write(text: string): Promise<void> {
    const run = this.writeChain.then(async () => {
      const tx = this.tx
      if (!tx || this.closing) throw new TransportError('No hay conexión', 'lost')
      for (const chunk of chunkBytes(this.encoder.encode(text))) await writeChunk(tx, chunk)
    })
    // Que un fallo no bloquee las escrituras siguientes
    this.writeChain = run.catch(() => undefined)
    return run
  }

  disconnect(): Promise<void> {
    return this.teardown()
  }

  private async teardown(reason?: string) {
    const device = this.device
    if (this.closing || !device) return
    this.closing = true
    this.ready = false
    await this.writeChain.catch(() => undefined)
    const rx = this.rx
    rx?.removeEventListener('characteristicvaluechanged', this.onValue)
    if (rx && device.gatt?.connected) {
      try {
        await rx.stopNotifications()
      } catch {
        /* el módulo pudo desaparecer */
      }
    }
    device.removeEventListener('gattserverdisconnected', this.onGattDisconnected)
    try {
      device.gatt?.disconnect()
    } catch {
      /* ignorar */
    }
    this.device = null
    this.rx = null
    this.tx = null
    this.events.onClose(reason)
  }
}
