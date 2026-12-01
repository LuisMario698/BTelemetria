import * as THREE from 'three'

/**
 * Texturas generadas con canvas: serigrafía de las placas, envoltura de la LiPo,
 * calcomanías y mapas de normales (moleteado de la llanta y tela de la lona).
 *
 * Convención de las texturas "vistas desde arriba": el eje x del canvas crece
 * hacia +X y el eje y del canvas crece hacia +Z, así que el borde superior del
 * canvas queda hacia el frente (−Z) y los textos se leen bien desde atrás.
 */

const SANS = '"IBM Plex Sans", system-ui, sans-serif'
const MONO = '"IBM Plex Mono", ui-monospace, monospace'
const SILK = '#e9e9e4'

export interface Rect {
  x0: number
  x1: number
  z0: number
  z1: number
}

/** Áreas (en cm) que cubre cada textura planar */
export const BOARD_RECT: Rect = { x0: -4.6, x1: 4.6, z0: -3.7, z1: 1.9 }
export const BAR_RECT: Rect = { x0: -3.2, x1: 3.2, z0: -16.2, z1: -14.4 }
export const LIPO_RECT: Rect = { x0: -5.3, x1: 5.5, z0: -1.35, z1: 2.05 }
export const STICKER_SIZE = { w: 2.3, d: 1.15 }

/** Atlas de calcomanías (etiqueta de la LiPo + "128") */
const ATLAS_W = 1024
const ATLAS_H = 576
const LABEL_H = 322
const STICKER_PX = 200 // px/cm
const STICKER_Y = 336

export interface UvRect {
  u0: number
  u1: number
  v0: number
  v1: number
}

/** Región del atlas en coordenadas UV (con flipY: la fila 0 del canvas es v = 1) */
function atlasUv(x: number, y: number, w: number, h: number): UvRect {
  return { u0: x / ATLAS_W, u1: (x + w) / ATLAS_W, v0: 1 - (y + h) / ATLAS_H, v1: 1 - y / ATLAS_H }
}

export const DECAL_UV = {
  label: atlasUv(0, 0, ATLAS_W, LABEL_H),
  sticker: atlasUv(0, STICKER_Y, STICKER_SIZE.w * STICKER_PX, STICKER_SIZE.d * STICKER_PX),
}

/** Largo total de un brazo (incluye las puntas redondeadas) y su ancho */
export const ARM_TEX = { len: 14.14, width: 0.8 }

function canvas(w: number, h: number) {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  const ctx = c.getContext('2d')
  if (!ctx) throw new Error('Canvas 2D no disponible')
  return { c, ctx }
}

function colorTexture(c: HTMLCanvasElement, anisotropy = 4) {
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = anisotropy
  return t
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath()
  ctx.roundRect(x, y, w, h, r)
}

/** Mapea cm de un rectángulo planar a px de su canvas */
function mapper(rect: Rect, w: number, h: number) {
  const sx = w / (rect.x1 - rect.x0)
  const sz = h / (rect.z1 - rect.z0)
  return {
    s: sx,
    x: (x: number) => (x - rect.x0) * sx,
    z: (z: number) => (z - rect.z0) * sz,
  }
}

// ---------------------------------------------------------------------------
// Placa morada (IM-HEM-101V6)

