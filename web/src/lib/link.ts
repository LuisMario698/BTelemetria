import { create } from 'zustand'
import { useAppStore } from '../store/useAppStore'
import { consoleLog } from './consoleLog'
import { diagLog } from './diagnostics'
import { detectEnv } from './env'
import { cmd } from './protocol/commands'
import { RUNNING_STATES, type CarState, type Frame } from './protocol/frames'
import { FrameParser } from './protocol/parser'
import { stopRecording } from './sessions/recorder'
import { stopReplay } from './sessions/replay'
import { createTabLink, linksConflict, RELEASE_GRACE_MS } from './tabLink'
import { telemetry } from './telemetry/telemetryStore'
import { bleDeviceLabel, BleTransport, listKnownBleDevices } from './transport/BleTransport'
import { errorText } from './transport/errors'
import { cancelledError, wait } from './transport/retry'
import { diagnoseNoData, GET_RETRY_MS, NO_DATA_TIMEOUT_MS, type NoDataDiagnosis, type RxStats } from './transport/health'
import { loadLastLink, saveLastLink } from './transport/prefs'
import { SimulatorTransport } from './transport/SimulatorTransport'
import { TransportError, type LinkKey, type OpenHooks, type Transport, type TransportKind } from './transport/Transport'
import { DEFAULT_BAUD, listKnownPorts, WebSerialTransport, type SerialPickMode } from './transport/WebSerialTransport'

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
let connecting = false
/** Pings automáticos pendientes: token → hora de envío (los demás $O son de la consola) */
const autoPings = new Map<number, number>()
/** Hasta cuándo los $P recibidos reemplazan lo que el usuario editaba (tras Leer, LOAD o DEF) */
let overwriteDraftUntil = 0
/** Aviso de "Conectado a…": el saludo ($L) del carrito se une a él en lugar de apilar otro */
let connectToast: { id: number; label: string; at: number } | null = null
/** $L que llegó mientras se abría la conexión (el simulador saluda antes de terminar connect) */
let pendingHello: string | null = null
/** El último enlace de hardware que cerró esta pestaña, y cuándo */
let lastHwClose: { key?: LinkKey; at: number } = { at: -Infinity }
/** La primera trama $T tras conectar el carrito dice si ya venía corriendo (AUTO_START) */
let checkAutoStart = false

const store = () => useAppStore.getState()

// -------------------------------------------------------------- salud del enlace
interface LinkHealthState {
  /** Conectado, pero sin tramas válidas tras NO_DATA_TIMEOUT_MS */
  noData: NoDataDiagnosis | null
}

export const useLinkHealth = create<LinkHealthState>(() => ({ noData: null }))

export function dismissNoData() {
  useLinkHealth.setState({ noData: null })
}

let rx: RxStats = { bytes: 0, valid: 0, invalid: 0 }
let gotParams = false
let watchTimers: ReturnType<typeof setTimeout>[] = []

function stopWatch() {
  for (const t of watchTimers) clearTimeout(t)
  watchTimers = []
}

function startWatch(kind: TransportKind, os: ReturnType<typeof detectEnv>['os'], baud: number) {
  stopWatch()
  rx = { bytes: 0, valid: 0, invalid: 0 }
  gotParams = false
  dismissNoData()
  if (kind === 'simulator') return
  // Los primeros bytes justo después de abrir RFCOMM a veces se pierden: se repite $GET
  watchTimers.push(
    setTimeout(() => {
      if (transport && !gotParams) void send(cmd.get())
    }, GET_RETRY_MS),
  )
  watchTimers.push(
    setTimeout(() => {
      if (!transport) return
      const d = diagnoseNoData(rx, kind, os, baud)
      if (!d) return
      useLinkHealth.setState({ noData: d })
      consoleLog.add('err', `${d.title}. Causas probables: ${d.causes.join(' · ')}`)
    }, NO_DATA_TIMEOUT_MS),
  )
}

// -------------------------------------------------------------- conexión
export interface ConnectOptions {
  /** Puerto serie ya autorizado (getPorts): se abre sin selector */
  port?: SerialPort
  /** Dispositivo BLE ya autorizado (getDevices) */
  device?: BluetoothDevice
  /** Selector de Web Serial: solo módulos Bluetooth clásico ('bluetooth') o todos los puertos ('any') */
  mode?: SerialPickMode
  /** Solo para cable USB o puertos del sistema; en RFCOMM se ignora */
  baud?: number
  /** No mostrar el error como toast (el diálogo lo muestra en su lugar) */
  silent?: boolean
  /**
   * Progreso de la apertura para la UI: reintentos u otra pestaña soltando el
   * carrito. null = vuelve al texto por defecto (se está abriendo).
   */
  onProgress?: (text: string | null) => void
  /** Cancela la conexión mientras se abre (al cerrar el diálogo); no deja el puerto abierto */
  signal?: AbortSignal
}

