import { useAppStore } from '../store/useAppStore'
import { consoleLog } from './consoleLog'
import { cmd } from './protocol/commands'
import { RUNNING_STATES, type CarState, type Frame } from './protocol/frames'
import { FrameParser } from './protocol/parser'
import { stopRecording } from './sessions/recorder'
import { stopReplay } from './sessions/replay'
import { telemetry } from './telemetry/telemetryStore'
import { SimulatorTransport } from './transport/SimulatorTransport'
import { TransportError, type Transport, type TransportKind } from './transport/Transport'
import { WebSerialTransport } from './transport/WebSerialTransport'

/**
 * "Link" con el carrito: crea el transporte, parsea las tramas y las reparte
 * entre telemetryStore (alta frecuencia) y useAppStore (estado de UI).
 */

let transport: Transport | null = null
const parser = new FrameParser()
let pingTimer: ReturnType<typeof setInterval> | null = null
let lastFrameAt = 0
let prevState: CarState = 'STOP'
let lapBoundary = 0

const store = () => useAppStore.getState()

export async function connect(kind: TransportKind) {
  if (transport) await disconnect()
  if (store().replay) stopReplay()
  const events = {
    onData: (chunk: string) => handleData(chunk),
    onClose: (reason?: string) => handleClose(reason),
  }
  const t = kind === 'simulator' ? new SimulatorTransport(events) : new WebSerialTransport(kind, events)
  store().set({ status: 'connecting', transportKind: kind })
  try {
    await t.connect()
  } catch (err) {
    store().set({ status: 'disconnected', transportKind: null })
    const msg = err instanceof TransportError ? err.message : `Error al conectar: ${String(err)}`
    store().toast('error', msg)
    consoleLog.add('err', msg)
    return
  }
  transport = t
  parser.reset()
  telemetry.reset()
  lastFrameAt = performance.now()
  store().set({ status: 'connected', deviceLabel: t.label, params: null, draft: null, pendingKeys: [], laps: [], rateMax: null })
  consoleLog.add('info', `Conectado a ${t.label}`)
  store().toast('success', `Conectado a ${t.label}`)
  void send(cmd.get())
  pingTimer = setInterval(() => void send(cmd.ping(Math.round(performance.now())), false), 1000)
}

export async function disconnect() {
  const t = transport
  if (!t) return
  await t.disconnect()
}

function handleClose(reason?: string) {
  if (pingTimer) clearInterval(pingTimer)
  pingTimer = null
  transport = null
  if (store().recording) void stopRecording()
  store().set({ status: 'disconnected', transportKind: null, hz: 0, latencyMs: null, runStartedAt: null })
  consoleLog.add(reason ? 'err' : 'info', reason ?? 'Desconectado')
  if (reason) store().toast('error', reason)
}

export async function send(text: string, log = true): Promise<boolean> {
  if (!transport) {
    store().toast('error', 'No hay conexión con el carrito.')
    return false
  }
  try {
    await transport.write(text)
    if (log) consoleLog.add('out', text)
    return true
  } catch (err) {
    consoleLog.add('err', `No se pudo enviar: ${String(err)}`)
    return false
  }
}

export function isConnected() {
  return transport !== null
}

// -------------------------------------------------------------- recepción
function handleData(chunk: string) {
  for (const r of parser.push(chunk)) {
    if (!r.ok) {
      consoleLog.add('err', `${r.raw}  ← ${r.reason}`)
      continue
    }
    lastFrameAt = performance.now()
    const f = r.frame
    if (f.type !== 'O') consoleLog.add('in', r.raw, f.type === 'T')
    handleFrame(f)
  }
}

