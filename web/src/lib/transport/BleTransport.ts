import type { OsName } from '../env'
import { errorText, isRetryableGattError, mapBleError } from './errors'
import { BLE_CONNECT_RETRY_DELAYS_MS, cancelledError, retryText, throwIfAborted, untilAborted, wait } from './retry'
import { TransportError, type LinkKey, type OpenHooks, type Transport, type TransportEvents } from './Transport'

/**
 * Conexión por Web Bluetooth para módulos Bluetooth LE en la placa ZS-040 o similar
 * (HM-10, AT-09, CC41-A, BT05, JDY-08, HC-08) y para el lado LE de los módulos
 * dobles (DX-BT04-A, BT04-E, JDY-33). No se emparejan en el sistema: se eligen
 * directo en la lista del navegador.
 */

export interface BleProfile {
  name: string
  /** Servicio con la característica que notifica */
  service: BluetoothServiceUUID
  /** Característica que notifica lo que manda el carrito (TX del módulo) */
  notify: BluetoothCharacteristicUUID
  /** Servicio donde se escribe, si es otro (FFE5 en algunos CC2541) */
  writeService?: BluetoothServiceUUID
  /** Dónde escribe la página (RX del módulo), en orden de preferencia */
  write: readonly BluetoothCharacteristicUUID[]
}

const NUS = (n: string) => `6e40000${n}-b5a3-f393-e0a9-e50e24dcca9e`
const UBLOX = (n: string) => `2456e1b9-26e2-8f83-e744-f34f01e9d70${n}`
const DSPS = (n: string) => `0783b03e-8535-b5a0-7140-a304d2495cb${n}`

/**
 * Perfiles UART conocidos, del más común al menos. En FFE0 el DX-BT04-A (y BT04-E)
 * notifica en FFE1 y recibe en FFE2; el HM-10 y sus clones usan FFE1 para ambas.
 * En los JDY (JDY-08, JDY-10, JDY-16) FFE2 es de configuración: ver writeOrder.
 */
export const BLE_PROFILES: readonly BleProfile[] = [
  { name: 'FFE0 (BT04-A, HM-10, AT-09, BT05, JDY, HC-08)', service: 0xffe0, notify: 0xffe1, write: [0xffe2, 0xffe1] },
  { name: 'FFE0 + FFE5 (CC2541 con dos servicios)', service: 0xffe0, notify: 0xffe4, writeService: 0xffe5, write: [0xffe9] },
  { name: 'FFF0 (Feasycom y otros)', service: 0xfff0, notify: 0xfff1, write: [0xfff2] },
  { name: 'Nordic UART', service: NUS('1'), notify: NUS('3'), write: [NUS('2')] },
  {
    name: 'Microchip Transparent UART',
    service: '49535343-fe7d-4ae5-8fa9-9fafd205e455',
    notify: '49535343-1e4d-4bd9-ba61-23c647249616',
    write: ['49535343-8841-43f4-a8d4-ecbe34729bb3'],
  },
  { name: 'u-blox SPS', service: UBLOX('1'), notify: UBLOX('3'), write: [UBLOX('3')] },
  { name: 'Dialog DSPS', service: DSPS('7'), notify: DSPS('8'), write: [DSPS('a')] },
  { name: 'Bluno (DFRobot)', service: 0xdfb0, notify: 0xdfb1, write: [0xdfb1] },
]

/**
 * Orden de escritura para un perfil según el nombre del módulo. En los JDY,
 * FFE2 configura el módulo (salidas IO/PWM), no es el UART: se escribe en FFE1.
 */
export function writeOrder(profile: BleProfile, deviceName = ''): readonly BluetoothCharacteristicUUID[] {
  if (/^jdy/i.test(deviceName.trim()) && profile.service === 0xffe0 && profile.writeService === undefined) return [0xffe1]
  return profile.write
}

/**
 * Nombres de módulos BLE que la página espera (para el texto del error cuando
 * el módulo no tiene un servicio conocido)
 */
export const KNOWN_BLE_NAMES = /^(dx-)?bt0?4|^bt0?5|^mlt-bt05|^hmsoft|^hm-?1[01]|^at-09|^cc41|^jdy|^hc-0?8/i

