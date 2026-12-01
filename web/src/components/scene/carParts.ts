import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { mergeGeometries, toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { CAR, sensorX } from './carGeometry'
import { ARM_TEX, BAR_RECT, BOARD_RECT, DECAL_UV, STICKER_SIZE, type Rect, type UvRect } from './carTextures'

/**
 * Construye el carrito #128 con geometrías procedurales (sin React).
 *
 * Cada pieza se agrega UNA vez y de ella salen:
 * - la malla sólida, fusionada por material (pocas llamadas de dibujo);
 * - sus aristas para el plano técnico (principales en fg-2, detalle en fg-3);
 * - la geometría de oclusión (líneas ocultas) y la de tapas de sección.
 * Las ruedas se guardan aparte, en coordenadas locales, porque giran.
 */

export type MatKey =
  | 'purple'
  | 'blackPcb'
  | 'redPcb'
  | 'bluePcb'
  | 'tbRed'
  | 'tin'
  | 'dorado'
  | 'nickel'
  | 'brass'
  | 'steel'
  | 'plastic'
  | 'beige'
  | 'tire'
  | 'rim'
  | 'xt60'
  | 'jst'
  | 'lipo'
  | 'decal'
  | 'tape'
  | 'silRed'
  | 'ribbon'

type EdgeClass = 'major' | 'detail' | 'none'
type Side = 'L' | 'R'

interface PartOpts {
  edges?: EdgeClass
  /** Umbral de ángulo de EdgesGeometry, en grados */
  angle?: number
  /** Geometría simplificada para sacar las aristas (mismas coordenadas) */
  proxy?: THREE.BufferGeometry
  /** Entra a la malla de tapas (solo piezas cerradas) */
  cap?: boolean
  occlude?: boolean
}

export interface CarBuild {
  body: [MatKey, THREE.BufferGeometry][]
  wheels: Record<Side, [MatKey, THREE.BufferGeometry][]>
  /** Centros de las ruedas */
  wheelPos: Record<Side, [number, number, number]>
  leds: THREE.BufferGeometry
  /** Segmentos [x1,y1,z1,x2,y2,z2,...] y su color por vértice (lineal) */
  edgePositions: Float32Array
  edgeColors: Float32Array
  occluder: THREE.BufferGeometry
  caps: THREE.BufferGeometry
  dispose(): void
}

const WHEEL_X = CAR.track / 2
const DEG = Math.PI / 180

// ---------------------------------------------------------------------------
// Utilidades de geometría

/** Deja una geometría no indexada con position, normal y uv (y color si se pide) */
function std(g: THREE.BufferGeometry, keepColor = false): THREE.BufferGeometry {
  const src = g.index ? g.toNonIndexed() : g
  if (!src.getAttribute('normal')) src.computeVertexNormals()
  const out = new THREE.BufferGeometry()
  const pos = src.getAttribute('position')
  out.setAttribute('position', pos)
  out.setAttribute('normal', src.getAttribute('normal'))
  out.setAttribute('uv', src.getAttribute('uv') ?? new THREE.Float32BufferAttribute(new Float32Array(pos.count * 2), 2))
  if (keepColor && src.getAttribute('color')) out.setAttribute('color', src.getAttribute('color'))
  if (src !== g) src.dispose()
  return out
}

function onlyPosition(g: THREE.BufferGeometry) {
  const src = g.index ? g.toNonIndexed() : g
  const out = new THREE.BufferGeometry()
  out.setAttribute('position', src.getAttribute('position'))
  return out
}

function merge(list: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const m = mergeGeometries(list, false)
  if (!m) throw new Error('No se pudieron fusionar las geometrías del carrito')
  return m
}

const box = (w: number, h: number, d: number, x: number, y: number, z: number) =>
  new THREE.BoxGeometry(w, h, d).translate(x, y, z)

/** Cilindro con el eje en Y */
const cylY = (r: number, h: number, x: number, y: number, z: number, seg = 24) =>
  new THREE.CylinderGeometry(r, r, h, seg).translate(x, y, z)

/** Cilindro con el eje en X */
const cylX = (r: number, len: number, x: number, y: number, z: number, seg = 24) =>
  new THREE.CylinderGeometry(r, r, len, seg).rotateZ(Math.PI / 2).translate(x, y, z)

/** UV planar desde arriba para las texturas de las placas (ver carTextures) */
function planarUV(g: THREE.BufferGeometry, r: Rect) {
  const pos = g.getAttribute('position')
  const uv = new Float32Array(pos.count * 2)
  for (let i = 0; i < pos.count; i++) {
    uv[i * 2] = (pos.getX(i) - r.x0) / (r.x1 - r.x0)
    uv[i * 2 + 1] = 1 - (pos.getZ(i) - r.z0) / (r.z1 - r.z0)
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2))
  return g
}

