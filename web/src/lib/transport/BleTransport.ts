import type { OsName } from '../env'
import { errorText, isRetryableGattError, mapBleError } from './errors'
import { BLE_CONNECT_RETRY_DELAYS_MS, cancelledError, retryText, throwIfAborted, untilAborted, wait } from './retry'
import { TransportError, type LinkKey, type OpenHooks, type Transport, type TransportEvents } from './Transport'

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
  { name: 'HM-10 / AT-09 / BT05 / JDY / HC-08 / BT04-A', service: 0xffe0, write: 0xffe1, notify: 0xffe1 },
  { name: 'FFF0 (Feasycom y otros)', service: 0xfff0, write: 0xfff2, notify: 0xfff1 },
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
  /** Características escribibles en orden de preferencia (la primera es `write`) */
  writeCandidates: BluetoothRemoteGATTCharacteristic[]
}

const shortUuid = (c: BluetoothRemoteGATTCharacteristic) => {
  const m = /^0000([0-9a-f]{4})-0000-1000-8000-00805f9b34fb$/i.exec(c.uuid ?? '')
  return m ? m[1] : (c.uuid ?? '?')
}

function propsText(c: BluetoothRemoteGATTCharacteristic): string {
  const p = c.properties
  return [p?.read && 'read', p?.write && 'write', p?.writeWithoutResponse && 'writeNoResp', p?.notify && 'notify', p?.indicate && 'indicate']
    .filter(Boolean)
    .join('/')
}

const canWrite = (c: BluetoothRemoteGATTCharacteristic) => !!(c.properties?.writeWithoutResponse || c.properties?.write)
const canNotify = (c: BluetoothRemoteGATTCharacteristic) => !!(c.properties?.notify || c.properties?.indicate)

/**
 * Busca el primer perfil UART que exista en el dispositivo. Las características
 * se eligen por sus propiedades: en el DX-BT04-A, FFE1 solo notifica y la
 * escritura va en FFE2 (escribir en FFE1 da "GATT operation not permitted").
 */
export async function findUart(server: BluetoothRemoteGATTServer): Promise<UartLink | null> {
  for (const profile of BLE_PROFILES) {
    let service: BluetoothRemoteGATTService
    try {
      service = await server.getPrimaryService(profile.service)
    } catch {
      continue
    }
    const all = (await service.getCharacteristics?.().catch(() => [])) ?? []
    const byUuid = async (uuid: BluetoothCharacteristicUUID) => {
      try {
        return await service.getCharacteristic(uuid)
      } catch {
        return null
      }
    }
    const preferredWrite = await byUuid(profile.write)
    const preferredNotify = profile.notify === profile.write ? preferredWrite : await byUuid(profile.notify)
    const notify = (preferredNotify && canNotify(preferredNotify) ? preferredNotify : null) ?? all.find(canNotify) ?? null
    // Primero una escribible distinta de la que notifica (FFE2 en el DX-BT04-A),
    // luego la del perfil y al final cualquiera escribible
    const pool = [...all, ...(preferredWrite ? [preferredWrite] : [])]
    const writeCandidates: BluetoothRemoteGATTCharacteristic[] = []
    const push = (c: BluetoothRemoteGATTCharacteristic | null | undefined) => {
      if (c && canWrite(c) && !writeCandidates.some((x) => x.uuid === c.uuid)) writeCandidates.push(c)
    }
    for (const c of pool) if (c.uuid !== notify?.uuid) push(c)
    push(preferredWrite)
    for (const c of pool) push(c)
    // Si el módulo no declara nada escribible, aún se intenta con la del perfil
    if (!writeCandidates.length && preferredWrite) writeCandidates.push(preferredWrite)
    const write = writeCandidates[0] ?? null
    if (write && notify) return { profile, write, notify, writeCandidates }
  }
  return null
}

