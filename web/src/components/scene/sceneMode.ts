import * as THREE from 'three'
import { POS_CENTER } from '../../lib/protocol/frames'
import { telemetry } from '../../lib/telemetry/telemetryStore'
import { CAR, V_MAX_CM } from './carGeometry'

/**
 * Estado compartido de la escena, fuera de React: se muta en useFrame.
 *
 * p ∈ [0, 1] es el avance lineal de la transición (0 = plano técnico, 1 = sólido).
 * Un solo plano de corte recorre todo el mundo de frente (−Z) a atrás:
 * llega rápido desde el fondo de la pista, cruza el carrito a velocidad
 * constante en ~1.2 s y se aleja rápido por detrás. Al desconectar, al revés.
 *
 * Los planos complementarios solo cambian `constant` (three recorta donde la
 * distancia con signo es negativa):
 * - sf es la posición del plano en el piso: la lona y la sombra conservan
 *   z ≤ sf y la grilla z ≥ sf.
 * - s = sf limitado al largo del carrito: el sólido conserva z ≤ s y las
 *   líneas del plano técnico z ≥ s.
 */

export const SWEEP_FROM = -17.0
export const SWEEP_TO = 2.6
/** Tiempo que tarda el plano en cruzar el carrito */
export const SWEEP_SECONDS = 1.2
/** Fracción de la transición en la que el plano cruza el carrito (el resto es el piso lejano) */
const CAR_SPAN = 0.7
const Q_IN = (1 - CAR_SPAN) / 2
const Q_OUT = 1 - Q_IN
/** Duración total de la transición */
export const TRANSITION_SECONDS = SWEEP_SECONDS / CAR_SPAN
/** Aceleración del plano fuera del carrito: a q = 0 ya está a ~280 cm, oculto por la niebla */
const FAR_RATE = 40
/** "Infinito" para los planos al terminar (un uniform con Infinity no es fiable) */
const FAR = 1e5

export interface SceneMode {
  /** Objetivo: 1 en vivo (conectado o repetición), 0 en espera */
  target: 0 | 1
  /** Se incrementa en cada cambio de objetivo */
  epoch: number
  /** Segundos desde el último cambio de objetivo */
  sinceChange: number
  p: number
  /** p con easeInOutCubic (niebla y fundidos globales) */
  e: number
  /** Posición Z del plano de barrido en el piso (±FAR fuera de la transición) */
  sf: number
  /** Posición Z del plano de barrido sobre el carrito (sf limitado a SWEEP_FROM..SWEEP_TO) */
  s: number
  /** 0..1: el plano de barrido está cruzando el carrito (para el marco de sección) */
  onCar: number
  reduced: boolean
  /** Frames dibujados (los primeros sirven para compilar todos los shaders) */
  frame: number
  solidCut: THREE.Plane
  lineCut: THREE.Plane
  /** Lona, línea y sombra: z ≤ sf */
  floorCut: THREE.Plane
  /** Grilla del plano técnico: z ≥ sf */
  gridCut: THREE.Plane
  fogColor: THREE.Color
  /** px opacos al pie del viewport (franja de conexión), para encuadrar en espera */
  insetBottom: number

  // Cinemática estimada desde la telemetría (cm/s y rad/s), ya escalada por e
  vL: number
  vR: number
  v: number
  omega: number
  /** Alabeo de la carrocería (rad) */
  roll: number
  /** Brillo 0..1 de cada LED de la regleta (índice 0 = D8) */
  leds: Float32Array
  /** X de la línea bajo la regleta (cm), según la posición medida */
  lineX: number
  /** false en 'Buscando línea' y 'Sin línea' */
  tracking: boolean

  // Internos
  rawL: number
  rawR: number
  lastVersion: number
  lastFresh: number
}

export function createSceneMode(live: boolean): SceneMode {
  const t: 0 | 1 = live ? 1 : 0
  const m: SceneMode = {
    target: t,
    epoch: 0,
    sinceChange: 100,
    p: t,
    e: t,
    sf: 0,
    s: 0,
    onCar: 0,
    reduced: false,
    frame: 0,
    solidCut: new THREE.Plane(new THREE.Vector3(0, 0, -1), 0),
    lineCut: new THREE.Plane(new THREE.Vector3(0, 0, 1), 0),
    floorCut: new THREE.Plane(new THREE.Vector3(0, 0, -1), 0),
    gridCut: new THREE.Plane(new THREE.Vector3(0, 0, 1), 0),
    fogColor: new THREE.Color('#0e1013'),
    insetBottom: 0,
    vL: 0,
    vR: 0,
    v: 0,
    omega: 0,
    roll: 0,
    leds: new Float32Array(8),
    lineX: 0,
    tracking: true,
    rawL: 0,
    rawR: 0,
    lastVersion: -1,
    lastFresh: 0,
  }
  applySweep(m)
  return m
}

