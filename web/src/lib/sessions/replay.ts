import { useAppStore } from '../../store/useAppStore'
import { telemetry, type Sample } from '../telemetry/telemetryStore'
import type { SessionMeta } from './db'
import { loadSamples } from './db'

/** Reproduce una sesión grabada empujando sus muestras al telemetryStore. */
let samples: Sample[] = []
let cursor = 0
let timer: ReturnType<typeof setInterval> | null = null
let lastWall = 0

const PRELOAD_S = 12

export async function startReplay(meta: SessionMeta) {
  if (meta.id === undefined) return
  samples = await loadSamples(meta.id)
  if (!samples.length) {
    useAppStore.getState().toast('error', 'La sesión no tiene datos.')
    return
  }
  useAppStore.getState().set({
    view: 'dashboard',
    replay: {
      sessionId: meta.id,
      name: meta.name,
      playing: true,
      speed: 1,
      position: 0,
      duration: samples[samples.length - 1].t,
    },
    laps: meta.laps,
  })
  seekReplay(0)
  lastWall = performance.now()
  if (timer) clearInterval(timer)
  timer = setInterval(tick, 16)
}

function tick() {
  const { replay, set } = useAppStore.getState()
  if (!replay) return
  const now = performance.now()
  const dt = (now - lastWall) / 1000
  lastWall = now
  if (!replay.playing) return
  const position = Math.min(replay.duration, replay.position + dt * replay.speed)
  while (cursor < samples.length && samples[cursor].t <= position) {
    telemetry.push(samples[cursor])
    cursor++
  }
  set({ replay: { ...replay, position, playing: position < replay.duration } })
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
  telemetry.reset()
  useAppStore.getState().set({ replay: null, carState: 'IDLE' })
}