function handleFrame(f: Frame) {
  const s = store()
  switch (f.type) {
    case 'T':
      telemetry.pushFrame(f)
      return
    case 'P': {
      const { rmax, ...values } = f.values
      if (rmax !== undefined) s.set({ rateMax: rmax })
      if (!Object.keys(values).length) return
      const params = { ...(s.params ?? {}), ...values }
      // Conserva lo que el usuario está editando y aún no envía
      const draft = { ...(s.draft ?? {}) }
      for (const [k, v] of Object.entries(values)) {
        const editing = s.draft && s.params && s.draft[k] !== s.params[k] && !s.pendingKeys.includes(k)
        if (!editing) draft[k] = v
      }
      s.set({ params, draft })
      return
    }
    case 'A': {
      const key = f.cmd === 'RATE' ? 'rate' : f.detail
      if (f.cmd === 'SET' || f.cmd === 'RATE') s.set({ pendingKeys: s.pendingKeys.filter((k) => k !== key) })
      const msg: Record<string, string> = {
        SAVE: 'Ajustes guardados en la EEPROM del carrito',
        LOAD: 'Ajustes recargados de la EEPROM',
        DEF: 'Ajustes de fábrica (v21) cargados — guárdalos si los quieres conservar',
      }
      if (msg[f.cmd]) s.toast('success', msg[f.cmd])
      return
    }
    case 'E':
      s.toast('error', `Carrito: ${f.message}`)
      return
    case 'L':
      if (f.message.startsWith('LAP')) {
        const ms = Number(f.message.split(',')[1])
        if (Number.isFinite(ms)) addLap(ms, 'auto')
        return
      }
      s.toast('info', f.message)
      return
    case 'O':
      s.set({ latencyMs: Math.max(0, Math.round(performance.now() - f.token)) })
      return
  }
}

// -------------------------------------------------------------- vueltas
function addLap(ms: number, source: 'auto' | 'manual') {
  const s = store()
  lapBoundary = performance.now()
  s.set({ laps: [...s.laps, { index: s.laps.length + 1, ms, source }] })
}

export function markLap() {
  const s = store()
  if (!s.runStartedAt) return
  const from = Math.max(lapBoundary, s.runStartedAt)
  addLap(Math.round(performance.now() - from), 'manual')
}

// Detecta inicio/fin de carrera a partir del estado reportado
telemetry.subscribe((sample) => {
  const running = RUNNING_STATES.includes(sample.state)
  const wasRunning = RUNNING_STATES.includes(prevState)
  if (running && !wasRunning) {
    lapBoundary = performance.now()
    store().set({ runStartedAt: performance.now() })
  } else if (!running && wasRunning) {
    store().set({ runStartedAt: null })
  }
  prevState = sample.state
})

// Estado "lento" para la UI, 4 veces por segundo
setInterval(() => {
  const s = store()
  const latest = telemetry.latest
  const stale = performance.now() - lastFrameAt > 2500
  const patch: Partial<ReturnType<typeof store>> = { hz: telemetry.rate() }
  if (latest) {
    if (latest.state !== s.carState) patch.carState = latest.state
    if (latest.vbat !== s.vbat) patch.vbat = latest.vbat
  }
  if (s.status === 'connected' && stale && s.latencyMs !== null) patch.latencyMs = null
  s.set(patch)
}, 250)

// -------------------------------------------------------------- acciones
export const actions = {
  start: (delayMs = 0) => send(cmd.start(delayMs)),
  stop: () => send(cmd.stop()),
  save: () => send(cmd.save()),
  load: () => send(cmd.load()),
  defaults: () => send(cmd.defaults()),
  refresh: () => send(cmd.get()),
  motorTest: (l: number, r: number) => send(cmd.motors(l, r)),
  async setParam(key: string, value: number) {
    const s = store()
    s.set({ pendingKeys: [...new Set([...s.pendingKeys, key])] })
    const ok = await send(key === 'rate' ? cmd.rate(value) : cmd.set(key, value))
    if (!ok) s.set({ pendingKeys: store().pendingKeys.filter((k) => k !== key) })
    // Si no llega confirmación en 1.5 s, se libera el indicador
    setTimeout(() => {
      if (store().pendingKeys.includes(key)) {
        store().set({ pendingKeys: store().pendingKeys.filter((k) => k !== key) })
        store().toast('error', `Sin confirmación para ${key}`)
      }
    }, 1500)
  },
  /** Envía todos los parámetros del borrador que difieren del carrito */
  async sendDraft() {
    const { draft, params } = store()
    if (!draft) return
    const keys = Object.keys(draft).filter((k) => draft[k] !== undefined && (!params || draft[k] !== params[k]))
    for (const k of keys) await actions.setParam(k, draft[k]!)
    if (!keys.length) store().toast('info', 'No hay cambios por enviar')
  },
}