/** Device Information: solo para el diagnóstico (fabricante y modelo aparecen en la lista de servicios) */
const DEVICE_INFO_SERVICE = 0x180a

/**
 * Todos los servicios que la página puede leer. Con acceptAllDevices, Chrome solo
 * deja abrir (y listar) los servicios declarados aquí.
 */
export const BLE_SERVICES: readonly BluetoothServiceUUID[] = [
  ...new Set([...BLE_PROFILES.flatMap((p) => (p.writeService === undefined ? [p.service] : [p.service, p.writeService])), DEVICE_INFO_SERVICE]),
]

/** Con el MTU por defecto (23) caben 20 bytes de datos por escritura */
export const BLE_CHUNK_SIZE = 20

/** Tiempo máximo para gatt.connect(): en macOS puede quedarse colgado si el módulo no está */
const GATT_TIMEOUT_MS = 15000
/** Tiempo para que el módulo confirme startNotifications(); después se sigue de todos modos */
const NOTIFY_TIMEOUT_MS = 8000
/**
 * Al cerrar, espera máxima de la última escritura y de stopNotifications(): los
 * clones que no confirman startNotifications() en macOS tampoco suelen
 * confirmar stopNotifications(), y el cierre no puede quedarse colgado.
 */
const CLOSE_STEP_TIMEOUT_MS = 1500

export function chunkBytes<T extends ArrayBufferLike>(bytes: Uint8Array<T>, size = BLE_CHUNK_SIZE): Uint8Array<T>[] {
  const out: Uint8Array<T>[] = []
  for (let i = 0; i < bytes.length; i += size) out.push(bytes.subarray(i, i + size))
  return out
}

/** acceptAllDevices: la lista muestra todo lo cercano, así el módulo aparece aunque tenga otro nombre */
export function buildBleRequestOptions(): RequestDeviceOptions {
  return { acceptAllDevices: true, optionalServices: [...BLE_SERVICES] }
}

/** UUID completo en minúsculas (como lo da Chrome en .uuid) */
export function fullUuid(uuid: BluetoothServiceUUID): string {
  return typeof uuid === 'number' ? `0000${uuid.toString(16).padStart(4, '0')}-0000-1000-8000-00805f9b34fb` : uuid.toLowerCase()
}

/** UUID corto para mostrar: "ffe1" si es del rango Bluetooth SIG, si no el completo */
export function shortUuid(uuid: BluetoothServiceUUID): string {
  const full = fullUuid(uuid)
  const m = /^0000([0-9a-f]{4})-0000-1000-8000-00805f9b34fb$/.exec(full)
  return m ? m[1] : full
}

function propsText(c: BluetoothRemoteGATTCharacteristic): string {
  const p = c.properties
  const out = [p.read && 'read', p.write && 'write', p.writeWithoutResponse && 'writeNoResp', p.notify && 'notify', p.indicate && 'indicate']
  return out.filter(Boolean).join('/') || 'sin propiedades'
}

/** "ffe1 (read/notify)" */
export function describeChar(c: BluetoothRemoteGATTCharacteristic): string {
  return `${shortUuid(c.uuid)} (${propsText(c)})`
}

/** Nombre para la interfaz: "BT04-A · Bluetooth LE" */
export function bleDeviceLabel(device: Pick<BluetoothDevice, 'name'>): string {
  return `${device.name?.trim() || 'Módulo sin nombre'} · Bluetooth LE`
}

const canNotify = (c: BluetoothRemoteGATTCharacteristic) => c.properties.notify || c.properties.indicate
const canWrite = (c: BluetoothRemoteGATTCharacteristic) => c.properties.writeWithoutResponse || c.properties.write

/** Preferir escribir sin respuesta (más rápido; el HM-10 y el BT04-A lo aceptan) */
function bestWrite(chars: BluetoothRemoteGATTCharacteristic[]): BluetoothRemoteGATTCharacteristic | null {
  return chars.find((c) => c.properties.writeWithoutResponse) ?? chars.find((c) => c.properties.write) ?? null
}