/** UV de caja (proyección por la normal dominante) con mosaico de `tile` cm */
function boxUV(g: THREE.BufferGeometry, tile: number) {
  const pos = g.getAttribute('position')
  const nor = g.getAttribute('normal')
  const uv = new Float32Array(pos.count * 2)
  for (let i = 0; i < pos.count; i++) {
    const ax = Math.abs(nor.getX(i))
    const ay = Math.abs(nor.getY(i))
    const az = Math.abs(nor.getZ(i))
    let u: number
    let v: number
    if (ay >= ax && ay >= az) {
      u = pos.getX(i)
      v = pos.getZ(i)
    } else if (ax >= az) {
      u = pos.getZ(i)
      v = pos.getY(i)
    } else {
      u = pos.getX(i)
      v = pos.getY(i)
    }
    uv[i * 2] = u / tile
    uv[i * 2 + 1] = v / tile
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2))
  return g
}

/** Reasigna las UV (0..1) de un plano a una región del atlas */
function remapUV(g: THREE.BufferGeometry, r: UvRect) {
  const uv = g.getAttribute('uv')
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, r.u0 + uv.getX(i) * (r.u1 - r.u0), r.v0 + uv.getY(i) * (r.v1 - r.v0))
  }
  return g
}

/** Polígono con esquinas redondeadas (radio por vértice) */
function roundedPoly(pts: [number, number][], radii: number | number[]): THREE.Shape {
  const s = new THREE.Shape()
  const n = pts.length
  for (let i = 0; i < n; i++) {
    const [px, py] = pts[i]
    const r = Array.isArray(radii) ? radii[i] : radii
    const [ax, ay] = pts[(i - 1 + n) % n]
    const [bx, by] = pts[(i + 1) % n]
    if (r <= 0) {
      if (i === 0) s.moveTo(px, py)
      else s.lineTo(px, py)
      continue
    }
    const la = Math.hypot(ax - px, ay - py)
    const lb = Math.hypot(bx - px, by - py)
    const p1x = px + ((ax - px) * r) / la
    const p1y = py + ((ay - py) * r) / la
    const p2x = px + ((bx - px) * r) / lb
    const p2y = py + ((by - py) * r) / lb
    if (i === 0) s.moveTo(p1x, p1y)
    else s.lineTo(p1x, p1y)
    s.quadraticCurveTo(px, py, p2x, p2y)
  }
  s.closePath()
  return s
}

function circlePath(x: number, y: number, r: number) {
  const p = new THREE.Path()
  p.absarc(x, y, r, 0, Math.PI * 2, true)
  return p
}

function extrude(shape: THREE.Shape, depth: number, curveSegments = 6) {
  return new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments })
}

/** Normales suaves en contornos curvos y vivas en los cantos */
function creased(g: THREE.BufferGeometry, angleDeg = 30) {
  const out = toCreasedNormals(g, angleDeg * DEG)
  g.dispose()
  return out
}

/**
 * Lathe por tramos: cada tramo tiene normales suaves y entre tramos queda un
 * canto vivo. Perfil en (radio, h) con h hacia afuera de la rueda; se recorre
 * de modo que el interior del sólido quede a la izquierda.
 */
function lathe(groups: [number, number][][], segments: number) {
  const parts = groups.map((g) => std(new THREE.LatheGeometry(g.map(([r, h]) => new THREE.Vector2(r, h)), segments)))
  const m = merge(parts)
  parts.forEach((p) => p.dispose())
  return m
}

/** Contorno de una forma extruida como segmentos: lazos arriba/abajo y huecos arriba */
function shapeEdges(
  shape: THREE.Shape,
  depth: number,
  m: THREE.Matrix4,
  divisions: number,
  outer: number[],
  holes: number[],
) {
  const { shape: contour, holes: hs } = shape.extractPoints(divisions)
  const v = new THREE.Vector3()
  const w = new THREE.Vector3()
  const loop = (pts: THREE.Vector2[], z: number, out: number[]) => {
    let n = pts.length
    if (n > 1 && pts[0].distanceTo(pts[n - 1]) < 1e-6) n--
    for (let i = 0; i < n; i++) {
      const a = pts[i]
      const b = pts[(i + 1) % n]
      v.set(a.x, a.y, z).applyMatrix4(m)
      w.set(b.x, b.y, z).applyMatrix4(m)
      out.push(v.x, v.y, v.z, w.x, w.y, w.z)
    }
  }
  loop(contour, 0, outer)
  loop(contour, depth, outer)
  for (const h of hs) loop(h, depth, holes)
}

/** Anillo de estaño (pad) alrededor de un agujero, como extrusión delgada */
function padRing(x: number, y: number, rIn: number, rOut: number) {
  const s = new THREE.Shape()
  s.absarc(x, y, rOut, 0, Math.PI * 2, false)
  s.holes.push(circlePath(x, y, rIn))
  return extrude(s, 0.012, 4)
}

// ---------------------------------------------------------------------------

