import type { TelemetryFrame } from '../protocol/frames'
import { RingBuffer } from './ringBuffer'

/**
 * Telemetría de alta frecuencia FUERA de React. Los componentes la leen en
 * requestAnimationFrame (useFrame / useAnimationFrame) en lugar de re-renderizar.
 */

export const SERIES_KEYS = ['t', 'pos', 'err', 'corr', 'pwmL', 'pwmR', 'vel', 'contrast', 'vbat'] as const
export type SeriesKey = (typeof SERIES_KEYS)[number]

const CAPACITY = 100 * 120 // 2 minutos a 100 Hz

export interface Sample extends TelemetryFrame {
  /** Tiempo del host en segundos desde el inicio de la sesión */
  t: number
}

type Listener = (sample: Sample) => void

class TelemetryStore {
  readonly series: Record<SeriesKey, RingBuffer>
  latest: Sample | null = null
  /** Se incrementa con cada trama: útil para saber si hay datos nuevos */
  version = 0
  private readonly arrivals = new RingBuffer(256)
  private readonly listeners = new Set<Listener>()
  private origin = performance.now()

  constructor() {
    this.series = Object.fromEntries(SERIES_KEYS.map((k) => [k, new RingBuffer(CAPACITY)])) as Record<
      SeriesKey,
      RingBuffer
    >
  }

  /** Reinicia buffers y el origen de tiempo */
  reset() {
    for (const k of SERIES_KEYS) this.series[k].clear()
    this.arrivals.clear()
    this.latest = null
    this.version++
    this.origin = performance.now()
  }

  /** Tiempo actual del host en segundos (misma base que Sample.t) */
  now() {
    return (performance.now() - this.origin) / 1000
  }

  pushFrame(frame: TelemetryFrame, t = this.now()) {
    this.push({ ...frame, t })
  }

  push(sample: Sample) {
    const s = this.series
    s.t.push(sample.t)
    s.pos.push(sample.pos)
    s.err.push(sample.err)
    s.corr.push(sample.corr)
    s.pwmL.push(sample.pwmL)
    s.pwmR.push(sample.pwmR)
    s.vel.push(sample.vel)
    s.contrast.push(sample.contrast)
    s.vbat.push(sample.vbat)
    this.arrivals.push(performance.now())
    this.latest = sample
    this.version++
    for (const l of this.listeners) l(sample)
  }

  subscribe(fn: Listener): () => void {
    this.listeners.add(fn)
    return () => this.listeners.delete(fn)
  }

  /** Tramas recibidas en el último segundo (Hz reales) */
  rate(): number {
    const now = performance.now()
    let n = 0
    for (let i = this.arrivals.length - 1; i >= 0 && now - this.arrivals.at(i) <= 1000; i--) n++
    return n
  }

  /** Datos de la ventana de los últimos `seconds` segundos, listos para uPlot */
  window(seconds: number, keys: SeriesKey[]): number[][] {
    const t = this.series.t
    const lastT = t.last()
    if (lastT === undefined) return [[], ...keys.map(() => [])]
    let n = 0
    for (let i = t.length - 1; i >= 0 && lastT - t.at(i) <= seconds; i--) n++
    return [t.tail(n), ...keys.map((k) => this.series[k].tail(n))]
  }
}

export const telemetry = new TelemetryStore()