export interface UartLink {
  profile: BleProfile
  notify: BluetoothRemoteGATTCharacteristic
  /** null: el módulo solo notifica (se recibe la telemetría, pero no llegan comandos) */
  write: BluetoothRemoteGATTCharacteristic | null
}

/** Perfil cuando las características se eligieron solo por sus propiedades */
export const GENERIC_PROFILE: BleProfile = { name: 'Otro (elegido por propiedades)', service: 0, notify: 0, write: [] }

/**
 * Un error de GATT que no es "no existe": se cayó el enlace. Ese se propaga
 * para que el usuario vea "no respondió" y no "no tiene servicio".
 */
function gattGone(server: BluetoothRemoteGATTServer, err: unknown): boolean {
  const name = (err as { name?: unknown } | null)?.name
  return !server.connected || name === 'NetworkError'
}

async function getService(server: BluetoothRemoteGATTServer, uuid: BluetoothServiceUUID): Promise<BluetoothRemoteGATTService | null> {
  try {
    return await server.getPrimaryService(uuid)
  } catch (err) {
    if (gattGone(server, err)) throw err
    return null
  }
}

async function charsOf(server: BluetoothRemoteGATTServer, service: BluetoothRemoteGATTService): Promise<BluetoothRemoteGATTCharacteristic[]> {
  if (!service.getCharacteristics) return []
  try {
    return await service.getCharacteristics()
  } catch (err) {
    if (gattGone(server, err)) throw err
    return []
  }
}

async function pickChar(
  server: BluetoothRemoteGATTServer,
  service: BluetoothRemoteGATTService,
  uuids: readonly BluetoothCharacteristicUUID[],
  ok: (c: BluetoothRemoteGATTCharacteristic) => boolean,
): Promise<BluetoothRemoteGATTCharacteristic | null> {
  for (const uuid of uuids) {
    try {
      const c = await service.getCharacteristic(uuid)
      if (ok(c)) return c
    } catch (err) {
      if (gattGone(server, err)) throw err
    }
  }
  return null
}

/** Servicios que la página puede ver (solo los de optionalServices) */
async function visibleServices(server: BluetoothRemoteGATTServer): Promise<BluetoothRemoteGATTService[]> {
  if (server.getPrimaryServices) {
    try {
      return await server.getPrimaryServices()
    } catch (err) {
      if (gattGone(server, err)) throw err
      return []
    }
  }
  const out: BluetoothRemoteGATTService[] = []
  for (const uuid of BLE_SERVICES) {
    const s = await getService(server, uuid)
    if (s) out.push(s)
  }
  return out
}

/**
 * Busca cómo hablar con el módulo:
 *  1. Un perfil conocido con sus características exactas (y que tengan las
 *     propiedades correctas: en el BT04-A, FFE1 notifica y FFE2 recibe).
 *  2. Dentro del servicio de un perfil, cualquier característica que notifique y
 *     otra donde se pueda escribir (clones con otros UUID).
 *  3. En cualquier servicio visible, lo mismo.
 *  4. Solo una que notifique: se conecta en modo solo lectura (llega la telemetría).
 * null = nada que notifique en los servicios visibles.
 */
export async function findUart(server: BluetoothRemoteGATTServer, deviceName = ''): Promise<UartLink | null> {
  let readOnly: UartLink | null = null
  for (const profile of BLE_PROFILES) {
    const notifySvc = await getService(server, profile.service)
    if (!notifySvc) continue
    const writeSvc = profile.writeService === undefined ? notifySvc : await getService(server, profile.writeService)
    if (!writeSvc) continue
    let notify = await pickChar(server, notifySvc, [profile.notify], canNotify)
    let write = await pickChar(server, writeSvc, writeOrder(profile, deviceName), canWrite)
    if (!notify || !write) {
      const all = [...(await charsOf(server, notifySvc)), ...(writeSvc === notifySvc ? [] : await charsOf(server, writeSvc))]
      notify ??= all.find(canNotify) ?? null
      write ??= bestWrite(all)
    }
    if (notify && write) return { profile, notify, write }
    if (notify && !readOnly) readOnly = { profile, notify, write: null }
  }

  const services = await visibleServices(server)
  const perService = await Promise.all(services.map((s) => charsOf(server, s)))
  // Primero un servicio que tenga las dos cosas; luego, mezcladas entre servicios
  for (const chars of perService) {
    const notify = chars.find(canNotify)
    const write = bestWrite(chars)
    if (notify && write) return { profile: GENERIC_PROFILE, notify, write }
  }
  const all = perService.flat()
  const notify = all.find(canNotify)
  const write = bestWrite(all)
  if (notify && write) return { profile: GENERIC_PROFILE, notify, write }
  return readOnly ?? (notify ? { profile: GENERIC_PROFILE, notify, write: null } : null)
}