// -------------------------------------------------------------- otras pestañas
/**
 * Aviso de la pestaña que soltó el carrito. No dice que la otra se conectó: al
 * soltarlo aún no se sabe (puede fallar o cancelarse).
 */
export const RELEASED_NOTE = 'Otra pestaña pidió el carrito; aquí se desconectó.'

/**
 * El módulo Bluetooth acepta un solo enlace: otra pestaña que va a abrir el mismo
 * dispositivo (misma huella) le pide a esta que lo suelte.
 */
const tabLink = createTabLink({
  isHolding: (key) => {
    const t = transport
    return !!t && t.kind !== 'simulator' && linksConflict(key, t.linkKey)
  },
  release: async () => {
    const t = transport
    if (!t) return false
    // Si ya se estaba cerrando (se perdió el enlace), ese aviso basta
    const requested = !t.closing
    await disconnect()
    return requested
  },
  onReleased: () => {
    consoleLog.add('info', RELEASED_NOTE)
    // La pestaña suele estar en segundo plano: la franja "Sin conexión" lo conserva
    store().set({ linkNote: RELEASED_NOTE })
    store().toast('info', RELEASED_NOTE)
  },
})
import.meta.hot?.dispose(() => tabLink.close())

/** Ganchos de apertura para los transportes de hardware (mismo camino para el selector y los ya autorizados) */
function openHooks(opts: ConnectOptions): OpenHooks {
  const progress = (text: string, detail?: string) => {
    const line = detail ? `Falló el intento (navegador: ${detail}). ${text}` : text
    consoleLog.add('info', line)
    diagLog.add(line)
    opts.onProgress?.(text)
  }
  return {
    signal: opts.signal,
    onProgress: progress,
    onDiagnostic: (line) => {
      diagLog.add(line)
      // Qué canal BLE se usa: visible en Consola para poder copiarlo
      if (/^(Perfil UART|El módulo rechazó)/.test(line)) consoleLog.add('info', line)
    },
    beforeOpen: async (key) => {
      // Esta misma pestaña acaba de cerrar ese enlace: el módulo tarda en soltarlo
      const since = performance.now() - lastHwClose.at
      if (lastHwClose.key === key && since < RELEASE_GRACE_MS) await wait(RELEASE_GRACE_MS - since, opts.signal)
      let waited = false
      const r = await tabLink.requestRelease({
        key,
        signal: opts.signal,
        onWaiting: (count) => {
          waited = true
          progress(count > 1 ? 'Desconectando las otras pestañas…' : 'Desconectando la otra pestaña…')
        },
      })
      // Ya soltaron el carrito: ahora se abre en esta pestaña
      if (waited) opts.onProgress?.(null)
      if (r.holders && r.released < r.holders) consoleLog.add('info', 'Otra pestaña no confirmó que soltó el carrito; se intenta de todos modos.')
    },
  }
}

/**
 * Conecta y devuelve null si todo salió bien, o el error para mostrarlo.
 * Importante: el selector del navegador solo abre si se pide justo tras el clic,
 * así que aquí no hay esperas antes de requestPort/requestDevice. Las esperas
 * (otras pestañas, reintentos del módulo) van después, en los ganchos de apertura.
 * Los dispositivos ya autorizados (Reconectar, reconnectLast) pasan por aquí igual.
 */