function drawBoard(ctx: CanvasRenderingContext2D, w: number, h: number) {
  const m = mapper(BOARD_RECT, w, h)
  ctx.fillStyle = '#4b2a6b'
  ctx.fillRect(0, 0, w, h)

  ctx.strokeStyle = SILK
  ctx.fillStyle = SILK
  ctx.lineWidth = 0.035 * m.s

  // Huella del Nano
  ctx.strokeRect(m.x(-2.3), m.z(-3.62), m.x(2.3) - m.x(-2.3), m.z(-1.9) - m.z(-3.62))
  // Huellas de los motores
  for (const sx of [-1, 1]) {
    const a = sx > 0 ? 3.2 : -4.95
    ctx.strokeRect(m.x(a), m.z(-0.72), 1.75 * m.s, 1.44 * m.s)
  }
  // Huella del TB6612
  ctx.strokeRect(m.x(-2.15), m.z(-0.55), 2.1 * m.s, 2.1 * m.s)

  // Rótulo del sistema detrás del Nano
  const y0 = m.z(-1.84)
  const y1 = m.z(-1.43)
  ctx.fillRect(m.x(-1.95), y0, 3.9 * m.s, y1 - y0)
  ctx.fillStyle = '#4b2a6b'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.font = `600 ${0.15 * m.s}px ${SANS}`
  ctx.fillText('LINE FOLLOWER LEARNING SYSTEM', m.x(0), m.z(-1.73))
  ctx.font = `500 ${0.13 * m.s}px ${MONO}`
  ctx.fillText('IM-HEM-101V6', m.x(0), m.z(-1.54))

  // Rótulos junto al botón D12 y al conector de alimentación
  ctx.fillStyle = SILK
  ctx.font = `600 ${0.17 * m.s}px ${SANS}`
  ctx.fillText('D12', m.x(3.7), m.z(-1.58))
  ctx.font = `500 ${0.13 * m.s}px ${SANS}`
  ctx.fillText('5V', m.x(-3.55), m.z(-2.15))
  ctx.fillText('GND', m.x(-2.3), m.z(-2.15))

  // Marcas de polaridad de los motores
  ctx.font = `500 ${0.16 * m.s}px ${SANS}`
  ctx.fillText('M1', m.x(-2.8), m.z(-0.95))
  ctx.fillText('M2', m.x(2.8), m.z(-0.95))
}

// ---------------------------------------------------------------------------
// Regleta roja de 8 sensores

function drawBar(ctx: CanvasRenderingContext2D, w: number, h: number) {
  const m = mapper(BAR_RECT, w, h)
  ctx.fillStyle = '#c42f2c'
  ctx.fillRect(0, 0, w, h)

  // Pistas de cobre bajo la máscara (más claras)
  ctx.strokeStyle = '#d8473f'
  ctx.lineWidth = 0.055 * m.s
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  for (let i = 0; i < 8; i++) {
    const sx = (i - 3.5) * 0.7
    const px = (i - 3.5) * 0.26
    ctx.beginPath()
    ctx.moveTo(m.x(sx), m.z(-15.95))
    ctx.lineTo(m.x(sx), m.z(-15.45))
    const dz = Math.abs(sx - px)
    ctx.lineTo(m.x(px), m.z(-15.45 + dz))
    ctx.lineTo(m.x(px), m.z(-14.6))
    ctx.stroke()
  }
  // Bus de alimentación y tierra a lo largo del borde delantero
  ctx.lineWidth = 0.08 * m.s
  ctx.beginPath()
  ctx.moveTo(m.x(-2.95), m.z(-16.08))
  ctx.lineTo(m.x(2.95), m.z(-16.08))
  ctx.moveTo(m.x(-2.95), m.z(-14.55))
  ctx.lineTo(m.x(-2.3), m.z(-14.55))
  ctx.lineTo(m.x(-2.3), m.z(-15.2))
  ctx.moveTo(m.x(2.95), m.z(-14.55))
  ctx.lineTo(m.x(2.3), m.z(-14.55))
  ctx.lineTo(m.x(2.3), m.z(-15.2))
  ctx.stroke()

  // Vías
  ctx.fillStyle = '#d9a8a2'
  for (const [x, z] of [
    [-2.95, -16.08],
    [2.95, -16.08],
    [-2.3, -15.2],
    [2.3, -15.2],
    [-2.7, -14.7],
    [2.7, -14.7],
  ]) {
    ctx.beginPath()
    ctx.arc(m.x(x), m.z(z), 0.06 * m.s, 0, Math.PI * 2)
    ctx.fill()
  }

  // Pads de las resistencias de los LEDs
  ctx.fillStyle = '#c8c9cc'
  for (let i = 0; i < 8; i++) {
    const sx = (i - 3.5) * 0.7 + 0.25
    ctx.fillRect(m.x(sx) - 0.04 * m.s, m.z(-15.93), 0.08 * m.s, 0.1 * m.s)
    ctx.fillRect(m.x(sx) - 0.04 * m.s, m.z(-15.77), 0.08 * m.s, 0.1 * m.s)
  }

  // Numeración de los sensores en serigrafía
  ctx.fillStyle = SILK
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.font = `500 ${0.12 * m.s}px ${MONO}`
  for (let i = 0; i < 8; i++) {
    const sx = (i - 3.5) * 0.7
    ctx.fillText(`D${8 - i}`, m.x(sx), m.z(-15.3))
  }
}

