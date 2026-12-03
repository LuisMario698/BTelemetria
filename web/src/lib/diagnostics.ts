import { useAppStore } from '../store/useAppStore'
import { consoleLog, type ConsoleLine } from './consoleLog'
import { detectEnv, type Env } from './env'

/**
 * "Copiar diagnóstico": un texto para pegar en un mensaje cuando el carrito no
 * conecta. Lleva lo técnico de cada intento (método, dispositivo o puerto,
 * reintentos, error del navegador, servicios BLE) en un historial aparte de la
 * consola, que la telemetría llena en segundos. Sin datos personales: ni el
 * userAgent completo, ni ids de dispositivos, ni la dirección con parámetros.
 */

export interface DiagEvent {
  at: number
  text: string
}

const MAX_EVENTS = 80
/** Líneas de la consola (sin telemetría) que van al final del diagnóstico */
export const REPORT_CONSOLE_LINES = 40

class DiagLog {
  events: DiagEvent[] = []

  add(text: string) {
    this.events.push({ at: Date.now(), text })
    if (this.events.length > MAX_EVENTS) this.events.splice(0, this.events.length - MAX_EVENTS)
  }

  clear() {
    this.events = []
  }
}

/** Historial de intentos de conexión (lo llena link.ts) */
export const diagLog = new DiagLog()

export interface ReportInput {
  version: string
  buildDate?: string
  /** Dirección de la página sin parámetros ni #… */
  url: string
  env: Pick<
    Env,
    'browserLabel' | 'osLabel' | 'chromiumMajor' | 'secure' | 'inIframe' | 'hasSerial' | 'hasSerialBluetooth' | 'hasWebBluetooth'
  >
  /** "desconectado", "conectado a BT04-A · Bluetooth LE"… */
  status: string
  events: readonly DiagEvent[]
  console: readonly ConsoleLine[]
  /** Etiquetas de los dispositivos autorizados en este navegador */
  remembered?: readonly string[]
  now?: Date
}

/** Hora UTC (el texto se puede comparar entre equipos) */
function hms(ms: number): string {
  return new Date(ms).toISOString().slice(11, 19)
}

const DIR_TAG: Record<ConsoleLine['dir'], string> = { in: 'RX', out: 'TX', err: 'ERR', info: 'INFO' }
const yes = (b: boolean) => (b ? 'sí' : 'no')

export function buildDiagnosticReport(r: ReportInput): string {
  const now = r.now ?? new Date()
  const lines = [
    'BTelemetría · diagnóstico de conexión',
    `App: ${r.version}${r.buildDate ? ` (${r.buildDate})` : ''} · ${r.url}`,
    `Fecha: ${now.toISOString().slice(0, 19)}Z (horas en UTC)`,
    `Navegador: ${r.env.browserLabel}${r.env.chromiumMajor ? ` (Chromium ${r.env.chromiumMajor})` : ''} · Sistema: ${r.env.osLabel}`,
    `Web Serial: ${yes(r.env.hasSerial)} · Bluetooth clásico directo (RFCOMM): ${yes(r.env.hasSerialBluetooth)} · Web Bluetooth: ${yes(r.env.hasWebBluetooth)}`,
    `Página: ${r.env.secure ? 'contexto seguro' : 'sin https'} · ${r.env.inIframe ? 'dentro de otra página' : 'pestaña propia'}`,
    `Estado: ${r.status}`,
  ]
  if (r.remembered) lines.push(`Autorizados: ${r.remembered.length ? r.remembered.join('; ') : 'ninguno'}`)

  lines.push('', 'Intentos de conexión:')
  if (r.events.length) for (const e of r.events) lines.push(`${hms(e.at)}  ${e.text}`)
  else lines.push('(ninguno en esta pestaña)')

  const tail = r.console.filter((l) => !l.telemetry).slice(-REPORT_CONSOLE_LINES)
  lines.push('', `Consola (últimas ${tail.length} líneas, sin telemetría):`)
  if (tail.length) for (const l of tail) lines.push(`${hms(l.time)}  ${DIR_TAG[l.dir].padEnd(4)} ${l.text}`)
  else lines.push('(vacía)')
  return lines.join('\n')
}

function appVersion(): { version: string; buildDate?: string } {
  return {
    version: typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : 'dev',
    buildDate: typeof __BUILD_DATE__ === 'string' ? __BUILD_DATE__ : undefined,
  }
}

function pageUrl(): string {
  if (typeof location === 'undefined') return '(sin dirección)'
  return `${location.origin}${location.pathname}`
}

/** Arma el diagnóstico con el estado actual de esta pestaña */
export function collectDiagnosticReport(extra: { remembered?: readonly string[] } = {}): string {
  const s = useAppStore.getState()
  const status =
    s.status === 'connected'
      ? `conectado a ${s.transportKind === 'simulator' ? 'el simulador' : s.deviceLabel || 'el carrito'}`
      : s.status === 'connecting'
        ? 'conectando'
        : 'desconectado'
  return buildDiagnosticReport({
    ...appVersion(),
    url: pageUrl(),
    env: detectEnv(),
    status,
    events: diagLog.events,
    console: consoleLog.lines,
    remembered: extra.remembered,
  })
}

/**
 * Copia al portapapeles. Si la API no está (http://, iframe sin permiso), usa un
 * textarea seleccionado y execCommand('copy'). false si no se pudo.
 */
export async function copyText(text: string): Promise<boolean> {
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text)
      return true
    }
  } catch {
    /* se intenta el método viejo */
  }
  if (typeof document === 'undefined') return false
  const ta = document.createElement('textarea')
  ta.value = text
  ta.setAttribute('readonly', '')
  ta.style.position = 'fixed'
  ta.style.opacity = '0'
  document.body.appendChild(ta)
  ta.select()
  let ok = false
  try {
    ok = document.execCommand('copy')
  } catch {
    ok = false
  }
  ta.remove()
  return ok
}