export async function connect(kind: TransportKind, opts: ConnectOptions = {}): Promise<TransportError | null> {
  if (connecting) return new TransportError('Ya hay una conexión en curso.', 'busy')
  connecting = true
  try {
    if (transport) await disconnect()
    if (store().replay) stopReplay()
    const env = detectEnv()
    const baud = opts.baud ?? DEFAULT_BAUD
    /** Se canceló justo cuando terminaba de abrir: lo que mande al cerrarse no cuenta */
    let discarded = false
    const events = {
      onData: (chunk: string) => {
        if (!discarded) handleData(chunk)
      },
      onClose: (reason?: string, detail?: string) => {
        if (!discarded) handleClose(reason, detail)
      },
    }
    const t: Transport =
      kind === 'simulator'
        ? new SimulatorTransport(events, { signal: opts.signal })
        : kind === 'ble'
          ? new BleTransport(events, { ...openHooks(opts), device: opts.device, os: env.os })
          : new WebSerialTransport(kind, events, {
              ...openHooks(opts),
              mode: opts.mode,
              baudRate: baud,
              port: opts.port,
              bluetoothFilters: env.hasSerialBluetooth,
              os: env.os,
            })
    store().set({ status: 'connecting', transportKind: kind, linkNote: null })
    pendingHello = null
    diagLog.add(attemptText(kind, opts))
    try {
      await t.connect()
      // Se cerró el diálogo justo cuando terminaba de abrir (o el simulador): no se queda conectado
      if (opts.signal?.aborted) {
        discarded = true
        await t.disconnect().catch(() => undefined)
        if (kind !== 'simulator') lastHwClose = { key: t.linkKey, at: performance.now() }
        throw cancelledError()
      }
    } catch (err) {
      pendingHello = null
      store().set({ status: 'disconnected', transportKind: null })
      const e =
        err instanceof TransportError
          ? err
          : new TransportError('No se pudo conectar con el carrito.', 'unknown', undefined, errorText(err))
      const text = e.hint ? `${e.message} ${e.hint}` : e.message
      diagLog.add(`Error [${e.code}]: ${e.message}${e.detail ? ` | navegador: ${e.detail}` : ''}`)
      // Cancelar a medio abrir (cerrar el diálogo) no es un error: solo queda en la consola
      const quiet = e.code === 'cancelled' || e.code === 'aborted'
      consoleLog.add(quiet ? 'info' : 'err', e.detail ? `${text} (navegador: ${e.detail})` : text)
      if (!opts.silent && e.code !== 'aborted') store().toast(e.code === 'cancelled' ? 'info' : 'error', text)
      return e
    }
    transport = t
    parser.reset()
    telemetry.reset()
    autoPings.clear()
    lastFrameAt = performance.now()
    // Nada del enlace anterior: sin estado ni batería hasta que llegue la primera trama
    store().set({
      status: 'connected',
      deviceLabel: t.label,
      params: null,
      draft: null,
      pendingKeys: [],
      laps: [],
      rateMax: null,
      carState: 'STOP',
      vbat: 0,
      lastRunMs: null,
    })
    // La próxima vez el diálogo ofrece primero este método (y este módulo BLE)
    if (kind !== 'simulator') {
      saveLastLink(t instanceof BleTransport ? { kind, name: t.deviceName || undefined, id: t.deviceId || undefined } : { kind })
    }
    const baudNote = kind === 'serial' ? ` a ${baud} baud` : ''
    consoleLog.add('info', `Conectado a ${t.label}${baudNote}`)
    diagLog.add(`Conectado: ${t.label}${baudNote}`)
    for (const n of t.notices ?? []) {
      consoleLog.add('err', n)
      store().toast('info', n)
    }
    const hello = pendingHello
    pendingHello = null
    const text = hello ? `Conectado a ${t.label}. ${hello}` : `Conectado a ${t.label}`
    connectToast = hello ? null : { id: store().toast('success', text), label: t.label, at: performance.now() }
    if (hello) store().toast('success', text)
    startWatch(kind, env.os, baud)
    checkAutoStart = kind !== 'simulator'
    void send(cmd.get())
    pingTimer = setInterval(sendAutoPing, 1000)
    return null
  } finally {
    connecting = false
  }
}

const METHOD_NAME: Record<TransportKind, string> = {
  bluetooth: 'Bluetooth clásico (RFCOMM)',
  ble: 'Bluetooth LE',
  serial: 'Puerto serie',
  simulator: 'Simulador',
}

/** "Intento: Bluetooth clásico (RFCOMM), con la lista del navegador" (para el diagnóstico) */
function attemptText(kind: TransportKind, opts: ConnectOptions): string {
  const how = opts.port || opts.device ? 'ya autorizado' : kind === 'simulator' ? '' : 'con la lista del navegador'
  const mode = kind === 'serial' && opts.mode ? `, lista: ${opts.mode === 'any' ? 'todos los puertos' : 'Bluetooth'}` : ''
  return `Intento: ${METHOD_NAME[kind]}${how ? `, ${how}` : ''}${mode}`
}

// -------------------------------------------------------------- dispositivos recordados
export interface RememberedDevice {
  id: string
  label: string
  kind: 'bluetooth' | 'serial' | 'ble'
  /**
   * Es el último dispositivo con el que se conectó en este navegador. Un puerto
   * autorizado que nunca abrió (p. ej. el RFCOMM de un BT04-A en Mac) no lo es,
   * ni el último puerto si después funcionó Bluetooth LE.
   */
  last?: boolean
  port?: SerialPort
  device?: BluetoothDevice
}