/**
 * Servicios y características visibles, para el diagnóstico:
 * "ffe0: ffe1 (read/notify), ffe2 (writeNoResp) · 180a: 2a29 (read)".
 */
export async function describeGatt(server: BluetoothRemoteGATTServer): Promise<string> {
  try {
    const services = await visibleServices(server)
    if (!services.length) return 'ninguno de los servicios conocidos'
    const parts: string[] = []
    for (const s of services) {
      const chars = await charsOf(server, s)
      parts.push(`${shortUuid(s.uuid)}: ${chars.length ? chars.map(describeChar).join(', ') : 'sin características visibles'}`)
    }
    return parts.join(' · ')
  } catch {
    return 'no se pudieron leer (se desconectó)'
  }
}

type WriteMode = (chunk: Uint8Array<ArrayBuffer>) => Promise<void>

/** Modos de escritura a probar, primero el que declara la característica */
function writeModes(c: BluetoothRemoteGATTCharacteristic): WriteMode[] {
  const nr = c.writeValueWithoutResponse?.bind(c)
  const wr = c.writeValueWithResponse?.bind(c)
  const modes: WriteMode[] = []
  if (c.properties.writeWithoutResponse && nr) modes.push((b) => nr(b))
  if (c.properties.write && wr) modes.push((b) => wr(b))
  if (!modes.length) modes.push((b) => c.writeValue(b))
  return modes
}

/** El módulo (o Chrome) rechazó esa forma de escribir: vale probar otra */
function writeRejected(err: unknown): boolean {
  const name = (err as { name?: unknown } | null)?.name
  return name === 'NotSupportedError' || name === 'NotAllowedError' || name === 'InvalidModificationError'
}

/**
 * Características donde intentar escribir, en orden: la elegida y luego las
 * demás escribibles de los mismos servicios (la que notifica al final). Algunos
 * módulos declaran escritura en FFE1 pero la rechazan ("GATT operation not
 * permitted") y solo aceptan en otra.
 */
async function writeCandidates(server: BluetoothRemoteGATTServer, uart: UartLink): Promise<BluetoothRemoteGATTCharacteristic[]> {
  if (!uart.write) return []
  const out = [uart.write]
  try {
    const services = [uart.write.service, uart.notify.service].filter((x, i, a): x is BluetoothRemoteGATTService => !!x && a.indexOf(x) === i)
    const chars = (await Promise.all(services.map((sv) => charsOf(server, sv)))).flat()
    const add = (c: BluetoothRemoteGATTCharacteristic) => {
      if (canWrite(c) && !out.some((x) => x === c || (x.uuid === c.uuid && x.service === c.service))) out.push(c)
    }
    for (const c of chars) if (c.uuid !== uart.notify.uuid) add(c)
    for (const c of chars) add(c)
  } catch {
    /* basta con la elegida */
  }
  return out
}

/**
 * true si `p` se cumple antes de `ms`; false si no respondió a tiempo (sigue su
 * curso sin aviso). Si falla antes, rechaza con su error.
 */