export function setModeTarget(m: SceneMode, live: boolean) {
  const t: 0 | 1 = live ? 1 : 0
  if (t === m.target) return
  m.target = t
  m.epoch++
  m.sinceChange = 0
}

export function setInsetBottom(m: SceneMode, px: number) {
  m.insetBottom = px
}

export function setReducedMotion(m: SceneMode, reduced: boolean) {
  m.reduced = reduced
}

export const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x)
export const smoothstep = (a: number, b: number, x: number) => {
  const t = clamp01((x - a) / (b - a))
  return t * t * (3 - 2 * t)
}
export const easeInOutCubic = (p: number) => (p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2)
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t

/**
 * Posición del plano en el piso según el avance lineal q: velocidad constante
 * sobre el carrito y crecimiento exponencial afuera (misma velocidad en la
 * unión, así que no hay saltos).
 */
export function sweepZ(q: number): number {
  if (q <= 0) return -FAR
  if (q >= 1) return FAR
  const v = (SWEEP_TO - SWEEP_FROM) / CAR_SPAN
  if (q < Q_IN) return SWEEP_FROM - (v * (Math.exp(FAR_RATE * (Q_IN - q)) - 1)) / FAR_RATE
  if (q > Q_OUT) return SWEEP_TO + (v * (Math.exp(FAR_RATE * (q - Q_OUT)) - 1)) / FAR_RATE
  return SWEEP_FROM + v * (q - Q_IN)
}

function applySweep(m: SceneMode) {
  m.e = easeInOutCubic(m.p)
  m.sf = sweepZ(m.p)
  m.s = Math.max(SWEEP_FROM, Math.min(SWEEP_TO, m.sf))
  m.onCar = smoothstep(Q_IN - 0.04, Q_IN + 0.02, m.p) * (1 - smoothstep(Q_OUT - 0.02, Q_OUT + 0.04, m.p))
  m.solidCut.constant = m.s
  m.lineCut.constant = -m.s
  m.floorCut.constant = m.sf
  m.gridCut.constant = -m.sf
}

/** Avanza la transición y lee la telemetría. Se llama una vez por frame, antes que el resto. */
export function stepSceneMode(m: SceneMode, dt: number) {
  m.frame++
  m.sinceChange += dt
  const goal = m.target
  if (m.reduced) m.p = goal
  else if (m.p < goal) m.p = Math.min(goal, m.p + dt / TRANSITION_SECONDS)
  else if (m.p > goal) m.p = Math.max(goal, m.p - dt / TRANSITION_SECONDS)
  applySweep(m)

  const now = performance.now() / 1000
  if (telemetry.version !== m.lastVersion) {
    m.lastVersion = telemetry.version
    m.lastFresh = now
  }
  const latest = telemetry.latest
  // En espera se ignora la telemetría (puede quedar la última trama tras desconectar)
  const t = m.target === 1 && latest !== null && now - m.lastFresh < 0.6 ? latest : null
  const tl = t ? (Math.max(-255, Math.min(255, t.pwmL)) / 255) * V_MAX_CM : 0
  const tr = t ? (Math.max(-255, Math.min(255, t.pwmR)) / 255) * V_MAX_CM : 0
  // Al pasar a espera las ruedas frenan en ~0.5 s
  const kv = 1 - Math.exp(-dt / 0.12)
  m.rawL += (tl - m.rawL) * kv
  m.rawR += (tr - m.rawR) * kv
  m.vL = m.rawL * m.e
  m.vR = m.rawR * m.e
  m.v = (m.vL + m.vR) / 2
  m.omega = (m.vR - m.vL) / CAR.track

  // Alabeo sutil (±0.6°) por la aceleración lateral; a la izquierda (ω > 0) baja el lado derecho
  const lat = m.v * m.omega
  const rollGoal = Math.max(-0.6, Math.min(0.6, (-lat / 1000) * 0.5)) * (Math.PI / 180)
  m.roll += (rollGoal - m.roll) * (1 - Math.exp(-dt / 0.15))

  const kl = 1 - Math.exp(-dt / 0.06)
  for (let i = 0; i < 8; i++) {
    const goalLed = t ? clamp01(((t.sensors[i] ?? 0) - 100) / 800) : 0
    m.leds[i] += (goalLed - m.leds[i]) * kl
  }

  if (latest && m.target === 1) {
    m.lineX = ((latest.pos - POS_CENTER) / 1000) * CAR.sensorPitch
    m.tracking = !(t && (t.state === 'LOST' || t.state === 'HALT'))
  } else {
    m.tracking = true
  }
}