class Builder {
  body = new Map<MatKey, THREE.BufferGeometry[]>()
  wheels: Record<Side, Map<MatKey, THREE.BufferGeometry[]>> = { L: new Map(), R: new Map() }
  major: number[] = []
  detail: number[] = []
  occ: THREE.BufferGeometry[] = []
  caps: THREE.BufferGeometry[] = []

  add(mat: MatKey, g: THREE.BufferGeometry, opts: PartOpts = {}, wheel?: Side) {
    const geom = std(g, mat === 'ribbon')
    if (geom !== g) g.dispose()
    const target = wheel ? this.wheels[wheel] : this.body
    const list = target.get(mat) ?? []
    list.push(geom)
    target.set(mat, list)

    const toCar = wheel ? new THREE.Matrix4().makeTranslation(wheel === 'L' ? -WHEEL_X : WHEEL_X, CAR.axleY, 0) : null
    const inCar = (x: THREE.BufferGeometry) => (toCar ? x.clone().applyMatrix4(toCar) : x)
    const world = inCar(geom)
    if (opts.occlude !== false) this.occ.push(onlyPosition(world))
    if (opts.cap !== false) this.caps.push(onlyPosition(world))

    const cls = opts.edges ?? 'detail'
    if (cls !== 'none') {
      const src = opts.proxy ? inCar(opts.proxy) : world
      const eg = new THREE.EdgesGeometry(src, opts.angle ?? 35)
      this.lines(cls, eg.getAttribute('position').array as Float32Array)
      eg.dispose()
      if (opts.proxy && src !== opts.proxy) src.dispose()
      opts.proxy?.dispose()
    }
    if (world !== geom) world.dispose()
  }

  lines(cls: 'major' | 'detail', arr: ArrayLike<number>) {
    const out = this[cls]
    for (let i = 0; i < arr.length; i++) out.push(arr[i])
  }

  /** Polilínea como segmentos */
  polyline(cls: 'major' | 'detail', pts: THREE.Vector3[]) {
    const out = this[cls]
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i]
      const b = pts[i + 1]
      out.push(a.x, a.y, a.z, b.x, b.y, b.z)
    }
  }
}

// ---------------------------------------------------------------------------
// Piezas

function addBoard(b: Builder) {
  // Coordenadas de la forma: (X, −Z). Sección trasera ancha y delantera angosta.
  const shape = roundedPoly(
    [
      [-4.6, -1.9],
      [4.6, -1.9],
      [4.6, 1.4],
      [3.6, 1.4],
      [3.6, 3.7],
      [-3.6, 3.7],
      [-3.6, 1.4],
      [-4.6, 1.4],
    ],
    [0.3, 0.3, 0.15, 0.15, 0.3, 0.3, 0.15, 0.15],
  )
  const holes: [number, number, number][] = []
  for (const sx of [-1, 1]) {
    for (const x of [2.95, 3.4]) for (const z of [-2.5, -2.95, -3.4]) holes.push([sx * x, -z, 0.15])
    holes.push([sx * 4.25, -1.55, 0.16], [sx * 4.25, 1.05, 0.16])
  }
  for (const [x, y, r] of holes) shape.holes.push(circlePath(x, y, r))

  const depth = CAR.boardTop - CAR.boardBottom
  const m = new THREE.Matrix4().makeTranslation(0, CAR.boardBottom, 0).multiply(new THREE.Matrix4().makeRotationX(-Math.PI / 2))
  const g = creased(extrude(shape, depth, 6).applyMatrix4(m))
  planarUV(g, BOARD_RECT)
  b.add('purple', g, { edges: 'none' })
  const outer: number[] = []
  const hole: number[] = []
  shapeEdges(shape, depth, m, 6, outer, hole)
  b.lines('major', outer)
  b.lines('detail', hole)

  // Pads de estaño alrededor de los agujeros
  const pads = holes.map(([x, y, r]) => padRing(x, y, r, r + 0.09).applyMatrix4(m).translate(0, depth, 0))
  b.add('tin', merge(pads.map((p) => std(p))), { edges: 'none', cap: false })
  pads.forEach((p) => p.dispose())
}

