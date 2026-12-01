import { useFrame } from '@react-three/fiber'
import { useRef } from 'react'
import * as THREE from 'three'
import { CAR_BOUNDS } from './carGeometry'
import { easeInOutCubic, lerp, smoothstep, type SceneMode } from './sceneMode'

const DEG = Math.PI / 180
const TAU = Math.PI * 2
/** Una vuelta por minuto en espera */
const ORBIT_RATE = TAU / 60
const MOVE_SECONDS = 1.4

const STANDBY = {
  theta: 150 * DEG,
  phi: 28 * DEG,
  target: new THREE.Vector3(CAR_BOUNDS.cx, CAR_BOUNDS.cy, CAR_BOUNDS.cz),
  // Radio mayor que el del carrito para que entren las cotas
  radius: 13.5,
  fit: 1.0,
}
const LIVE = {
  // 35° a un lado del eje trasero, desde atrás (el lado más cercano a la cámara al conectar)
  theta: 35 * DEG,
  phi: 24 * DEG,
  target: new THREE.Vector3(0, 1.2, -7.5),
  radius: CAR_BOUNDS.radius,
  fit: 0.9,
}

/** Distancia para que una esfera de radio r quepa con el fov más estrecho */
function fitDistance(radius: number, fovDeg: number, aspect: number) {
  const v = fovDeg * DEG
  const h = 2 * Math.atan(Math.tan(v / 2) * aspect)
  return radius / Math.sin(Math.min(v, h) / 2)
}

const wrap = (a: number) => ((a % TAU) + TAU) % TAU

/** Diferencia angular más corta de a hacia b, en (−π, π] */
const shortest = (a: number, b: number) => {
  const d = wrap(b - a)
  return d > Math.PI ? d - TAU : d
}

/**
 * Cámara propia (sin OrbitControls): giro lento en espera y vista 3/4 fija en
 * vivo, con interpolación esférica de 1.4 s entre ambas. La vista en vivo se
 * toma del lado (±35°) más cercano y por el camino corto: el giro nunca pasa
 * de 145°. En espera, el encuadre se centra en el área que no tapa la franja
 * de conexión (setViewOffset).
 */
export function CameraRig({ mode }: { mode: SceneMode }) {
  const st = useRef({
    init: false,
    epoch: -1,
    theta: 0,
    phi: 0,
    dist: 0,
    target: new THREE.Vector3(),
    from: { theta: 0, phi: 0, dist: 0, target: new THREE.Vector3() },
    dTheta: 0,
    liveTheta: LIVE.theta,
    t: 100,
    offY: 0,
    viewKey: '',
  })

  useFrame((state, rawDt) => {
    const dt = Math.min(rawDt, 0.1)
    const cam = state.camera as THREE.PerspectiveCamera
    const aspect = state.size.width / Math.max(1, state.size.height)
    const dLive = fitDistance(LIVE.radius, cam.fov, aspect) * LIVE.fit
    const dStandby = fitDistance(STANDBY.radius, cam.fov, aspect) * STANDBY.fit
    const s = st.current
    const live = mode.target === 1

    if (!s.init) {
      s.init = true
      s.epoch = mode.epoch
      s.liveTheta = LIVE.theta
      s.theta = live ? LIVE.theta : STANDBY.theta
      s.t = 100
    }
    if (s.epoch !== mode.epoch) {
      s.epoch = mode.epoch
      s.from.theta = s.theta
      s.from.phi = s.phi
      s.from.dist = s.dist
      s.from.target.copy(s.target)
      s.t = 0
      if (live) {
        // De los dos lados posibles, el que pide menos giro, siempre por el camino corto
        const a = shortest(s.theta, LIVE.theta)
        const b = shortest(s.theta, -LIVE.theta)
        s.dTheta = Math.abs(a) <= Math.abs(b) ? a : b
        s.liveTheta = wrap(s.theta + s.dTheta)
      }
    }
    s.t += dt
    const k = mode.reduced ? 1 : easeInOutCubic(Math.min(1, s.t / MOVE_SECONDS))
    const goal = live ? LIVE : STANDBY
    const goalDist = live ? dLive : dStandby

    if (s.t >= 100) {
      // Montaje: directo a la pose del modo
      s.phi = goal.phi
      s.dist = goalDist
      s.target.copy(goal.target)
      if (live) s.theta = s.liveTheta
    } else {
      s.phi = lerp(s.from.phi, goal.phi, k)
      s.dist = lerp(s.from.dist, goalDist, k)
      s.target.lerpVectors(s.from.target, goal.target, k)
      if (live) s.theta = mode.reduced ? s.liveTheta : s.from.theta + s.dTheta * k
    }
    if (!live && !mode.reduced) {
      // De regreso a espera, la velocidad de giro sube de 0 a 1 vuelta/min en 2 s
      const ramp = s.t >= 100 ? 1 : smoothstep(0, 2, s.t)
      s.theta = wrap(s.theta + ORBIT_RATE * ramp * dt)
    } else if (!live && mode.reduced) {
      s.theta = STANDBY.theta
    }
    if (s.t >= 100) s.t = 100

    const cp = Math.cos(s.phi)
    cam.position.set(
      s.target.x + s.dist * cp * Math.sin(s.theta),
      s.target.y + s.dist * Math.sin(s.phi),
      s.target.z + s.dist * cp * Math.cos(s.theta),
    )
    cam.lookAt(s.target)
    cam.updateMatrixWorld()

    // En espera la franja opaca del pie tapa parte del canvas: se sube el
    // encuadre la mitad de su alto (con la misma suavidad que la cámara)
    const goalOff = live ? 0 : mode.insetBottom / 2
    s.offY = mode.reduced || s.t >= 100 ? goalOff : s.offY + (goalOff - s.offY) * (1 - Math.exp(-dt / 0.3))
    const w = state.size.width
    const h = state.size.height
    const key = `${w}x${h}:${s.offY.toFixed(1)}`
    if (key !== s.viewKey) {
      s.viewKey = key
      if (Math.abs(s.offY) < 0.05) cam.clearViewOffset()
      else cam.setViewOffset(w, h, 0, s.offY, w, h)
    }
  }, -1)

  return null
}
