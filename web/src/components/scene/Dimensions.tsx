import { useFrame } from '@react-three/fiber'
import { useEffect, useMemo, useRef, type RefObject } from 'react'
import * as THREE from 'three'
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js'
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js'
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js'
import { CAR } from './carGeometry'
import { smoothstep, type SceneMode } from './sceneMode'
import { useLineResolution } from './useLineResolution'

/**
 * Cotas del plano técnico: líneas sobre el piso con remates a 45° y rótulos
 * DOM (fuera del Canvas) proyectados en cada frame. Los rótulos siempre están
 * montados; solo cambia su opacidad.
 */

const Y = 0.02
const LEADER_A = 50 * (Math.PI / 180)
const LEADER_P = new THREE.Vector3(CAR.width / 2 + 0.02, CAR.axleY + CAR.wheelR * Math.sin(LEADER_A), -CAR.wheelR * Math.cos(LEADER_A))

const DIM_LABELS = ['14.0 cm', '15.3 cm', '6.4 cm', 'Ø 3.4 cm'] as const

const ANCHORS = [
  new THREE.Vector3(0, Y, 4.5),
  new THREE.Vector3(9, Y, CAR.barZ / 2),
  new THREE.Vector3(0, Y, -18),
  new THREE.Vector3(11.3, 5.0, LEADER_P.z),
]

/** Volúmenes simplificados del carrito: un rótulo no debe caer encima de ellos en pantalla */
const OCCLUDERS = [
  new THREE.Box3(new THREE.Vector3(-5.3, 2.25, -1.35), new THREE.Vector3(5.5, 4.9, 2.05)),
  new THREE.Box3(new THREE.Vector3(-4.6, 1.04, -3.7), new THREE.Vector3(4.6, 2.6, 1.9)),
  new THREE.Box3(new THREE.Vector3(-5.65, 1.2, -0.6), new THREE.Vector3(5.65, 2.2, 0.6)),
  new THREE.Box3(new THREE.Vector3(6.2, 0, -1.7), new THREE.Vector3(7.0, 3.4, 1.7)),
  new THREE.Box3(new THREE.Vector3(-7.0, 0, -1.7), new THREE.Vector3(-6.2, 3.4, 1.7)),
  new THREE.Box3(new THREE.Vector3(-3.2, 0.2, -16.2), new THREE.Vector3(3.2, 0.92, -14.4)),
]
/** Brazos y cable plano como segmentos (una caja alineada a los ejes sería demasiado grande) */
const OCCLUDER_SEGMENTS: [THREE.Vector3, THREE.Vector3][] = [
  [new THREE.Vector3(3.18, 0.95, -2.5), new THREE.Vector3(1.65, 0.7, -15.75)],
  [new THREE.Vector3(-3.18, 0.95, -2.5), new THREE.Vector3(-1.65, 0.7, -15.75)],
  [new THREE.Vector3(0, 1.4, -3.4), new THREE.Vector3(0, 0.8, -14.5)],
]
/** Margen (px) alrededor de cada rótulo, más el grosor aparente de los brazos */
const LABEL_PAD = 3
const SEG_PAD = 3

interface Rect {
  x0: number
  y0: number
  x1: number
  y1: number
}

/** Posición en pantalla de cada rótulo en este frame (para evitar que se encimen) */
interface Placed {
  x: number
  y: number
  w: number
  on: boolean
}

const tmp = new THREE.Vector3()
const scr = { x: 0, y: 0 }

/** Proyecta un punto a px del canvas en `scr`; false si queda detrás de la cámara */
function toScreen(p: THREE.Vector3, camera: THREE.Camera, size: { width: number; height: number }) {
  tmp.copy(p).project(camera)
  scr.x = ((tmp.x + 1) / 2) * size.width
  scr.y = ((1 - tmp.y) / 2) * size.height
  return tmp.z < 1
}

