import type { OsName } from '../env'
import { errorText, isRetryableOpenError, lostConnectionText, mapSerialOpenError, mapSerialRequestError, type SerialPickMode } from './errors'
import { cancelledError, jitter, retryText, OPEN_RETRY_BUDGET_MS, SERIAL_OPEN_RETRY_DELAYS_MS, throwIfAborted, untilAborted, wait } from './retry'
import { TransportError, type LinkKey, type OpenHooks, type Transport, type TransportEvents } from './Transport'

export type { SerialPickMode }

/** UUID del perfil Serial Port Profile (SPP) de los módulos clásicos (HC-05, HC-06, BT04-A) */
export const SPP_UUID = '00001101-0000-1000-8000-00805f9b34fb'

/** Igual que SERIAL_BAUD en firmware/BTelemetria/config.h */
export const DEFAULT_BAUD = 9600
export const BAUD_OPTIONS = [9600, 38400, 57600, 115200] as const

const RECOVERABLE_READ_ERRORS = ['BufferOverrunError', 'BreakError', 'FramingError', 'ParityError']

export function isWebSerialSupported(): boolean {
  return typeof navigator !== 'undefined' && 'serial' in navigator && !!navigator.serial
}

/**
 * Opciones del selector:
 *  - 'bluetooth': solo puertos RFCOMM con SPP (HC-05, HC-06, BT04-A). En macOS además hace que
 *    Chrome muestre el aviso de permiso de Bluetooth si falta.
 *  - 'any': todos los puertos (cable USB, cu.HC-05 o cu.BT04-A de macOS, COM de Windows y RFCOMM).
 * `bluetoothFilters` es falso en navegadores sin bluetoothServiceClassId (Firefox):
 * un filtro vacío lanza TypeError.
 */
export function buildRequestOptions(mode: SerialPickMode, bluetoothFilters: boolean): SerialPortRequestOptions {
  if (!bluetoothFilters) return {}
  if (mode === 'bluetooth') {
    return { filters: [{ bluetoothServiceClassId: SPP_UUID }], allowedBluetoothServiceClassIds: [SPP_UUID] }
  }
  return { allowedBluetoothServiceClassIds: [SPP_UUID] }
}

const USB_VENDORS: Record<number, string> = {
  0x1a86: 'Arduino Nano · USB (CH340)',
  0x0403: 'USB (FTDI)',
  0x2341: 'Arduino · USB',
  0x2a03: 'Arduino · USB',
  0x10c4: 'USB (CP210x)',
}

function hex(n: number) {
  return n.toString(16).padStart(4, '0')
}

/**
 * Etiqueta de un puerto RFCOMM (perfil SPP). Web Serial no da el nombre del
 * módulo (HC-05, BT04-A…), solo el UUID del servicio.
 */
export const SPP_LABEL = 'Módulo Bluetooth (SPP)'

/** Nombre legible a partir de port.getInfo() */
export function describePort(info: SerialPortInfo, os: OsName = 'other'): string {
  if (info.bluetoothServiceClassId !== undefined) return SPP_LABEL
  if (info.usbVendorId !== undefined) {
    return USB_VENDORS[info.usbVendorId] ?? `USB ${hex(info.usbVendorId)}:${hex(info.usbProductId ?? 0)}`
  }
  // Sin USB ni RFCOMM: puerto del sistema (cu.HC-05 o cu.BT04-A en Mac, COM virtual en Windows)
  if (os === 'windows') return 'Puerto COM'
  if (os === 'mac') return 'Puerto serie (cu.*)'
  return 'Puerto serie'
}

export function isBluetoothPort(port: SerialPort): boolean {
  try {
    return port.getInfo().bluetoothServiceClassId !== undefined
  } catch {
    return false
  }
}

/**
 * Huella del enlace (ver LinkKey). Un puerto del sistema sin USB (cu.HC-05 en
 * Mac, COM saliente en Windows) cuenta como Bluetooth clásico: suele ser el
 * mismo módulo que por RFCOMM.
 */
export function portLinkKey(info: SerialPortInfo): LinkKey {
  if (info.bluetoothServiceClassId === undefined && info.usbVendorId !== undefined) {
    return `usb:${hex(info.usbVendorId)}:${hex(info.usbProductId ?? 0)}`
  }
  return 'spp'
}

export interface KnownPort {
  port: SerialPort
  label: string
  bluetooth: boolean
  /** El último puerto con el que se conectó en este navegador */
  last: boolean
}