// ---------------------------------------------------------------------------
// Brazos negros

function drawArm(ctx: CanvasRenderingContext2D, w: number, h: number) {
  ctx.fillStyle = '#17181a'
  ctx.fillRect(0, 0, w, h)
  // u = 0 es la punta trasera (0.4 cm antes del primer agujero); los textos van
  // en los huecos entre los grupos de agujeros (ver addArm en carParts)
  const s = w / ARM_TEX.len
  ctx.fillStyle = SILK
  ctx.textBaseline = 'middle'
  ctx.textAlign = 'center'
  ctx.font = `600 ${0.24 * s}px ${SANS}`
  ctx.fillText('E-ROBOTS', 4.9 * s, h * 0.5)
  ctx.font = `500 ${0.11 * s}px ${MONO}`
  ctx.fillText('22T0820.P8.251096', 8.6 * s, h * 0.5)
}

// ---------------------------------------------------------------------------
// Envoltura de fibra de carbono plateada: tejido fino de bajo contraste
// (celdas de 0.12 cm; ver boxUV de la LiPo en carParts)

function drawCarbon(ctx: CanvasRenderingContext2D, w: number) {
  const cell = w / 2
  for (let j = 0; j < 2; j++) {
    for (let i = 0; i < 2; i++) {
      const light = (i + j) % 2 === 0
      const x = i * cell
      const y = j * cell
      const g = light
        ? ctx.createLinearGradient(x, y, x + cell, y)
        : ctx.createLinearGradient(x, y, x, y + cell)
      if (light) {
        g.addColorStop(0, '#888c92')
        g.addColorStop(0.5, '#93979d')
        g.addColorStop(1, '#888c92')
      } else {
        g.addColorStop(0, '#767a80')
        g.addColorStop(0.5, '#7f8389')
        g.addColorStop(1, '#767a80')
      }
      ctx.fillStyle = g
      ctx.fillRect(x, y, cell, cell)
    }
  }
  ctx.strokeStyle = 'rgba(30, 32, 36, 0.18)'
  ctx.lineWidth = 1
  ctx.strokeRect(0.5, 0.5, w - 1, w - 1)
  ctx.beginPath()
  ctx.moveTo(cell, 0)
  ctx.lineTo(cell, w)
  ctx.moveTo(0, cell)
  ctx.lineTo(w, cell)
  ctx.stroke()
}

// ---------------------------------------------------------------------------
// Atlas: etiqueta superior de la LiPo + calcomanía "128"

function drawDecals(ctx: CanvasRenderingContext2D) {
  ctx.clearRect(0, 0, ATLAS_W, ATLAS_H)

  // Etiqueta de la LiPo (fondo transparente: deja ver el carbono)
  const m = mapper(LIPO_RECT, ATLAS_W, LABEL_H)
  ctx.fillStyle = '#141516'
  roundRect(ctx, m.x(-0.7), m.z(-1.2), 5.65 * m.s, m.z(1.9) - m.z(-1.2), 0.1 * m.s)
  ctx.fill()

  // Tira verde de voltajes
  ctx.fillStyle = '#9bd36a'
  ctx.fillRect(m.x(1.75), m.z(1.22), 2.9 * m.s, m.z(1.77) - m.z(1.22))
  ctx.fillStyle = '#16250e'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.font = `600 ${0.19 * m.s}px ${SANS}`
  ctx.fillText('7.4V · 11.1V · 14.8V · 18.5V · 22.2V', m.x(3.2), m.z(1.5))

  // Etiquetas rojas con la tasa de descarga
  const rates = ['25C', '35C', '45C', '60C']
  for (let i = 0; i < 4; i++) {
    const cx = -0.35 + i * 0.47
    ctx.fillStyle = '#c9352a'
    ctx.fillRect(m.x(cx - 0.2), m.z(1.37), 0.4 * m.s, 0.3 * m.s)
    ctx.fillStyle = '#f2ece8'
    ctx.font = `600 ${0.13 * m.s}px ${SANS}`
    ctx.fillText(rates[i], m.x(cx), m.z(1.52))
  }

  // Capacidad y leyendas pequeñas
  ctx.fillStyle = '#f1f1ee'
  ctx.textAlign = 'left'
  ctx.font = `600 ${0.5 * m.s}px ${SANS}`
  ctx.fillText('2200mAh', m.x(2.55), m.z(-0.25))
  ctx.fillStyle = '#9ea3a9'
  ctx.font = `500 ${0.16 * m.s}px ${SANS}`
  ctx.fillText('LiPo 2S1P · 7.4 V · 16.3 Wh', m.x(2.6), m.z(0.35))
  ctx.fillStyle = '#e6e6e2'
  ctx.font = `600 ${0.24 * m.s}px ${SANS}`
  ctx.fillText('CE', m.x(4.3), m.z(-0.95))

  // Calcomanía "128"
  const sw = STICKER_SIZE.w * STICKER_PX
  const sh = STICKER_SIZE.d * STICKER_PX
  ctx.fillStyle = '#ece46c'
  roundRect(ctx, 0, STICKER_Y, sw, sh, 0.15 * STICKER_PX)
  ctx.fill()
  ctx.fillStyle = '#111111'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'alphabetic'
  ctx.font = `600 ${1.0 * STICKER_PX}px ${SANS}`
  ctx.fillText('128', sw / 2, STICKER_Y + sh / 2 + 0.36 * STICKER_PX)
}

