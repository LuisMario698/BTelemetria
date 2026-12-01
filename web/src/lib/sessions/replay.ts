import { useAppStore, type Lap } from '../../store/useAppStore'
import { RUNNING_STATES } from '../protocol/frames'
import { telemetry, type Sample } from '../telemetry/telemetryStore'
import type { SessionMeta } from './db'
import { loadSamples } from './db'

/** Reproduce una sesión grabada empujando sus muestras al telemetryStore. */
let samples: Sample[] = []
let cursor = 0
let timer: ReturnType<typeof setInterval> | null = null
let lastWall = 0
/** Vueltas de la grabación con el segundo en que terminan (tiempo de la grabación) */
let replayLaps: (Lap & { at: number })[] = []
/** Vueltas en vivo que había antes de reproducir: se devuelven al salir */
let liveLaps: Lap[] | null = null

const PRELOAD_S = 12
/** Paso máximo del reloj: si el hilo principal se traba (montar el Tablero), no se salta la carrera */
const MAX_STEP_S = 0.1

/** Tramas por segundo de la grabación (lo que se muestra en "Hz" al reproducir) */
function recordingRate(list: Sample[]) {
  if (list.length < 2) return 0
  const span = list[list.length - 1].t - list[0].t
  return span > 0 ? Math.round((list.length - 1) / span) : 0
}

/**
 * Las vueltas guardadas solo traen su duración: se colocan en el tiempo desde
 * el primer instante en que el carrito corre, una tras otra.
 */
function placeLaps(laps: Lap[], list: Sample[]) {
  const start = list.find((s) => RUNNING_STATES.includes(s.state))?.t ?? list[0]?.t ?? 0
  let at = start
  return laps.map((l) => {
    at += l.ms / 1000
    return { ...l, at }
  })
}

/** Vueltas ya alcanzadas en `position` (solo cambia el store si cambió la cuenta) */
function syncLaps(position: number) {
  const s = useAppStore.getState()
  let n = 0
  while (n < replayLaps.length && replayLaps[n].at <= position) n++
  if (n !== s.laps.length || (n > 0 && s.laps[n - 1] !== replayLaps[n - 1])) s.set({ laps: replayLaps.slice(0, n) })
}

export async function startReplay(meta: SessionMeta) {
  if (meta.id === undefined) return
  samples = await loadSamples(meta.id)
  if (!samples.length) {
    useAppStore.getState().toast('error', 'La sesión no tiene datos.')
    return
  }
  const state = useAppStore.getState()
  if (!state.replay) liveLaps = state.laps
  replayLaps = placeLaps(meta.laps ?? [], samples)
  // Arranca en pausa y empieza a correr en el primer cuadro ya montado el Tablero
  state.set({
    view: 'dashboard',
    replay: {
      sessionId: meta.id,
      name: meta.name,
      playing: false,
      speed: 1,
      position: 0,
      duration: samples[samples.length - 1].t,
      rate: recordingRate(samples),
    },
    laps: [],
  })
  seekReplay(0)
  if (timer) clearInterval(timer)
  timer = setInterval(tick, 16)
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      const r = useAppStore.getState().replay
      if (r && r.sessionId === meta.id) setReplayPlaying(true)
    }),
  )
}

function tick() {
  const { replay, set } = useAppStore.getState()
  if (!replay) return
  const now = performance.now()
  const dt = Math.min((now - lastWall) / 1000, MAX_STEP_S)
  lastWall = now
  if (!replay.playing) return
  const position = Math.min(replay.duration, replay.position + dt * replay.speed)
  while (cursor < samples.length && samples[cursor].t <= position) {
    telemetry.push(samples[cursor])
    cursor++
  }
  set({ replay: { ...replay, position, playing: position < replay.duration } })
  syncLaps(position)
}

export function seekReplay(position: number) {
  const { replay, set } = useAppStore.getState()
  if (!replay) return
  telemetry.reset()
  cursor = 0
  while (cursor < samples.length && samples[cursor].t < position - PRELOAD_S) cursor++
  while (cursor < samples.length && samples[cursor].t <= position) {
    telemetry.push(samples[cursor])
    cursor++
  }
  lastWall = performance.now()
  set({ replay: { ...replay, position } })
  syncLaps(position)
}

export function setReplayPlaying(playing: boolean) {
  const { replay, set } = useAppStore.getState()
  if (!replay) return
  if (playing && replay.position >= replay.duration) {
    seekReplay(0)
  }
  lastWall = performance.now()
  set({ replay: { ...useAppStore.getState().replay!, playing } })
}

export function setReplaySpeed(speed: number) {
  const { replay, set } = useAppStore.getState()
  if (replay) set({ replay: { ...replay, speed } })
}

export function stopReplay() {
  if (timer) clearInterval(timer)
  timer = null
  samples = []
  replayLaps = []
  telemetry.reset()
  // Vuelven las vueltas en vivo que había antes de reproducir
  useAppStore.getState().set({ replay: null, carState: 'STOP', laps: liveLaps ?? [] })
  liveLaps = null
}