// ------------------------------------------------- último puerto usado
const LAST_PORT_KEY = 'btelemetria.lastPort'

function portInfo(port: SerialPort): SerialPortInfo {
  try {
    return port.getInfo()
  } catch {
    return {}
  }
}

/** Huella del puerto (getPorts no da un id estable): tipo + USB vendor/product */
function portSignature(info: SerialPortInfo) {
  return [info.bluetoothServiceClassId ?? '', info.usbVendorId ?? '', info.usbProductId ?? ''].join(':')
}

function loadLastPort(): { index: number; sig: string } | null {
  try {
    const v = JSON.parse(localStorage.getItem(LAST_PORT_KEY) ?? 'null') as { index?: unknown; sig?: unknown } | null
    return v && typeof v.index === 'number' && typeof v.sig === 'string' ? { index: v.index, sig: v.sig } : null
  } catch {
    return null
  }
}

/** Guarda cuál de los puertos autorizados se usó (para ofrecerlo primero la próxima vez) */
async function rememberLastPort(serial: Serial, port: SerialPort) {
  try {
    const ports = await serial.getPorts()
    const index = ports.indexOf(port)
    if (index >= 0) localStorage.setItem(LAST_PORT_KEY, JSON.stringify({ index, sig: portSignature(portInfo(port)) }))
  } catch {
    /* sin almacenamiento o sin permiso: no pasa nada */
  }
}

/**
 * Puertos que el usuario ya autorizó. Chrome guarda el permiso del módulo por RFCOMM
 * entre visitas, así que se puede reconectar con un clic y sin selector.
 * Los nombres repetidos se numeran (dos módulos SPP se ven distintos) y el
 * último usado va primero.
 */
export async function listKnownPorts(os: OsName = 'other', serial: Serial | undefined = globalThis.navigator?.serial): Promise<KnownPort[]> {
  if (!serial) return []
  try {
    const ports = await serial.getPorts()
    const infos = ports.map(portInfo)
    const stored = loadLastPort()
    const sigs = infos.map(portSignature)
    let lastIndex = stored && sigs[stored.index] === stored.sig ? stored.index : -1
    if (stored && lastIndex < 0 && sigs.filter((x) => x === stored.sig).length === 1) lastIndex = sigs.indexOf(stored.sig)
    const labels = infos.map((info) => describePort(info, os))
    const total = new Map<string, number>()
    for (const l of labels) total.set(l, (total.get(l) ?? 0) + 1)
    const seen = new Map<string, number>()
    return ports
      .map((port, i) => {
        const base = labels[i]
        const n = (seen.get(base) ?? 0) + 1
        seen.set(base, n)
        const label = (total.get(base) ?? 0) > 1 ? `${base} · ${n}` : base
        return { port, label, bluetooth: infos[i].bluetoothServiceClassId !== undefined, last: i === lastIndex }
      })
      .sort((a, b) => Number(b.last) - Number(a.last) || Number(b.bluetooth) - Number(a.bluetooth))
  } catch {
    // SecurityError dentro de un iframe sin permiso
    return []
  }
}

// ------------------------------------------------- aperturas canceladas
/**
 * Puertos con un open() que terminó después de cancelar: se cierran en cuanto
 * abren, y la siguiente conexión a ese puerto espera a que queden cerrados.
 */
const settling = new WeakMap<SerialPort, Promise<void>>()

function closeWhenOpened(port: SerialPort, opening: Promise<void>) {
  const done: Promise<void> = opening
    .then(
      () => port.close().catch(() => undefined),
      () => undefined,
    )
    .finally(() => {
      if (settling.get(port) === done) settling.delete(port)
    })
  settling.set(port, done)
}

export interface WebSerialOptions extends OpenHooks {
  mode?: SerialPickMode
  baudRate?: number
  /** Puerto ya autorizado (getPorts): se abre sin mostrar el selector */
  port?: SerialPort
  /** El navegador acepta bluetoothServiceClassId (Chromium 117+) */
  bluetoothFilters?: boolean
  os?: OsName
  /** Esperas entre intentos de apertura en Bluetooth clásico (para pruebas; sin variación al azar) */
  retryDelaysMs?: readonly number[]
  /** Tope de tiempo para empezar otro intento, desde el primero (para pruebas) */
  retryBudgetMs?: number
  /** Para pruebas */
  serial?: Serial | null
}