// ---------------------------------------------------------------------------
// Mapas de normales

function encodeNormal(data: Uint8ClampedArray, i: number, nx: number, ny: number) {
  const l = Math.hypot(nx, ny, 1)
  data[i] = ((nx / l) * 0.5 + 0.5) * 255
  data[i + 1] = ((ny / l) * 0.5 + 0.5) * 255
  data[i + 2] = ((1 / l) * 0.5 + 0.5) * 255
  data[i + 3] = 255
}

/** Moleteado de la llanta: un periodo por textura, se repite 64 veces en la vuelta */
function makeKnurl() {
  const w = 16
  const h = 2
  const { c, ctx } = canvas(w, h)
  const img = ctx.createImageData(w, h)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const slope = Math.tanh(3 * Math.cos(((x + 0.5) / w) * Math.PI * 2))
      encodeNormal(img.data, (y * w + x) * 4, -slope * 0.9, 0)
    }
  }
  ctx.putImageData(img, 0, 0)
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.NoColorSpace
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.repeat.set(64, 1)
  t.anisotropy = 4
  return t
}

/**
 * Lona: trama de tela fina + arrugas suaves. Todas las funciones son periódicas
 * con frecuencias enteras, así que el mosaico (50 cm) no tiene costuras.
 */
export function makeClothTextures() {
  const N = 512
  const hgt = new Float32Array(N * N)
  const fam = [
    { a: 1, b: 2, amp: 1.0, ph: 0.3, mod: 1.7 },
    { a: 2, b: -1, amp: 0.8, ph: 2.1, mod: 0.4 },
    { a: 1, b: -3, amp: 0.6, ph: 4.0, mod: 2.9 },
    { a: 3, b: 1, amp: 0.5, ph: 1.2, mod: 5.1 },
  ]
  let seed = 12345
  const rnd = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0
    return seed / 4294967296
  }
  const TAU = Math.PI * 2
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const u = x / N
      const v = y / N
      let h = 0.1 * Math.sin((TAU * x) / 3) * Math.sin((TAU * y) / 3)
      h += 0.04 * (rnd() - 0.5)
      for (const f of fam) {
        const ridge = Math.pow(Math.max(0, Math.sin(TAU * (f.a * u + f.b * v) + f.ph)), 6)
        const along = 0.5 + 0.5 * Math.sin(TAU * (f.b * u - f.a * v) + f.mod)
        h += f.amp * ridge * along * along * 4
      }
      hgt[y * N + x] = h
    }
  }
  const nrm = canvas(N, N)
  const alb = canvas(N, N)
  const nImg = nrm.ctx.createImageData(N, N)
  const aImg = alb.ctx.createImageData(N, N)
  const at = (x: number, y: number) => hgt[((y + N) % N) * N + ((x + N) % N)]
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const dx = at(x + 1, y) - at(x - 1, y)
      const dy = at(x, y + 1) - at(x, y - 1)
      const i = (y * N + x) * 4
      // El canvas va con flipY: la fila crece hacia −v
      encodeNormal(nImg.data, i, -dx * 0.5, dy * 0.5)
      const u = x / N
      const v = y / N
      const shade = 0.985 + 0.015 * Math.sin(TAU * (2 * u + v) + 0.7) * Math.sin(TAU * (u - 3 * v) + 2.2)
      const g = Math.max(0, Math.min(255, shade * 255 - at(x, y) * 0.8))
      aImg.data[i] = g
      aImg.data[i + 1] = g
      aImg.data[i + 2] = g
      aImg.data[i + 3] = 255
    }
  }
  nrm.ctx.putImageData(nImg, 0, 0)
  alb.ctx.putImageData(aImg, 0, 0)
  const normal = new THREE.CanvasTexture(nrm.c)
  normal.colorSpace = THREE.NoColorSpace
  const albedo = new THREE.CanvasTexture(alb.c)
  albedo.colorSpace = THREE.SRGBColorSpace
  for (const t of [normal, albedo]) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping
    t.anisotropy = 8
    t.matrixAutoUpdate = false
  }
  return { normal, albedo }
}