/** Modos de escritura a probar, primero el que declara la característica */
function writeModes(c: BluetoothRemoteGATTCharacteristic): Array<(chunk: Uint8Array<ArrayBuffer>) => Promise<void>> {
  const modes: Array<(chunk: Uint8Array<ArrayBuffer>) => Promise<void>> = []
  const nr = c.writeValueWithoutResponse?.bind(c)
  const wr = c.writeValueWithResponse?.bind(c)
  const noResp = nr ? (b: Uint8Array<ArrayBuffer>) => nr(b) : null
  const withResp = wr ? (b: Uint8Array<ArrayBuffer>) => wr(b) : null
  if (c.properties?.writeWithoutResponse && noResp) modes.push(noResp)
  if (c.properties?.write && withResp) modes.push(withResp)
  if (!modes.length) modes.push((b) => c.writeValue(b))
  return modes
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

export interface BleOptions extends OpenHooks {
  /** Dispositivo ya autorizado (getDevices): no se muestra la lista */
  device?: BluetoothDevice
  os?: OsName
  /** Esperas entre intentos de gatt.connect() (para pruebas) */
  retryDelaysMs?: readonly number[]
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

/** Huella del enlace BLE (ver LinkKey): el id que el navegador da al dispositivo */
export function bleLinkKey(device: BluetoothDevice): LinkKey {
  return device.id ? `ble:${device.id}` : 'ble'
}

export class BleTransport implements Transport {
  readonly kind = 'ble' as const
  label = 'Bluetooth LE'
  linkKey: LinkKey | undefined = undefined
  /** Perfil UART detectado al conectar */
  profile: BleProfile | null = null

  private readonly events: TransportEvents
  private readonly options: BleOptions
  private device: BluetoothDevice | null = null
  private rx: BluetoothRemoteGATTCharacteristic | null = null
  private tx: BluetoothRemoteGATTCharacteristic | null = null
  private txCandidates: BluetoothRemoteGATTCharacteristic[] = []
  /** Qué características se usan, para la consola */
  channelInfo = ''
  private writeChain: Promise<void> = Promise.resolve()
  /** Desde que empieza el cierre (por el usuario o porque se cayó el módulo) */
  private stopping = false
  /** Cierre en curso: un segundo disconnect() espera el mismo */
  private teardownP: Promise<void> | null = null
  /** true solo cuando connect() terminó (notificaciones activas) */
  private ready = false
  /** El módulo se cayó mientras connect() seguía en curso */
  private droppedWhileConnecting = false
  private readonly encoder = new TextEncoder()
  private decoder = new TextDecoder()

  private readonly onValue = (e: Event) => {
    const value = (e.target as BluetoothRemoteGATTCharacteristic | null)?.value
    if (!value || this.stopping) return
    const bytes = new Uint8Array(value.buffer, value.byteOffset, value.byteLength)
    const text = this.decoder.decode(bytes, { stream: true })
    if (text) this.events.onData(text)
  }

  private readonly onGattDisconnected = () => {
    if (this.stopping) return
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

  get closing(): boolean {
    return this.stopping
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

    const key = bleLinkKey(device)
    const { beforeOpen, signal } = this.options
    if (beforeOpen) await untilAborted(beforeOpen(key), signal)
    throwIfAborted(signal)

    this.device = device
    this.stopping = false
    this.teardownP = null
    this.ready = false
    this.droppedWhileConnecting = false
    this.decoder = new TextDecoder()
    device.addEventListener('gattserverdisconnected', this.onGattDisconnected)
    try {
      const gatt = device.gatt
      if (!gatt) throw new TransportError('El dispositivo no permite conexión GATT.', 'no-service')
      const server = await this.connectGatt(gatt)
      const uart = await untilAborted(findUart(server), signal)
      if (!uart) {
        throw new TransportError(
          `${device.name?.trim() || 'El dispositivo'} no tiene un servicio UART conocido (FFE0, Nordic UART o Microchip).`,
          'no-service',
          'Elige el módulo del carrito (HMSoft, BT05, MLT-BT05, CC41-A, AT-09, JDY-08). Si es un HC-05 o HC-06, es Bluetooth clásico: usa esa opción.',
        )
      }
      this.profile = uart.profile
      this.tx = uart.write
      this.txCandidates = uart.writeCandidates
      this.channelInfo = `Canal BLE: recibe por ${shortUuid(uart.notify)} (${propsText(uart.notify)}), envía por ${uart.writeCandidates
        .map((c) => `${shortUuid(c)} (${propsText(c)})`)
        .join(' → ')}`
      this.rx = uart.notify
      uart.notify.addEventListener('characteristicvaluechanged', this.onValue)
      // Algunos clones en macOS no responden a startNotifications(): cancelar no debe quedarse esperando
      await untilAborted(uart.notify.startNotifications(), signal)
      throwIfAborted(signal)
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
      // También cancela un gatt.connect() en curso (si el usuario canceló)
      try {
        device.gatt?.disconnect()
      } catch {
        /* ignorar */
      }
      this.device = null
      this.rx = null
      this.tx = null
      if (signal?.aborted) throw cancelledError()
      throw err instanceof TransportError ? err : mapBleError(err, os, 'connect')
    }
    this.label = `${device.name?.trim() || 'Módulo'} · BLE`
    this.linkKey = key
  }

  /**
   * gatt.connect() con un reintento: el primer intento suele fallar con
   * NetworkError ("Connection failed for unknown reason.") si el módulo aún
   * soltaba otra conexión. Tras el tope de 15 s no se reintenta.
   */
  private async connectGatt(gatt: BluetoothRemoteGATTServer): Promise<BluetoothRemoteGATTServer> {
    const { signal, onProgress } = this.options
    const delays = this.options.retryDelaysMs ?? BLE_CONNECT_RETRY_DELAYS_MS
    const total = delays.length + 1
    for (let attempt = 1; ; attempt++) {
      throwIfAborted(signal)
      this.droppedWhileConnecting = false
      try {
        return await untilAborted(
          withTimeout(
            gatt.connect(),
            GATT_TIMEOUT_MS,
            () =>
              new TransportError('El módulo Bluetooth LE no respondió a tiempo.', 'open-failed', 'Acércalo, revisa que el carrito esté encendido y vuelve a intentar.'),
          ),
          signal,
        )
      } catch (err) {
        if (signal?.aborted || attempt >= total || err instanceof TransportError || !isRetryableGattError(err)) throw err
        onProgress?.(retryText(attempt + 1, total), errorText(err))
        await wait(delays[attempt - 1], signal)
      }
    }
  }

  /**
   * Trocea en paquetes de 20 bytes y los manda uno tras otro, en orden. Si el
   * módulo rechaza la escritura ("GATT operation not permitted"), prueba el otro
   * modo de escritura y luego la siguiente característica escribible.
   */
  write(text: string): Promise<void> {
    const run = this.writeChain.then(async () => {
      if (!this.tx || this.stopping) throw new TransportError('No hay conexión', 'lost')
      for (const chunk of chunkBytes(this.encoder.encode(text))) await this.writeWithFallback(chunk)
    })
    // Que un fallo no bloquee las escrituras siguientes
    this.writeChain = run.catch(() => undefined)
    return run
  }

  private async writeWithFallback(chunk: Uint8Array<ArrayBuffer>): Promise<void> {
    const start = this.tx
    if (!start) throw new TransportError('No hay conexión', 'lost')
    const order = [start, ...this.txCandidates.filter((c) => c !== start)]
    let firstErr: unknown = null
    for (const c of order) {
      for (const mode of writeModes(c)) {
        try {
          await mode(chunk)
          if (c !== this.tx) this.tx = c
          return
        } catch (err) {
          firstErr ??= err
          const name = (err as { name?: string } | null)?.name
          if (name !== 'NotSupportedError' && name !== 'NotAllowedError' && name !== 'InvalidModificationError') throw err
        }
      }
    }
    throw firstErr
  }

  disconnect(): Promise<void> {
    return this.teardown()
  }

  /** Cierra una sola vez; mientras cierra, toda llamada espera el mismo cierre */
  private teardown(reason?: string): Promise<void> {
    if (this.teardownP) return this.teardownP
    const device = this.device
    if (!device) return Promise.resolve()
    this.stopping = true
    this.teardownP = this.close(device, reason)
    return this.teardownP
  }

  private async close(device: BluetoothDevice, reason?: string) {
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