/**
 * Conexión por Web Serial. Sirve para:
 *  - Bluetooth: Chrome/Edge 117+ abren el módulo clásico directo por RFCOMM (SPP). Aquí el baud se ignora.
 *  - Serial: cable USB del Nano (9600, como config.h), cu.HC-05 en macOS o el COM saliente en Windows.
 */
export class WebSerialTransport implements Transport {
  readonly kind: 'bluetooth' | 'serial'
  label = 'Puerto serie'
  linkKey: LinkKey | undefined = undefined
  diagnostics: string[] = []

  private readonly events: TransportEvents
  private readonly options: WebSerialOptions
  private port: SerialPort | null = null
  private reader: ReadableStreamDefaultReader<Uint8Array> | null = null
  private writeChain: Promise<void> = Promise.resolve()
  /** Desde que empieza el cierre (por el usuario o porque se perdió el enlace) */
  private stopping = false
  /** Cierre en curso: un segundo disconnect() espera el mismo */
  private teardownP: Promise<void> | null = null
  private readonly encoder = new TextEncoder()
  private readonly onDisconnectEvent = (e: Event) => {
    if (this.port && e.target === this.port) {
      void this.teardown(
        this.kind === 'bluetooth'
          ? 'Se perdió la conexión Bluetooth con el carrito. ¿Se apagó o se alejó?'
          : 'Se desconectó el puerto. ¿Se quitó el cable o se apagó el carrito?',
      )
    }
  }

  constructor(kind: 'bluetooth' | 'serial', events: TransportEvents, options: WebSerialOptions = {}) {
    this.kind = kind
    this.events = events
    this.options = options
  }

  get closing(): boolean {
    return this.stopping
  }

  get baudRate(): number {
    return this.options.baudRate ?? DEFAULT_BAUD
  }

  private get serial(): Serial | null {
    if (this.options.serial !== undefined) return this.options.serial
    return typeof navigator !== 'undefined' ? (navigator.serial ?? null) : null
  }

  async connect(): Promise<void> {
    const os = this.options.os ?? 'other'
    const serial = this.serial
    if (!serial) {
      throw new TransportError('Este navegador no tiene Web Serial.', 'unsupported', 'Usa Chrome o Edge (computadora, o Android con Chrome 138+).')
    }

    // requestPort debe ser lo primero que pasa tras el clic: el permiso del gesto dura ~5 s
    let port = this.options.port ?? null
    if (!port) {
      const mode = this.options.mode ?? (this.kind === 'bluetooth' ? 'bluetooth' : 'any')
      try {
        port = await serial.requestPort(buildRequestOptions(mode, this.options.bluetoothFilters ?? true))
      } catch (err) {
        throw mapSerialRequestError(err, os, mode)
      }
    }

    const info = portInfo(port)
    const key = portLinkKey(info)
    const chosen = `Puerto${this.options.port ? ' ya autorizado' : ' elegido en la lista'}: ${describePort(info, os)} · getInfo ${JSON.stringify(info)}${this.kind === 'serial' ? ` · ${this.baudRate} baud` : ''}`
    this.diagnostics = [chosen]
    this.options.onDiagnostic?.(chosen)
    const { beforeOpen, signal } = this.options
    if (beforeOpen) await untilAborted(beforeOpen(key), signal)
    const rfcomm = this.kind === 'bluetooth' || info.bluetoothServiceClassId !== undefined
    // cu.HC-05 o cu.BT04-A de macOS (sin USB): el mismo enlace Bluetooth, con la misma demora para soltarlo
    const macSystemPort = os === 'mac' && info.usbVendorId === undefined
    await this.openPort(port, os, { retry: rfcomm || macSystemPort, kind: rfcomm ? 'bluetooth' : 'serial', bluetoothPort: macSystemPort })

    this.port = port
    this.linkKey = key
    this.label = describePort(info, os)
    this.stopping = false
    this.teardownP = null
    serial.addEventListener('disconnect', this.onDisconnectEvent)
    port.addEventListener('disconnect', this.onDisconnectEvent)
    void rememberLastPort(serial, port)
    void this.readLoop()
  }