/** Silueta en pantalla de una caja: envolvente convexa de sus 8 esquinas (x, y intercalados) */
type Hull = number[]

/** Envolvente convexa (cadena monótona) de puntos intercalados; la deja en `out` */
function convexHull(pts: number[], out: Hull) {
  const n = pts.length / 2
  const idx = Array.from({ length: n }, (_, i) => i).sort((a, b) => pts[a * 2] - pts[b * 2] || pts[a * 2 + 1] - pts[b * 2 + 1])
  const cross = (o: number, a: number, b: number) =>
    (pts[a * 2] - pts[o * 2]) * (pts[b * 2 + 1] - pts[o * 2 + 1]) - (pts[a * 2 + 1] - pts[o * 2 + 1]) * (pts[b * 2] - pts[o * 2])
  const h: number[] = []
  for (const pass of [idx, [...idx].reverse()]) {
    const start = h.length
    for (const i of pass) {
      while (h.length >= start + 2 && cross(h[h.length - 2], h[h.length - 1], i) <= 0) h.pop()
      h.push(i)
    }
    h.pop()
  }
  out.length = 0
  for (const i of h) out.push(pts[i * 2], pts[i * 2 + 1])
}

/** Siluetas de las cajas y segmentos de los brazos en pantalla (una vez por frame) */
function projectCar(camera: THREE.Camera, size: { width: number; height: number }, hulls: Hull[], segs: Rect[]) {
  const pts: number[] = []
  OCCLUDERS.forEach((b, i) => {
    pts.length = 0
    let behind = false
    for (let k = 0; k < 8; k++) {
      tmp.set(k & 1 ? b.max.x : b.min.x, k & 2 ? b.max.y : b.min.y, k & 4 ? b.max.z : b.min.z)
      if (!toScreen(tmp, camera, size)) behind = true
      pts.push(scr.x, scr.y)
    }
    if (behind) hulls[i].length = 0
    else convexHull(pts, hulls[i])
  })
  OCCLUDER_SEGMENTS.forEach(([a, b], i) => {
    const r = segs[i]
    const okA = toScreen(a, camera, size)
    r.x0 = scr.x
    r.y0 = scr.y
    const okB = toScreen(b, camera, size)
    r.x1 = scr.x
    r.y1 = scr.y
    if (!okA || !okB) r.x0 = Number.NaN
  })
}

/** Rectángulo contra polígono convexo (ejes separadores: los del rectángulo y las normales del polígono) */
function rectHitsHull(r: Rect, h: Hull) {
  const n = h.length / 2
  if (n < 3) return false
  let x0 = Infinity
  let x1 = -Infinity
  let y0 = Infinity
  let y1 = -Infinity
  for (let i = 0; i < n; i++) {
    x0 = Math.min(x0, h[i * 2])
    x1 = Math.max(x1, h[i * 2])
    y0 = Math.min(y0, h[i * 2 + 1])
    y1 = Math.max(y1, h[i * 2 + 1])
  }
  if (x1 <= r.x0 || x0 >= r.x1 || y1 <= r.y0 || y0 >= r.y1) return false
  const corners = [r.x0, r.y0, r.x1, r.y0, r.x1, r.y1, r.x0, r.y1]
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n
    const nx = h[j * 2 + 1] - h[i * 2 + 1]
    const ny = h[i * 2] - h[j * 2]
    let pMin = Infinity
    let pMax = -Infinity
    for (let k = 0; k < n; k++) {
      const d = h[k * 2] * nx + h[k * 2 + 1] * ny
      pMin = Math.min(pMin, d)
      pMax = Math.max(pMax, d)
    }
    let rMin = Infinity
    let rMax = -Infinity
    for (let k = 0; k < 4; k++) {
      const d = corners[k * 2] * nx + corners[k * 2 + 1] * ny
      rMin = Math.min(rMin, d)
      rMax = Math.max(rMax, d)
    }
    if (rMax <= pMin || rMin >= pMax) return false
  }
  return true
}