/** Brazo negro: de abajo de la placa hasta encima de la regleta, convergente */
function addArm(b: Builder, sx: number) {
  const rear = new THREE.Vector3(sx * 3.18, CAR.boardBottom - 0.16, -2.5)
  const front = new THREE.Vector3(sx * 1.65, CAR.barTop, -15.75)
  const dir = front.clone().sub(rear)
  const L = dir.length()
  dir.normalize()
  const up = new THREE.Vector3(0, 1, 0)
  const n = up.clone().sub(dir.clone().multiplyScalar(up.dot(dir))).normalize()
  const xAxis = dir.clone().cross(n)
  const m = new THREE.Matrix4().makeBasis(xAxis, dir, n).setPosition(rear)

  const half = ARM_TEX.width / 2
  const shape = new THREE.Shape()
  shape.moveTo(half, 0)
  shape.lineTo(half, L)
  shape.absarc(0, L, half, 0, Math.PI, false)
  shape.lineTo(-half, 0)
  shape.absarc(0, 0, half, Math.PI, Math.PI * 2, false)
  const holeYs = [0, 0.45, L, L - 0.5, L - 1.0]
  for (const g0 of [1.6, 5.3, 9.0]) for (let k = 0; k < 4; k++) holeYs.push(g0 + k * 0.7)
  for (const y of holeYs) shape.holes.push(circlePath(0, y, y >= L - 1.01 || y < 0.5 ? 0.15 : 0.125))

  const g = extrude(shape, 0.16, 8)
  // UV a lo largo del brazo (u) y a lo ancho (v), antes de colocarlo
  const pos = g.getAttribute('position')
  const uv = new Float32Array(pos.count * 2)
  for (let i = 0; i < pos.count; i++) {
    uv[i * 2] = (pos.getY(i) + half) / (L + 2 * half)
    uv[i * 2 + 1] = (pos.getX(i) + half) / (2 * half)
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2))
  b.add('blackPcb', creased(g.applyMatrix4(m)), { edges: 'none' })
  const outer: number[] = []
  const hole: number[] = []
  shapeEdges(shape, 0.16, m, 8, outer, hole)
  b.lines('major', outer)
  b.lines('detail', hole)

  const pads = holeYs.map((y) => {
    const r = y >= L - 1.01 || y < 0.5 ? 0.15 : 0.125
    return std(padRing(0, y, r, r + 0.07).translate(0, 0, 0.16).applyMatrix4(m))
  })
  b.add('tin', merge(pads), { edges: 'none', cap: false })
  pads.forEach((p) => p.dispose())

  // Tornillo de la punta y patín de nylon debajo de la regleta
  const screw = rear.clone().add(dir.clone().multiplyScalar(L - 0.5))
  const top = screw.clone().add(n.clone().multiplyScalar(0.16 + 0.07))
  b.add('plastic', cylY(0.275, 0.14, top.x, top.y, top.z, 20), { edges: 'detail' })
  b.add('plastic', cylY(0.275, CAR.barBottom, screw.x, CAR.barBottom / 2, screw.z, 20), { edges: 'detail' })
}

function addBar(b: Builder) {
  const g = planarUV(box(CAR.barW, CAR.barTop - CAR.barBottom, CAR.barD, 0, (CAR.barTop + CAR.barBottom) / 2, CAR.barZ), BAR_RECT)
  b.add('redPcb', g, { edges: 'major' })
  for (let i = 0; i < 8; i++) {
    b.add('plastic', box(0.36, 0.25, 0.29, sensorX(i), CAR.barBottom - 0.125, CAR.sensorZ), { edges: 'detail' })
  }
  // Header 1×11 donde entra el cable plano
  b.add('plastic', box(2.9, 0.18, 0.22, 0, CAR.barTop + 0.09, -14.51), { edges: 'detail' })

  // Calcomanía "128" (girada 1°, pegada a mano) sobre la mitad trasera
  const sticker = remapUV(new THREE.PlaneGeometry(STICKER_SIZE.w, STICKER_SIZE.d), DECAL_UV.sticker)
  const sm = new THREE.Matrix4()
    .makeTranslation(0, CAR.barTop + 0.002, -15.2)
    .multiply(new THREE.Matrix4().makeRotationY(1 * DEG))
    .multiply(new THREE.Matrix4().makeRotationX(-Math.PI / 2))
  b.add('decal', sticker.applyMatrix4(sm), { edges: 'none', cap: false, occlude: false })
  const outline = roundedPoly(
    [
      [-STICKER_SIZE.w / 2, -STICKER_SIZE.d / 2],
      [STICKER_SIZE.w / 2, -STICKER_SIZE.d / 2],
      [STICKER_SIZE.w / 2, STICKER_SIZE.d / 2],
      [-STICKER_SIZE.w / 2, STICKER_SIZE.d / 2],
    ],
    0.15,
  )
  b.polyline(
    'detail',
    outline.getPoints(4).map((p) => new THREE.Vector3(p.x, p.y, 0.004).applyMatrix4(sm)),
  )
}