/** Puertos y dispositivos que el navegador ya autorizó (sin selector) */
export async function listRemembered(): Promise<RememberedDevice[]> {
  const env = detectEnv()
  const [ports, devices] = await Promise.all([listKnownPorts(env.os), listKnownBleDevices()])
  const lastLink = loadLastLink()
  const bleWasLast = lastLink?.kind === 'ble'
  return [
    ...ports.map((p, i) => ({
      id: `serial-${i}`,
      label: p.label,
      kind: p.bluetooth ? ('bluetooth' as const) : ('serial' as const),
      last: p.last && !bleWasLast,
      port: p.port,
    })),
    ...devices.map((d) => ({
      id: `ble-${d.id}`,
      label: bleDeviceLabel(d),
      kind: 'ble' as const,
      last: bleWasLast && !!lastLink.id && lastLink.id === d.id,
      device: d,
    })),
  ]
}

export function connectRemembered(d: RememberedDevice, opts: Omit<ConnectOptions, 'port' | 'device'> = {}) {
  return connect(d.kind, { ...opts, port: d.port, device: d.device })
}

/**
 * Reconecta con un clic al último dispositivo usado (si no, prefiere uno del
 * método que funcionó la última vez, luego un puerto Bluetooth)
 */
export async function reconnectLast(opts: Omit<ConnectOptions, 'port' | 'device'> = {}): Promise<TransportError | null> {
  const list = await listRemembered()
  const lastKind = loadLastLink()?.kind
  const first =
    list.find((d) => d.last) ?? (lastKind && list.find((d) => d.kind === lastKind)) ?? list.find((d) => d.kind === 'bluetooth') ?? list[0]
  if (!first) return new TransportError('No hay dispositivos autorizados todavía.', 'no-devices')
  return connectRemembered(first, opts)
}

/** Quita el permiso guardado del navegador para ese dispositivo */
export async function forgetRemembered(d: RememberedDevice) {
  try {
    await (d.port?.forget?.() ?? d.device?.forget?.())
  } catch {
    /* el navegador no lo permite: no pasa nada */
  }
}

export async function disconnect() {
  const t = transport
  if (!t) return
  await t.disconnect()
}

function handleClose(reason?: string, detail?: string) {
  if (transport && transport.kind !== 'simulator') lastHwClose = { key: transport.linkKey, at: performance.now() }
  checkAutoStart = false
  if (pingTimer) clearInterval(pingTimer)
  pingTimer = null
  autoPings.clear()
  connectToast = null
  stopWatch()
  dismissNoData()
  transport = null
  // Al reconectar con el carrito ya corriendo, el inicio de carrera debe detectarse de nuevo
  prevState = 'STOP'
  if (store().recording) void stopRecording()
  const { runStartedAt } = store()
  // Estado y batería se borran: al reconectar sin tramas no deben quedar los del enlace anterior
  store().set({
    status: 'disconnected',
    transportKind: null,
    hz: 0,
    latencyMs: null,
    runStartedAt: null,
    carState: 'STOP',
    vbat: 0,
    ...(runStartedAt ? { lastRunMs: Math.round(performance.now() - runStartedAt) } : {}),
  })
  // El texto original del navegador (en inglés) solo va a la consola
  const line = reason ? (detail ? `${reason} (navegador: ${detail})` : reason) : 'Desconectado'
  consoleLog.add(reason ? 'err' : 'info', line)
  diagLog.add(`Cerrado: ${line}`)
  if (reason) store().toast('error', reason)
}

function sendAutoPing() {
  const now = performance.now()
  const token = Math.round(now)
  for (const [k, at] of autoPings) if (now - at > 5000) autoPings.delete(k)
  autoPings.set(token, now)
  void send(cmd.ping(token), false)
}

export async function send(text: string, log = true): Promise<boolean> {
  if (!transport) {
    store().toast('error', 'No hay conexión con el carrito.')
    return false
  }
  // Módulo BLE que solo notifica: los pings automáticos se omiten sin ruido
  if (transport.canWrite === false) {
    if (log) consoleLog.add('err', `No se envió ${text.trim()}: el módulo no acepta comandos.`)
    return false
  }
  try {
    await transport.write(text)
    if (log) consoleLog.add('out', text)
    lastSendError = ''
    return true
  } catch (err) {
    // El mismo error en cada ping se registra una sola vez
    const msg = `No se pudo enviar: ${String(err)}`
    if (msg !== lastSendError) {
      consoleLog.add('err', msg)
      diagLog.add(msg)
    }
    lastSendError = msg
    return false
  }
}