/** ¿El segmento s cruza el rectángulo r? (recorte de Liang–Barsky) */
function segmentHits(s: Rect, r: Rect) {
  if (Number.isNaN(s.x0)) return false
  const dx = s.x1 - s.x0
  const dy = s.y1 - s.y0
  const tests: [number, number][] = [
    [-dx, s.x0 - r.x0],
    [dx, r.x1 - s.x0],
    [-dy, s.y0 - r.y0],
    [dy, r.y1 - s.y0],
  ]
  let t0 = 0
  let t1 = 1
  for (const [pp, qq] of tests) {
    if (pp === 0) {
      if (qq < 0) return false
      continue
    }
    const t = qq / pp
    if (pp < 0) t0 = Math.max(t0, t)
    else t1 = Math.min(t1, t)
    if (t0 > t1) return false
  }
  return true
}

/** ¿El rótulo (rectángulo en px) cae encima del carrito? */
function overCar(label: Rect, hulls: Hull[], segs: Rect[]) {
  for (const h of hulls) if (rectHitsHull(label, h)) return true
  const wide = { x0: label.x0 - SEG_PAD, y0: label.y0 - SEG_PAD, x1: label.x1 + SEG_PAD, y1: label.y1 + SEG_PAD }
  for (const s of segs) if (segmentHits(s, wide)) return true
  return false
}

function dimSegments(): number[] {
  const s: number[] = []
  const seg = (ax: number, ay: number, az: number, bx: number, by: number, bz: number) => s.push(ax, ay, az, bx, by, bz)
  const tick = (x: number, z: number) => seg(x - 0.25, Y, z + 0.25, x + 0.25, Y, z - 0.25)
  const half = CAR.width / 2

  // Ancho total, detrás del carrito
  seg(-half, Y, 4.5, half, Y, 4.5)
  seg(-half, Y, 2.1, -half, Y, 5.1)
  seg(half, Y, 2.1, half, Y, 5.1)
  tick(-half, 4.5)
  tick(half, 4.5)

  // Eje → centro de la regleta, por el lado derecho
  seg(9, Y, 0, 9, Y, CAR.barZ)
  seg(half + 0.4, Y, 0, 9.6, Y, 0)
  seg(CAR.barW / 2 + 0.4, Y, CAR.barZ, 9.6, Y, CAR.barZ)
  tick(9, 0)
  tick(9, CAR.barZ)

  // Ancho de la regleta, al frente
  const bw = CAR.barW / 2
  seg(-bw, Y, -18, bw, Y, -18)
  seg(-bw, Y, CAR.frontZ - 0.3, -bw, Y, -18.6)
  seg(bw, Y, CAR.frontZ - 0.3, bw, Y, -18.6)
  tick(-bw, -18)
  tick(bw, -18)

  // Diámetro de la rueda: línea guía desde la cara exterior derecha
  seg(LEADER_P.x, LEADER_P.y, LEADER_P.z, 9.2, 5.0, LEADER_P.z)
  seg(9.2, 5.0, LEADER_P.z, 10.3, 5.0, LEADER_P.z)
  return s
}