// ---------------------------------------------------------------------------

export interface CarTextures {
  board: THREE.CanvasTexture
  bar: THREE.CanvasTexture
  arm: THREE.CanvasTexture
  carbon: THREE.CanvasTexture
  decals: THREE.CanvasTexture
  knurl: THREE.CanvasTexture
  /** 8×1: intensidad de cada LED de la regleta (canal rojo), se escribe por frame */
  led: THREE.DataTexture
  /** Vuelve a dibujar los textos (cuando cargan las fuentes) */
  redraw(): void
  dispose(): void
}

export function createCarTextures(): CarTextures {
  const board = canvas(1024, 624)
  const bar = canvas(1024, 288)
  const arm = canvas(1024, Math.round((1024 * ARM_TEX.width) / ARM_TEX.len))
  const carbon = canvas(64, 64)
  const decals = canvas(ATLAS_W, ATLAS_H)

  const draw = () => {
    drawBoard(board.ctx, board.c.width, board.c.height)
    drawBar(bar.ctx, bar.c.width, bar.c.height)
    drawArm(arm.ctx, arm.c.width, arm.c.height)
    drawDecals(decals.ctx)
  }
  draw()
  drawCarbon(carbon.ctx, 64)

  const tBoard = colorTexture(board.c, 8)
  const tBar = colorTexture(bar.c, 8)
  const tArm = colorTexture(arm.c, 8)
  const tDecals = colorTexture(decals.c, 8)
  const tCarbon = colorTexture(carbon.c, 8)
  tCarbon.wrapS = tCarbon.wrapT = THREE.RepeatWrapping

  const ledData = new Uint8Array(8 * 4)
  const led = new THREE.DataTexture(ledData, 8, 1, THREE.RGBAFormat)
  led.colorSpace = THREE.NoColorSpace
  led.magFilter = THREE.NearestFilter
  led.minFilter = THREE.NearestFilter
  led.needsUpdate = true

  const knurl = makeKnurl()
  const all = [tBoard, tBar, tArm, tDecals, tCarbon, led, knurl]

  return {
    board: tBoard,
    bar: tBar,
    arm: tArm,
    carbon: tCarbon,
    decals: tDecals,
    knurl,
    led,
    redraw() {
      draw()
      for (const t of [tBoard, tBar, tArm, tDecals]) t.needsUpdate = true
    },
    dispose() {
      for (const t of all) t.dispose()
    },
  }
}

/** Promesa que se cumple cuando las fuentes de los textos ya pueden dibujarse en canvas */
export function fontsReady(): Promise<void> {
  if (typeof document === 'undefined' || !document.fonts) return Promise.resolve()
  return Promise.all([
    document.fonts.load(`600 64px ${SANS}`),
    document.fonts.load(`500 64px ${SANS}`),
    document.fonts.load(`500 32px ${MONO}`),
  ]).then(
    () => undefined,
    () => undefined,
  )
}
