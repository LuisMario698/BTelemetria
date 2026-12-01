import { useEffect, useReducer, useState } from 'react'
import { telemetry, type Sample } from '../lib/telemetry/telemetryStore'

/**
 * Reloj de pantalla compartido: una sola vez cada 1/DISPLAY_FPS s toma la
 * última muestra y avisa a todas las lecturas. Así el chip del 3D, Posición,
 * Motores, Sensores y la leyenda de las gráficas muestran siempre el mismo
 * valor, sin depender de cuándo corre el requestAnimationFrame de cada una.
 */
export const DISPLAY_FPS = 15

type DisplayListener = (s: Sample | null) => void

export const display = {
  sample: null as Sample | null,
  /** Cambia cada vez que se publica una muestra distinta */
  version: 0,
  listeners: new Set<DisplayListener>(),
}

let raf = 0
let lastTick = 0
let seenVersion = -1

function tick(t: number) {
  raf = requestAnimationFrame(tick)
  if (t - lastTick < 1000 / DISPLAY_FPS - 2) return
  lastTick = t
  if (telemetry.version === seenVersion) return
  seenVersion = telemetry.version
  display.sample = telemetry.latest
  display.version++
  for (const l of display.listeners) l(display.sample)
}

/** Se suscribe al reloj de pantalla; arranca el rAF con el primer suscriptor */
export function subscribeDisplay(fn: DisplayListener): () => void {
  display.listeners.add(fn)
  if (!raf && typeof requestAnimationFrame !== 'undefined') {
    // Al arrancar se toma la muestra actual para no mostrar una vieja hasta el primer tick
    display.sample = telemetry.latest
    display.version++
    seenVersion = telemetry.version
    raf = requestAnimationFrame(tick)
  }
  return () => {
    display.listeners.delete(fn)
    if (!display.listeners.size && raf) {
      cancelAnimationFrame(raf)
      raf = 0
      seenVersion = -1
    }
  }
}

/** Última muestra de telemetría al ritmo del reloj de pantalla (DISPLAY_FPS). */
export function useTelemetry() {
  const [, force] = useReducer((x: number) => x + 1, 0)
  useEffect(() => subscribeDisplay(() => force()), [])
  // Al montar todavía no hay tick: se lee directo del store
  return display.version === 0 ? telemetry.latest : display.sample
}

/**
 * Reloj para cronómetros: devuelve `performance.now()` (o `Date.now()` con
 * wall=true) actualizado cada `ms` mientras `enabled`.
 */
export function useNow(ms: number, enabled = true, wall = false) {
  const read = () => (wall ? Date.now() : performance.now())
  const [now, setNow] = useState(read)
  useEffect(() => {
    if (!enabled) return
    const tick = () => setNow(wall ? Date.now() : performance.now())
    tick()
    const id = setInterval(tick, ms)
    return () => clearInterval(id)
  }, [ms, enabled, wall])
  return now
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