function addNano(b: Builder) {
  const z = -2.75
  b.add('bluePcb', box(4.32, 0.16, 1.8, 0, 2.13, z), { edges: 'detail' })
  for (const dz of [-0.76, 0.76]) b.add('plastic', box(4.0, 0.85, 0.25, 0, 1.625, z + dz), { edges: 'detail' })
  b.add('nickel', box(0.9, 0.4, 0.77, 1.81, 2.41, z), { edges: 'detail' })
  b.add('plastic', new THREE.BoxGeometry(0.7, 0.1, 0.7).rotateY(45 * DEG).translate(-0.1, 2.26, z), { edges: 'detail' })
  b.add('beige', box(0.35, 0.15, 0.6, -1.0, 2.285, z), { edges: 'detail' })
  b.add('plastic', box(0.5, 0.25, 0.75, -1.85, 2.335, z), { edges: 'detail' })

  const leds: THREE.BufferGeometry[] = []
  for (let k = 0; k < 4; k++) leds.push(std(box(0.1, 0.05, 0.08, -1.45, 2.235, z + (k - 1.5) * 0.22)))
  b.add('beige', merge(leds), { edges: 'none', cap: false })

  const pins: THREE.BufferGeometry[] = []
  for (let i = 0; i < 15; i++) {
    for (const dz of [-0.76, 0.76]) pins.push(std(box(0.12, 0.03, 0.12, -1.778 + i * 0.254, 2.225, z + dz)))
  }
  for (const dx of [-0.127, 0.127]) for (let k = 0; k < 3; k++) pins.push(std(box(0.06, 0.6, 0.06, -1.85 + dx, 2.51, z + (k - 1) * 0.254)))
  b.add('dorado', merge(pins), { edges: 'none', cap: false })
  leds.forEach((g) => g.dispose())
  pins.forEach((g) => g.dispose())
}

function addUnderLipo(b: Builder) {
  // TB6612FNG (rojo) sobre sus headers
  b.add('tbRed', box(2.0, 0.16, 2.05, -1.1, 1.73, 0.5), { edges: 'detail' })
  for (const dz of [-0.9, 0.9]) b.add('plastic', box(2.0, 0.45, 0.25, -1.1, 1.425, 0.5 + dz), { edges: 'detail' })
  b.add('plastic', box(0.78, 0.12, 0.56, -1.1, 1.87, 0.5), { edges: 'detail' })

  // HC-05 (ZS-040) plano bajo la batería
  b.add('bluePcb', box(3.6, 0.15, 1.4, 1.75, 1.55, 1.35), { edges: 'detail' })
  b.add('plastic', box(1.2, 0.1, 0.9, 2.0, 1.675, 1.35), { edges: 'detail' })
  b.add('plastic', box(0.25, 0.25, 1.3, 3.4, 1.75, 1.35), { edges: 'detail' })
  const dorado: THREE.BufferGeometry[] = []
  for (let k = 0; k < 6; k++) dorado.push(std(box(0.3, 0.05, 0.05, 3.65, 1.75, 1.35 + (k - 2.5) * 0.2)))
  for (let k = 0; k < 4; k++) dorado.push(std(box(0.05, 0.012, 1.1, 0.15 + k * 0.2, 1.631, 1.35)))
  b.add('dorado', merge(dorado), { edges: 'none', cap: false })
  dorado.forEach((g) => g.dispose())

  // Conector JST blanco de alimentación y botón D12
  b.add('jst', box(0.75, 0.6, 0.5, -2.95, 1.5, -1.75), { edges: 'detail' })
  b.add('plastic', box(0.6, 0.35, 0.6, 3.7, 1.375, -1.1), { edges: 'detail' })
  b.add('plastic', cylY(0.175, 0.15, 3.7, 1.625, -1.1, 20), { edges: 'detail' })
}

/** Perfil de lata N20: círculo Ø1.2 recortado por planos a ±0.5 */
function canShape(scale = 1) {
  const r = 0.6 * scale
  const f = 0.5 * scale
  const a = Math.asin(f / r)
  const s = new THREE.Shape()
  const cx = Math.sqrt(r * r - f * f)
  s.moveTo(-cx, -f)
  s.lineTo(cx, -f)
  s.absarc(0, 0, r, -a, a, false)
  s.lineTo(-cx, f)
  s.absarc(0, 0, r, Math.PI - a, Math.PI + a, false)
  return s
}

function addMotor(b: Builder, sx: number) {
  const y = CAR.axleY
  // La extrusión va en +X; rotateY(90°) lleva z local → X y x local → −Z
  const toX = (g: THREE.BufferGeometry, x0: number) => g.rotateY(Math.PI / 2).translate(x0, y, 0)

  b.add('nickel', creased(toX(extrude(canShape(), 1.5, 16), sx > 0 ? 3.35 : -4.85), 25), { edges: 'major', angle: 25 })
  b.add('plastic', creased(toX(extrude(canShape(0.94), 0.2, 12), sx > 0 ? 3.15 : -3.35), 25), { edges: 'detail', angle: 25 })
  for (const dz of [-0.3, 0.3]) b.add('brass', box(0.1, 0.3, 0.15, sx * 3.1, y, dz), { edges: 'none', cap: false })

  // Reductora de latón: dos placas, cuatro postes y engranes de acero
  for (const x of [4.89, 5.61]) b.add('brass', box(0.08, 1.0, 1.2, sx * x, y, 0), { edges: 'detail' })
  const posts: THREE.BufferGeometry[] = []
  for (const dy of [-0.38, 0.38]) for (const dz of [-0.48, 0.48]) posts.push(std(cylX(0.06, 0.64, sx * 5.25, y + dy, dz, 12)))
  b.add('brass', merge(posts), { edges: 'none' })
  posts.forEach((g) => g.dispose())
  b.add('steel', cylX(0.4, 0.06, sx * 5.1, y + 0.12, 0.12, 28), { edges: 'detail' })
  b.add('steel', cylX(0.25, 0.06, sx * 5.32, y - 0.12, -0.2, 20), { edges: 'detail' })
  b.add('steel', cylX(0.3, 0.06, sx * 5.48, y, 0, 24), { edges: 'detail' })
}