  /**
   * port.open() con reintentos solo en Bluetooth clásico (RFCOMM o cu.HC-05 de
   * macOS): el módulo o macOS tardan unos segundos en soltar un enlace anterior.
   * Por cable no se reintenta: si falla, es otro programa o el permiso, y
   * reintentar no ayuda. Tampoco si el siguiente intento empezaría después del
   * tope de tiempo (módulo apagado o lejos): así el error llega pronto.
   */
  private async openPort(port: SerialPort, os: OsName, how: { retry: boolean; kind: 'bluetooth' | 'serial'; bluetoothPort?: boolean }) {
    const { signal, onProgress } = this.options
    const custom = this.options.retryDelaysMs
    const delays = how.retry ? (custom ?? SERIAL_OPEN_RETRY_DELAYS_MS.map((ms) => jitter(ms))) : []
    const budgetMs = this.options.retryBudgetMs ?? OPEN_RETRY_BUDGET_MS
    const total = delays.length + 1
    // Un open() cancelado que sigue en curso: esperar a que se cierre
    const pending = settling.get(port)
    if (pending) await untilAborted(pending, signal)
    const started = Date.now()
    for (let attempt = 1; ; attempt++) {
      throwIfAborted(signal)
      const opening = port.open({ baudRate: this.baudRate, bufferSize: 4096 })
      try {
        await untilAborted(opening, signal)
        return
      } catch (err) {
        if (signal?.aborted) {
          // Si el open() termina después de cancelar, el puerto no debe quedar abierto
          closeWhenOpened(port, opening)
          throw cancelledError()
        }
        const late = attempt < total && Date.now() - started + delays[attempt - 1] > budgetMs
        if (attempt >= total || late || !isRetryableOpenError(err)) throw mapSerialOpenError(err, os, how.kind, attempt, how.bluetoothPort)
        onProgress?.(retryText(attempt + 1, total), errorText(err))
        await wait(delays[attempt - 1], signal)
      }
    }
  }

  private async readLoop() {
    const decoder = new TextDecoder()
    while (this.port?.readable && !this.stopping) {
      const reader = this.port.readable.getReader()
      this.reader = reader
      let fatal: unknown = null
      try {
        for (;;) {
          const { value, done } = await reader.read()
          if (done) break
          if (value) this.events.onData(decoder.decode(value, { stream: true }))
        }
      } catch (err) {
        // Errores no fatales (BufferOverrunError, BreakError...) permiten volver a leer
        const name = (err as { name?: string } | null)?.name ?? ''
        if (!this.stopping && !RECOVERABLE_READ_ERRORS.includes(name)) fatal = err
      } finally {
        try {
          reader.releaseLock()
        } catch {
          /* ya liberado */
        }
        if (this.reader === reader) this.reader = null
      }
      if (fatal) {
        const kind = this.kind === 'bluetooth' || (this.port && isBluetoothPort(this.port)) ? 'bluetooth' : 'serial'
        const { reason, detail } = lostConnectionText(fatal, kind)
        await this.teardown(reason, detail)
        return
      }
    }
  }

  write(text: string): Promise<void> {
    const run = this.writeChain.then(async () => {
      const writable = this.port?.writable
      if (!writable) throw new TransportError('No hay conexión', 'lost')
      const writer = writable.getWriter()
      try {
        await writer.write(this.encoder.encode(text))
      } finally {
        writer.releaseLock()
      }
    })
    // Que un fallo no bloquee las escrituras siguientes
    this.writeChain = run.catch(() => undefined)
    return run
  }

  disconnect(): Promise<void> {
    return this.teardown()
  }

  /** Cierra una sola vez; mientras cierra, toda llamada espera el mismo cierre */
  private teardown(reason?: string, detail?: string): Promise<void> {
    if (this.teardownP) return this.teardownP
    const port = this.port
    if (!port) return Promise.resolve()
    this.stopping = true
    this.teardownP = this.close(port, reason, detail)
    return this.teardownP
  }

  private async close(port: SerialPort, reason?: string, detail?: string) {
    this.serial?.removeEventListener('disconnect', this.onDisconnectEvent)
    port.removeEventListener('disconnect', this.onDisconnectEvent)
    // Cancelar y soltar el lector antes de close(): un stream bloqueado no se puede cerrar
    const reader = this.reader
    this.reader = null
    if (reader) {
      try {
        await reader.cancel()
      } catch {
        /* ignorar */
      }
      try {
        reader.releaseLock()
      } catch {
        /* ya liberado */
      }
    }
    await this.writeChain.catch(() => undefined)
    try {
      await port.close()
    } catch {
      /* el puerto pudo desaparecer */
    }
    this.port = null
    this.events.onClose(reason, detail)
  }
}