/** Opacidad de las cotas y proyección de sus rótulos a la pantalla */
function stepDimensions(
  material: LineMaterial,
  lines: LineSegments2,
  els: (HTMLDivElement | null)[] | null,
  mode: SceneMode,
  camera: THREE.Camera,
  size: { width: number; height: number },
  v: THREE.Vector3,
  hidden: Float32Array,
  placed: Placed[],
  hulls: Hull[],
  segs: Rect[],
  dt: number,
) {
  // Se van antes de que el plano de barrido llegue al carrito
  const op = 1 - smoothstep(0, 0.12, mode.p)
  const k = 1 - Math.exp(-dt / 0.12)
  material.opacity = op
  lines.visible = mode.frame < 3 || op > 0.001
  if (!els) return
  if (op > 0.001) projectCar(camera, size, hulls, segs)
  for (let i = 0; i < ANCHORS.length; i++) {
    const el = els[i]
    if (!el) continue
    if (op <= 0.001) {
      el.style.opacity = '0'
      continue
    }
    const p = v.copy(ANCHORS[i]).project(camera)
    const x = ((p.x + 1) / 2) * size.width
    const y = ((1 - p.y) / 2) * size.height
    // El rótulo es DOM y va encima de todo: se desvanece si su caja cae sobre
    // el carrito en pantalla o si se encima con uno anterior (el orden de
    // ANCHORS es la prioridad)
    const w = placed[i].w || el.offsetWidth || 60
    const rect = { x0: x - w / 2 - LABEL_PAD, y0: y - 8 - LABEL_PAD, x1: x + w / 2 + LABEL_PAD, y1: y + 8 + LABEL_PAD }
    let blocked = p.z > 1 || overCar(rect, hulls, segs)
    for (let j = 0; j < i && !blocked; j++) {
      const q = placed[j]
      if (q.on && Math.abs(q.x - x) < (q.w + w) / 2 + 6 && Math.abs(q.y - y) < 20) blocked = true
    }
    hidden[i] += ((blocked ? 1 : 0) - hidden[i]) * k
    placed[i].x = x
    placed[i].y = y
    placed[i].w = w
    placed[i].on = hidden[i] < 0.5
    const o = p.z > 1 ? 0 : op * (1 - hidden[i])
    el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -50%)`
    el.style.opacity = o.toFixed(3)
  }
}

export function Dimensions({ mode, labels }: { mode: SceneMode; labels: RefObject<(HTMLDivElement | null)[]> }) {
  const parts = useMemo(() => {
    const geometry = new LineSegmentsGeometry()
    geometry.setPositions(dimSegments())
    const material = new LineMaterial({
      color: '#6d7581',
      linewidth: 1,
      worldUnits: false,
      transparent: true,
      depthWrite: false,
      toneMapped: false,
      fog: true,
    })
    const lines = new LineSegments2(geometry, material)
    lines.renderOrder = 4
    return { geometry, material, lines }
  }, [])
  useEffect(
    () => () => {
      parts.geometry.dispose()
      parts.material.dispose()
    },
    [parts],
  )
  const mats = useMemo(() => [parts.material], [parts])
  useLineResolution(mats)

  const v = useRef(new THREE.Vector3())
  const hidden = useRef(new Float32Array(ANCHORS.length))
  const placed = useRef<Placed[]>(ANCHORS.map(() => ({ x: 0, y: 0, w: 0, on: false })))
  const hulls = useRef<Hull[]>(OCCLUDERS.map(() => []))
  const segs = useRef<Rect[]>(OCCLUDER_SEGMENTS.map(() => ({ x0: 0, y0: 0, x1: 0, y1: 0 })))
  useFrame((state, dt) => {
    stepDimensions(
      parts.material,
      parts.lines,
      labels.current,
      mode,
      state.camera,
      state.size,
      v.current,
      hidden.current,
      placed.current,
      hulls.current,
      segs.current,
      Math.min(dt, 0.1),
    )
  })

  return <primitive object={parts.lines} />
}

/** Rótulos de las cotas: Plex Mono 11 px, fg-2, con fondo del color de la escena para cortar la línea */
export function DimensionLabels({ refs }: { refs: RefObject<(HTMLDivElement | null)[]> }) {
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden>
      {DIM_LABELS.map((text, i) => (
        <div
          key={text}
          ref={(el) => {
            if (refs.current) refs.current[i] = el
          }}
          className="absolute top-0 left-0 px-1 font-mono text-[11px] leading-4 whitespace-nowrap text-fg-2 tabular-nums"
          style={{ background: 'var(--scene-bg)', opacity: 0, willChange: 'transform, opacity' }}
        >
          {text}
        </div>
      ))}
    </div>
  )
}