/** Último error de envío, para no repetirlo en la consola */
let lastSendError = ''

export function isConnected() {
  return transport !== null
}

// -------------------------------------------------------------- recepción
function handleData(chunk: string) {
  rx.bytes += chunk.length
  for (const r of parser.push(chunk)) {
    if (!r.ok) {
      rx.invalid++
      consoleLog.add('err', `${r.raw}  ← ${r.reason}`)
      continue
    }
    rx.valid++
    if (useLinkHealth.getState().noData) {
      dismissNoData()
      consoleLog.add('info', 'Ya llegan tramas válidas')
    }
    lastFrameAt = performance.now()
    const f = r.frame
    // Los $O de los pings automáticos no se muestran; los de un PING manual sí
    if (f.type !== 'O' || !autoPings.has(f.token)) consoleLog.add('in', r.raw, f.type === 'T')
    handleFrame(f)
  }
}

function handleFrame(f: Frame) {
  const s = store()
  switch (f.type) {
    case 'T':
      if (checkAutoStart) {
        checkAutoStart = false
        noteAutoStart(f.state)
      }
      telemetry.pushFrame(f)
      return
    case 'P': {
      gotParams = true
      const { rmax, ...values } = f.values
      if (rmax !== undefined) s.set({ rateMax: rmax })
      if (!Object.keys(values).length) return
      const params = { ...(s.params ?? {}), ...values }
      // Conserva lo que el usuario está editando y aún no envía, salvo justo
      // después de Leer, Recargar o Valores de fábrica: ahí manda el carrito
      const force = performance.now() < overwriteDraftUntil
      const draft = { ...(s.draft ?? {}) }
      for (const [k, v] of Object.entries(values)) {
        const editing = !force && s.draft && s.params && s.draft[k] !== s.params[k] && !s.pendingKeys.includes(k)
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
    case 'L': {
      if (f.message.startsWith('LAP')) {
        const ms = Number(f.message.split(',')[1])
        if (Number.isFinite(ms)) addLap(ms, 'auto')
        return
      }
      // El saludo del carrito justo al conectar se une al aviso de conexión
      if (s.status === 'connecting') {
        pendingHello = f.message
        return
      }
      const c = connectToast
      connectToast = null
      if (c && performance.now() - c.at < 3000 && s.updateToast(c.id, `Conectado a ${c.label}. ${f.message}`)) return
      s.toast('info', f.message)
      return
    }
    case 'O': {
      const sentAt = autoPings.get(f.token)
      if (sentAt === undefined) return
      autoPings.delete(f.token)
      s.set({ latencyMs: Math.max(0, Math.round(performance.now() - sentAt)) })
      return
    }
  }
}

/**
 * Con AUTO_START el carrito arranca solo al prenderse: si al conectar ya venía
 * corriendo, se avisa (si no, el 3D moviéndose solo parece el simulador)
 */
function noteAutoStart(state: CarState) {
  const text = RUNNING_STATES.includes(state)
    ? 'El carrito ya venía corriendo (arranca solo al prenderlo). Presiona Stop o Espacio para detenerlo.'
    : state === 'WAIT'
      ? 'El carrito está por arrancar. Presiona Stop o Espacio para detenerlo.'
      : null
  if (!text) return
  consoleLog.add('info', text)
  store().toast('info', text)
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
  // En una reproducción las muestras vienen de la grabación: no hay carrera en vivo que cronometrar
  if (store().replay) {
    prevState = 'STOP'
    return
  }
  const running = RUNNING_STATES.includes(sample.state)
  const wasRunning = RUNNING_STATES.includes(prevState)
  if (running && !wasRunning) {
    lapBoundary = performance.now()
    store().set({ runStartedAt: performance.now(), lastRunMs: null })
  } else if (!running && wasRunning) {
    // El cronómetro conserva el tiempo final hasta el siguiente Start
    const started = store().runStartedAt
    store().set({ runStartedAt: null, lastRunMs: started ? Math.round(performance.now() - started) : null })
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
/** Lo siguiente que mande el carrito reemplaza lo editado sin enviar */
function readBack(text: string) {
  overwriteDraftUntil = performance.now() + 2000
  return send(text)
}

export const actions = {
  start: (delayMs = 0) => send(cmd.start(delayMs)),
  stop: () => send(cmd.stop()),
  save: () => send(cmd.save()),
  load: () => readBack(cmd.load()),
  defaults: () => readBack(cmd.defaults()),
  refresh: () => readBack(cmd.get()),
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