function addWheel(b: Builder, side: Side) {
  const sx = side === 'R' ? 1 : -1
  // Eje del lathe (Y) → ±X
  const axis = (g: THREE.BufferGeometry) => g.rotateZ(sx > 0 ? -Math.PI / 2 : Math.PI / 2)

  // Llanta con hombros redondeados (r 0.1)
  const R = CAR.wheelR
  const hw = CAR.wheelW / 2
  const fil = (cr: number, ch: number, a0: number, a1: number) => {
    const pts: [number, number][] = []
    for (let k = 1; k <= 4; k++) {
      const a = (a0 + ((a1 - a0) * k) / 4) * DEG
      pts.push([cr + 0.1 * Math.cos(a), ch + 0.1 * Math.sin(a)])
    }
    return pts
  }
  const tread: [number, number][] = [
    [1.25, -hw],
    [R - 0.1, -hw],
    ...fil(R - 0.1, -hw + 0.1, -90, 0),
    [R, 0],
    [R, hw - 0.1],
    ...fil(R - 0.1, hw - 0.1, 0, 90),
    [1.25, hw],
  ]
  const tire = axis(
    lathe(
      [
        tread,
        [
          [1.25, hw],
          [1.25, -hw],
        ],
      ],
      96,
    ),
  )
  const tireProxy = axis(
    lathe(
      [
        [
          [1.25, -hw],
          [R, -hw],
        ],
        [
          [R, -hw],
          [R, hw],
        ],
        [
          [R, hw],
          [1.25, hw],
        ],
      ],
      96,
    ),
  )
  b.add('tire', tire, { edges: 'major', proxy: tireProxy }, side)

  // Rin blanco rebajado 0.06, anillo exterior Ø1.0 y agujero central
  const rim = axis(
    lathe(
      [
        [
          [1.25, -0.35],
          [1.25, 0.34],
        ],
        [
          [1.25, 0.34],
          [0.5, 0.34],
        ],
        [
          [0.5, 0.34],
          [0.5, 0.38],
        ],
        [
          [0.5, 0.38],
          [0.16, 0.38],
        ],
        [
          [0.16, 0.38],
          [0.16, -0.35],
        ],
        [
          [0.16, -0.35],
          [1.25, -0.35],
        ],
      ],
      64,
    ),
  )
  b.add('rim', rim, { edges: 'detail' }, side)
  // Buje interior y flecha
  b.add('rim', axis(new THREE.CylinderGeometry(0.45, 0.45, 0.4, 32)).translate(sx * -0.6, 0, 0), { edges: 'detail' }, side)
  b.add('steel', axis(new THREE.CylinderGeometry(0.15, 0.15, 0.16, 16)).translate(sx * -0.875, 0, 0), { edges: 'none' }, side)

  // Punta de la flecha en D: la asimetría deja ver el giro a baja velocidad
  const d = new THREE.Shape()
  const a = Math.asin(0.5)
  d.moveTo(-0.15 * Math.cos(a), 0.075)
  d.absarc(0, 0, 0.15, Math.PI - a, 2 * Math.PI + a, false)
  d.closePath()
  const dg = extrude(d, 0.5, 8)
    .rotateY(sx > 0 ? Math.PI / 2 : -Math.PI / 2)
    .translate(sx * -0.17, 0, 0)
  b.add('steel', dg, { edges: 'detail' }, side)
}