export
function settleWithin(p: Promise<unknown>, ms: number): Promise<boolean> {
  return new Promise<boolean>((resolve, reject) => {
    let done = false
    const t = setTimeout(() => {
      done = true
      resolve(false)
    }, ms)
    p.then(
      () => {
        clearTimeout(t)
        if (!done) resolve(true)
      },
      (e: unknown) => {
        clearTimeout(t)
        if (!done) reject(e)
      },
    )
  })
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

/** Con acceptAllDevices, Chrome solo deja ver los servicios declarados en optionalServices */
export const HIDDEN_SERVICES_NOTE =
  'El navegador solo muestra los servicios que la página conoce; el UUID del servicio del módulo se puede leer con nRF Connect o LightBlue en el celular.'

/** El módulo no tiene un servicio UART conocido; el texto cambia si su nombre ya es de los esperados */
export function noUartError(name: string, services: string): TransportError {
  const detail = `Servicios BLE visibles: ${services}`
  if (name && KNOWN_BLE_NAMES.test(name)) {
    return new TransportError(
      `Tu ${name} usa un servicio Bluetooth LE que la página no conoce.`,
      'no-service',
      'Prueba con Bluetooth clásico. Si tampoco, copia el diagnóstico y compártelo junto con el UUID del servicio (léelo con nRF Connect o LightBlue en el celular).',
      detail,
    )
  }
  return new TransportError(
    `${name || 'El dispositivo'} no tiene un servicio UART conocido.`,
    'no-service',
    'Elige el módulo del carrito (BT04-A, HMSoft, BT05, MLT-BT05, AT-09, JDY-08). Si es HC-05 o HC-06, usa Bluetooth clásico. Si es tu módulo, copia el diagnóstico y compártelo junto con el UUID del servicio (léelo con nRF Connect o LightBlue en el celular).',
    detail,
  )
}

export interface BleOptions extends OpenHooks {
  /** Dispositivo ya autorizado (getDevices): no se muestra la lista */
  device?: BluetoothDevice
  os?: OsName
  /** Esperas entre intentos de gatt.connect() (para pruebas) */
  retryDelaysMs?: readonly number[]
  /** Espera máxima de startNotifications() antes de seguir sin confirmación (para pruebas) */
  notifyTimeoutMs?: number
  /** Espera máxima de cada paso del cierre (última escritura, stopNotifications) (para pruebas) */
  closeStepTimeoutMs?: number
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
  /** false: el módulo solo notifica (no hay dónde escribir) */
  canWrite = true
  /** Nombre e id del módulo conectado (para recordar el último método que funcionó) */
  deviceName = ''
  deviceId = ''
  notices: string[] = []
  diagnostics: string[] = []

  private readonly events: TransportEvents
  private readonly options: BleOptions
  private device: BluetoothDevice | null = null
  private rx: BluetoothRemoteGATTCharacteristic | null = null
  private tx: BluetoothRemoteGATTCharacteristic | null = null
  /** Alternativas de escritura si el módulo rechaza `tx` */
  private txCandidates: BluetoothRemoteGATTCharacteristic[] = []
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
    const name = device.name?.trim() || ''
    this.diagnostics = []
    this.notices = []
    this.diag(`Dispositivo BLE: ${name ? `"${name}"` : 'sin nombre'}${this.options.device ? ' (ya autorizado)' : ' (elegido en la lista)'}`)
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
    const gatt = device.gatt
    /** gatt.connect() ya respondió: si después se cae, es "se desconectó", no otro error */
    let opened = false
    const dropped = () =>
      new TransportError(
        'El módulo Bluetooth LE se desconectó mientras se abría la conexión.',
        'open-failed',
        'Acércalo, revisa que el carrito esté encendido y vuelve a intentar.',
      )
    try {
      if (!gatt) throw new TransportError('El dispositivo no permite conexión GATT.', 'no-service')
      const server = await this.connectGatt(gatt)
      opened = true
      const uart = await untilAborted(findUart(server, name), signal)
      if (this.lostDuringOpen(gatt)) throw dropped()
      if (!uart) {
        const services = await untilAborted(describeGatt(server), signal)
        this.diag(`Servicios BLE visibles: ${services}`)
        this.diag(HIDDEN_SERVICES_NOTE)
        throw noUartError(name, services)
      }
      this.profile = uart.profile
      this.canWrite = !!uart.write
      this.diag(
        `Perfil UART: ${uart.profile.name}; recibe de ${describeChar(uart.notify)}; escribe en ${uart.write ? describeChar(uart.write) : 'ninguna (solo lectura)'}`,
      )
      if (!uart.write) {
        this.notices.push(`${name || 'El módulo'} solo envía datos: verás la telemetría, pero no llegarán los comandos (Start, Stop, ajustes).`)
      }
      this.tx = uart.write
      this.txCandidates = await untilAborted(writeCandidates(server, uart), signal)
      this.rx = uart.notify
      uart.notify.addEventListener('characteristicvaluechanged', this.onValue)
      // Algunos clones en macOS no responden a startNotifications(): no se espera para siempre,
      // y cancelar tampoco se queda esperando
      const started = await untilAborted(settleWithin(uart.notify.startNotifications(), this.options.notifyTimeoutMs ?? NOTIFY_TIMEOUT_MS), signal)
      throwIfAborted(signal)
      if (this.lostDuringOpen(gatt)) throw dropped()
      if (!started) {
        this.diag('startNotifications() no respondió a tiempo; se siguió sin confirmación')
        this.notices.push('El módulo no confirmó las notificaciones. Si no llegan datos, desconecta y vuelve a intentar.')
      }
      this.ready = true
      // Para el diagnóstico: si no llegan datos, otra característica puede ser la buena
      void describeGatt(server).then((services) => {
        if (this.device === device) this.diag(`Servicios BLE visibles: ${services}`)
      })
    } catch (err) {
      // Se cayó después de abrir: cualquier error que siguió (NotFoundError al buscar
      // una característica, etc.) es por eso, no porque falte el servicio
      const lost = opened && !!gatt && this.lostDuringOpen(gatt) && !(err instanceof TransportError && err.code === 'open-failed')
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
      if (lost) throw dropped()
      throw err instanceof TransportError ? err : mapBleError(err, os, 'connect')
    }
    this.label = bleDeviceLabel(device)
    this.deviceName = name
    this.deviceId = device.id ?? ''
    this.linkKey = key
  }

  private diag(line: string) {
    this.diagnostics.push(line)
    this.options.onDiagnostic?.(line)
  }

  /** El módulo se cayó mientras connect() seguía en curso */
  private lostDuringOpen(gatt: BluetoothRemoteGATTServer): boolean {
    return this.droppedWhileConnecting || gatt.connected === false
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

  /** Trocea en paquetes de 20 bytes y los manda uno tras otro, en orden */
  write(text: string): Promise<void> {
    const run = this.writeChain.then(async () => {
      const tx = this.tx
      if (!this.rx || this.stopping) throw new TransportError('No hay conexión', 'lost')
      if (!tx) throw new TransportError('El módulo no acepta comandos (no tiene característica de escritura).', 'no-service')
      for (const chunk of chunkBytes(this.encoder.encode(text))) await this.writeWithFallback(tx, chunk)
    })
    // Que un fallo no bloquee las escrituras siguientes
    this.writeChain = run.catch(() => undefined)
    return run
  }

  /**
   * Escribe un trozo. Si el módulo rechaza la escritura, prueba el otro modo
   * (con o sin respuesta) y luego las otras características escribibles; la que
   * funcione se queda para lo siguiente.
   */
  private async writeWithFallback(tx: BluetoothRemoteGATTCharacteristic, chunk: Uint8Array<ArrayBuffer>): Promise<void> {
    const order = [tx, ...this.txCandidates.filter((c) => c !== tx)]
    let first: unknown = null
    for (const c of order) {
      for (const mode of writeModes(c)) {
        try {
          await mode(chunk)
          if (c !== this.tx) {
            this.tx = c
            this.diag(`El módulo rechazó la escritura en ${describeChar(tx)}; ahora se escribe en ${describeChar(c)}`)
          }
          return
        } catch (err) {
          first ??= err
          if (!writeRejected(err)) throw err
        }
      }
    }
    throw first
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
    const stepMs = this.options.closeStepTimeoutMs ?? CLOSE_STEP_TIMEOUT_MS
    // Ni una escritura sin respuesta ni stopNotifications() colgado detienen el cierre
    await settleWithin(this.writeChain, stepMs).catch(() => undefined)
    const rx = this.rx
    rx?.removeEventListener('characteristicvaluechanged', this.onValue)
    if (rx && device.gatt?.connected) {
      try {
        await settleWithin(rx.stopNotifications(), stepMs)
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
