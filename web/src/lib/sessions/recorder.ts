import { useAppStore } from '../../store/useAppStore'
import { telemetry, type Sample } from '../telemetry/telemetryStore'
import { computeStats, saveSession } from './db'

const MAX_SAMPLES = 100 * 60 * 15 // 15 min a 100 Hz

/** Nombre automático de una carrera: su fecha y hora */
export function autoSessionName(createdAt: number) {
  return `Carrera ${new Date(createdAt).toLocaleString('es-MX', { dateStyle: 'short', timeStyle: 'short' })}`
}

let samples: Sample[] = []
let unsubscribe: (() => void) | null = null
let t0 = 0
let lapsAtStart = 0

export function startRecording() {
  const store = useAppStore.getState()
  if (store.recording) return
  samples = []
  t0 = telemetry.now()
  lapsAtStart = store.laps.length
  unsubscribe = telemetry.subscribe((s) => {
    if (samples.length < MAX_SAMPLES) samples.push({ ...s, sensors: [...s.sensors], t: s.t - t0 })
  })
  store.set({ recording: true, recordStartedAt: Date.now() })
}

export async function stopRecording(): Promise<number | null> {
  const store = useAppStore.getState()
  if (!store.recording) return null
  unsubscribe?.()
  unsubscribe = null
  store.set({ recording: false, recordStartedAt: null })
  if (samples.length < 5) {
    store.toast('info', 'Grabación vacía: no llegó telemetría.')
    return null
  }
  const laps = store.laps.slice(lapsAtStart)
  const createdAt = Date.now()
  const name = autoSessionName(createdAt)
  const id = await saveSession(
    {
      name,
      createdAt,
      durationS: samples[samples.length - 1].t,
      frameCount: samples.length,
      source: store.transportKind ?? 'desconocido',
      params: store.params,
      laps,
      stats: computeStats(samples, laps),
    },
    samples,
  )
  samples = []
  store.toast('success', `Guardada "${name}"`)
  return id
}