function addLipo(b: Builder) {
  const cx = 0.1
  const cy = 3.15
  const cz = 0.35
  const body = new RoundedBoxGeometry(10.8, 1.8, 3.4, 3, 0.15).translate(cx, cy, cz)
  const g = std(body)
  body.dispose()
  boxUV(g, 0.24)
  b.add('lipo', g, { edges: 'major', proxy: box(10.8, 1.8, 3.4, cx, cy, cz) })

  // Etiqueta superior (calcomanía aparte, mate)
  const label = remapUV(new THREE.PlaneGeometry(10.8, 3.4), DECAL_UV.label)
    .rotateX(-Math.PI / 2)
    .translate(cx, cy + 0.9 + 0.002, cz)
  b.add('decal', label, { edges: 'none', cap: false, occlude: false })

  // Cinta azul: casco 0.03 mayor, con lomo sobre los cables. Forma en (−Z, Y).
  const tape = roundedPoly(
    [
      [-2.11, 2.19],
      [1.41, 2.19],
      [1.41, 4.11],
      [1.0, 4.11],
      [0.45, 4.37],
      [-1.05, 4.37],
      [-1.6, 4.11],
      [-2.11, 4.11],
    ],
    [0.2, 0.2, 0.2, 0.25, 0.25, 0.25, 0.25, 0.2],
  )
  tape.holes.push(
    roundedPoly(
      [
        [-2.08, 2.22],
        [1.38, 2.22],
        [1.38, 4.08],
        [-2.08, 4.08],
      ],
      0.18,
    ),
  )
  const tg = creased(extrude(tape, 1.8, 6).rotateY(Math.PI / 2).translate(-2.4, 0, 0))
  b.add('tape', tg, { edges: 'detail' })

  // XT60 hembra acostado, con dos esquinas achaflanadas (polaridad)
  const xt = new THREE.Shape()
  xt.moveTo(-0.79, -0.41)
  xt.lineTo(0.54, -0.41)
  xt.lineTo(0.79, -0.16)
  xt.lineTo(0.79, 0.16)
  xt.lineTo(0.54, 0.41)
  xt.lineTo(-0.79, 0.41)
  xt.closePath()
  b.add('xt60', extrude(xt, 1.6, 2).rotateY(Math.PI / 2).translate(0.85, 4.46, 0.38), { edges: 'detail' })
  // Cara de conexión: dos bocas oscuras con el tubo dorado del contacto
  for (const dz of [-0.36, 0.36]) {
    b.add('plastic', cylX(0.17, 0.02, 2.455, 4.46, 0.38 + dz, 24), { edges: 'detail' })
    b.add('dorado', cylX(0.08, 0.03, 2.46, 4.46, 0.38 + dz, 16), { edges: 'none', cap: false })
  }

  // Cables de silicón: salen del XT60 y dan vuelta por el extremo −X
  const red = new THREE.CatmullRomCurve3(
    [
      [0.95, 4.2, 0.76],
      [-1.5, 4.2, 0.76],
      [-4.6, 4.2, 0.76],
      [-5.25, 4.12, 0.78],
      [-5.6, 3.7, 0.82],
      [-5.7, 3.1, 0.86],
      [-5.58, 2.8, 0.9],
      [-5.42, 3.15, 0.9],
      [-5.25, 3.5, 0.9],
    ].map(([x, y, z]) => new THREE.Vector3(x, y, z)),
    false,
    'centripetal',
  )
  const black = new THREE.CatmullRomCurve3(
    [
      [0.95, 4.2, 0.0],
      [-4.6, 4.2, 0.0],
      [-5.2, 4.1, 0.05],
      [-5.5, 3.75, 0.2],
      [-5.55, 3.4, 0.45],
      [-5.25, 3.3, 0.6],
    ].map(([x, y, z]) => new THREE.Vector3(x, y, z)),
    false,
    'centripetal',
  )
  b.add('silRed', new THREE.TubeGeometry(red, 72, 0.14, 8, false), { edges: 'none', cap: false })
  b.add('plastic', new THREE.TubeGeometry(black, 64, 0.14, 8, false), { edges: 'none', cap: false })
  b.polyline('detail', red.getSpacedPoints(40))
  b.polyline('detail', black.getSpacedPoints(36))
}

