import { useEffect, useReducer } from 'react'
import { telemetry } from '../lib/telemetry/telemetryStore'

/**
 * Devuelve la última muestra de telemetría re-renderizando como máximo `fps`
 * veces por segundo, y solo si llegó una trama nueva.
 */
export function useTelemetry(fps = 30) {
  const [, force] = useReducer((x: number) => x + 1, 0)
  useEffect(() => {
    let raf = 0
    let last = 0
    let seen = telemetry.version
    const loop = (t: number) => {
      raf = requestAnimationFrame(loop)
      if (t - last < 1000 / fps) return
      last = t
      if (telemetry.version !== seen) {
        seen = telemetry.version
        force()
      }
    }
    raf = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(raf)
  }, [fps])
  return telemetry.latest
}

/** Re-render periódico (para relojes) */
export function useTicker(ms: number, enabled = true) {
  const [, force] = useReducer((x: number) => x + 1, 0)
  useEffect(() => {
    if (!enabled) return
    const id = setInterval(force, ms)
    return () => clearInterval(id)
  }, [ms, enabled])
}