/** Cable plano de 11 hilos: recto y plano entre los brazos, con el gris suelto */
function addRibbon(b: Builder) {
  // De −X a +X; el último (gris) va suelto
  const colors = ['#2f62d0', '#8d6cc8', '#9b9ca1', '#ecece8', '#ee8a26', '#d93a2f', '#7d5440', '#2f9673', '#2f62d0', '#8d6cc8']
  const pitch = 0.18
  const r = 0.085
  const offset = -0.1
  // En el Nano llegan en grupos de 3 (desde +X) con huecos de 0.25
  const nanoX: number[] = new Array(10)
  let x = 1.0
  for (let k = 0; k < 10; k++) {
    const i = 9 - k
    nanoX[i] = x
    x -= pitch
    if (k % 3 === 2) x -= 0.25
  }
  const tubes: THREE.BufferGeometry[] = []
  const curves: THREE.CatmullRomCurve3[] = []
  const color = new THREE.Color()
  const addWire = (pts: [number, number, number][], hex: string) => {
    const curve = new THREE.CatmullRomCurve3(
      pts.map(([px, py, pz]) => new THREE.Vector3(px, py, pz)),
      false,
      'centripetal',
    )
    curves.push(curve)
    const t = new THREE.TubeGeometry(curve, 64, r, 6, false)
    color.set(hex)
    const n = t.getAttribute('position').count
    const c = new Float32Array(n * 3)
    for (let i = 0; i < n; i++) {
      c[i * 3] = color.r
      c[i * 3 + 1] = color.g
      c[i * 3 + 2] = color.b
    }
    t.setAttribute('color', new THREE.BufferAttribute(c, 3))
    tubes.push(std(t, true))
    t.dispose()
  }
  for (let i = 0; i < 10; i++) {
    const bx = offset + (i - 4.5) * pitch
    const j = Math.sin(i * 2.3) * 0.008
    addWire(
      [
        [nanoX[i], 1.32, -3.55],
        [nanoX[i], 1.3 + j, -3.88],
        [bx + (nanoX[i] - bx) * 0.25, 1.06 + j, -4.9],
        [bx, 0.88 + j, -7.0],
        [bx, 0.8 + j, -9.5],
        [bx, 0.84 + j, -13.5],
        [bx, 0.81, -14.15],
        [bx, 0.7, -14.42],
      ],
      colors[i],
    )
  }
  const edgeX = offset + 4.5 * pitch + pitch
  addWire(
    [
      [1.6, 1.3, -3.3],
      [1.55, 1.3, -3.88],
      [1.48, 1.05, -4.9],
      [1.38, 0.88, -7.0],
      [1.28, 0.82, -9.5],
      [1.08, 0.86, -13.3],
      [edgeX, 0.81, -14.15],
      [edgeX, 0.7, -14.42],
    ],
    '#9b9ca1',
  )
  b.add('ribbon', merge(tubes), { edges: 'none', cap: false })
  tubes.forEach((t) => t.dispose())

  // Plano técnico: solo los dos bordes del haz y el gris suelto
  const side = (curve: THREE.CatmullRomCurve3, dx: number) =>
    curve.getSpacedPoints(40).map((p) => new THREE.Vector3(p.x + dx, p.y, p.z))
  b.polyline('detail', side(curves[0], -r))
  b.polyline('detail', side(curves[9], r))
  b.polyline('detail', curves[10].getSpacedPoints(40))
}

/** LEDs indicadores de la regleta: cada uno muestrea su texel del mapa emisivo 8×1 */
function makeLeds() {
  const list: THREE.BufferGeometry[] = []
  for (let i = 0; i < 8; i++) {
    const g = std(box(0.2, 0.06, 0.12, sensorX(i), CAR.barTop + 0.03, -16.0))
    const uv = g.getAttribute('uv')
    for (let k = 0; k < uv.count; k++) uv.setXY(k, (i + 0.5) / 8, 0.5)
    list.push(g)
  }
  const m = merge(list)
  list.forEach((g) => g.dispose())
  return m
}

// ---------------------------------------------------------------------------

export function buildCar(): CarBuild {
  const b = new Builder()
  addBoard(b)
  addArm(b, -1)
  addArm(b, 1)
  addBar(b)
  addNano(b)
  addUnderLipo(b)
  addMotor(b, -1)
  addMotor(b, 1)
  addWheel(b, 'L')
  addWheel(b, 'R')
  addLipo(b)
  addRibbon(b)

  const fuse = (m: Map<MatKey, THREE.BufferGeometry[]>): [MatKey, THREE.BufferGeometry][] =>
    [...m.entries()].map(([k, list]) => {
      const g = list.length === 1 ? list[0] : merge(list)
      if (list.length > 1) list.forEach((x) => x.dispose())
      g.computeBoundingSphere()
      return [k, g]
    })

  const body = fuse(b.body)
  const wheels = { L: fuse(b.wheels.L), R: fuse(b.wheels.R) }
  const leds = makeLeds()

  const ledOcc = onlyPosition(leds)
  const occluder = merge([...b.occ, ledOcc])
  const caps = merge(b.caps)
  b.occ.forEach((g) => g.dispose())
  b.caps.forEach((g) => g.dispose())
  ledOcc.dispose()

  const nMajor = b.major.length
  const edgePositions = new Float32Array(nMajor + b.detail.length)
  edgePositions.set(b.major, 0)
  edgePositions.set(b.detail, nMajor)
  const edgeColors = new Float32Array(edgePositions.length)
  const cMajor = new THREE.Color('#a3aab5')
  const cDetail = new THREE.Color('#6d7581')
  for (let i = 0; i < edgeColors.length; i += 3) {
    const c = i < nMajor ? cMajor : cDetail
    edgeColors[i] = c.r
    edgeColors[i + 1] = c.g
    edgeColors[i + 2] = c.b
  }

  return {
    body,
    wheels,
    wheelPos: { L: [-WHEEL_X, CAR.axleY, 0], R: [WHEEL_X, CAR.axleY, 0] },
    leds,
    edgePositions,
    edgeColors,
    occluder,
    caps,
    dispose() {
      for (const [, g] of body) g.dispose()
      for (const [, g] of wheels.L) g.dispose()
      for (const [, g] of wheels.R) g.dispose()
      leds.dispose()
      occluder.dispose()
      caps.dispose()
    },
  }
}
