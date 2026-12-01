import { useFrame, useThree } from '@react-three/fiber'
import { useEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { HorizontalBlurShader } from 'three/examples/jsm/shaders/HorizontalBlurShader.js'
import { VerticalBlurShader } from 'three/examples/jsm/shaders/VerticalBlurShader.js'
import { CAR, KEY_LIGHT } from './carGeometry'
import type { CarBuild } from './carParts'
import { makeClothTextures } from './carTextures'
import { lerp, type SceneMode } from './sceneMode'

const LONA = 400 // cm de lado (la niebla funde el borde)
const TILE = 50 // cm que cubre un mosaico de la tela
const LINE_HALF = 0.95 // línea de 19 mm
const LINE_Y = 0.02
const SPACING = 0.6 // cm entre puntos del rastro
const TAIL_Z = 90
const MAX_PTS = 600
const AHEAD = [
  ...Array.from({ length: 20 }, (_, k) => ((k + 1) / 20) * 25),
  ...Array.from({ length: 10 }, (_, k) => 25 + ((k + 1) / 10) * 65),
]

// ---------------------------------------------------------------------------
// Grilla del plano técnico: líneas cada 1 cm (surface-2) y cada 5 cm (border)

function makeGrid() {
  const half = 60
  const cz = -7
  const pos: number[] = []
  const col: number[] = []
  const minor = new THREE.Color('#1b1f26')
  const major = new THREE.Color('#262b33')
  for (let i = -half; i <= half; i++) {
    const c = i % 5 === 0 ? major : minor
    pos.push(i, 0, cz - half, i, 0, cz + half)
    pos.push(-half, 0, cz + i, half, 0, cz + i)
    for (let k = 0; k < 4; k++) col.push(c.r, c.g, c.b)
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3))
  return g
}

// ---------------------------------------------------------------------------
// Sombra suave horneada una sola vez (contacto + luz principal proyectada):
// el carrito nunca se mueve en su marco, así que no cuesta nada por frame

const SH = { w: 26, h: 34, cz: -7.6, far: 6, res: 512 }
const SHADOW_OPACITY = 0.6

function useBakedShadow(build: CarBuild, cut: THREE.Plane) {
  const baked = useRef(false)
  const r = useMemo(() => {
    const opts = { depthBuffer: false }
    const rtA = new THREE.WebGLRenderTarget(SH.res, SH.res, opts)
    const rtB = new THREE.WebGLRenderTarget(SH.res, SH.res, opts)
    rtA.texture.generateMipmaps = rtB.texture.generateMipmaps = false
    // Cámara en el piso mirando hacia arriba; derecha de pantalla = −X, arriba = −Z
    const cam = new THREE.OrthographicCamera(-SH.w / 2, SH.w / 2, SH.h / 2, -SH.h / 2, 0, SH.far)
    cam.position.set(0, -0.01, SH.cz)
    cam.up.set(0, 0, -1)
    cam.lookAt(0, 1, SH.cz)
    cam.updateMatrixWorld()
    // Dos pasadas con mezcla por máximo: contacto (vertical, más oscuro cerca del
    // piso) y la luz principal proyectada sobre el piso desde su dirección.
    const shadowMat = (offset: [number, number], strength: number, falloff: number, power: number) =>
      new THREE.ShaderMaterial({
        side: THREE.DoubleSide,
        depthTest: false,
        depthWrite: false,
        transparent: true,
        blending: THREE.CustomBlending,
        blendEquation: THREE.MaxEquation,
        blendEquationAlpha: THREE.MaxEquation,
        uniforms: {
          uOffset: { value: new THREE.Vector2(...offset) },
          uStrength: { value: strength },
          uFalloff: { value: falloff },
          uPower: { value: power },
        },
        vertexShader: /* glsl */ `
          uniform vec2 uOffset;
          varying float vH;
          void main() {
            vec4 wp = modelMatrix * vec4(position, 1.0);
            vH = wp.y;
            wp.xz += uOffset * wp.y;
            wp.y = clamp(wp.y, 0.01, ${(SH.far - 0.01).toFixed(2)});
            gl_Position = projectionMatrix * viewMatrix * wp;
          }`,
        fragmentShader: /* glsl */ `
          uniform float uStrength;
          uniform float uFalloff;
          uniform float uPower;
          varying float vH;
          void main() {
            float a = pow(1.0 - clamp(vH / uFalloff, 0.0, 1.0), uPower) * uStrength;
            gl_FragColor = vec4(0.0, 0.0, 0.0, a);
          }`,
      })
    const contactMat = shadowMat([0, 0], 1, SH.far, 2)
    const keyMat = shadowMat([KEY_LIGHT[0] / -KEY_LIGHT[1], KEY_LIGHT[2] / -KEY_LIGHT[1]], 0.55, 9, 1)
    const scene = new THREE.Scene()
    const caster = new THREE.Mesh(build.occluder, contactMat)
    scene.add(caster)
    const blurH = new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.clone(HorizontalBlurShader.uniforms),
      vertexShader: HorizontalBlurShader.vertexShader,
      fragmentShader: HorizontalBlurShader.fragmentShader,
      depthTest: false,
    })
    const blurV = new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.clone(VerticalBlurShader.uniforms),
      vertexShader: VerticalBlurShader.vertexShader,
      fragmentShader: VerticalBlurShader.fragmentShader,
      depthTest: false,
    })
    const quadGeo = new THREE.PlaneGeometry(2, 2)
    const quad = new THREE.Mesh(quadGeo, blurH)
    const quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, -1, 1)
    const plane = new THREE.PlaneGeometry(SH.w, SH.h).rotateX(-Math.PI / 2)
    const uv = plane.getAttribute('uv')
    for (let i = 0; i < uv.count; i++) uv.setX(i, 1 - uv.getX(i))
    // Recortada por el plano del piso: aparece junto con la lona, bajo el sólido
    const material = new THREE.MeshBasicMaterial({
      color: '#000000',
      map: rtA.texture,
      transparent: true,
      depthWrite: false,
      opacity: SHADOW_OPACITY,
      toneMapped: false,
      clippingPlanes: [cut],
    })
    return { rtA, rtB, cam, contactMat, keyMat, caster, scene, blurH, blurV, quadGeo, quad, quadCam, plane, material }
  }, [build, cut])

  useEffect(
    () => () => {
      for (const x of [r.rtA, r.rtB, r.contactMat, r.keyMat, r.blurH, r.blurV, r.quadGeo, r.plane, r.material]) x.dispose()
      baked.current = false
    },
    [r],
  )

  return { ...r, baked }
}

type ShadowRes = ReturnType<typeof useBakedShadow>

/** Hornea la sombra: altura sobre el piso → opacidad, y tres pasadas de desenfoque */
function bakeShadow(gl: THREE.WebGLRenderer, r: ShadowRes) {
  const prevTarget = gl.getRenderTarget()
  const prevColor = gl.getClearColor(new THREE.Color())
  const prevAlpha = gl.getClearAlpha()
  gl.setClearColor(0x000000, 0)
  gl.setRenderTarget(r.rtA)
  gl.clear()
  const autoClear = gl.autoClear
  gl.autoClear = false
  r.caster.material = r.contactMat
  gl.render(r.scene, r.cam)
  r.caster.material = r.keyMat
  gl.render(r.scene, r.cam)
  gl.autoClear = autoClear
  const blur = (amount: number) => {
    r.quad.material = r.blurH
    r.blurH.uniforms.tDiffuse.value = r.rtA.texture
    r.blurH.uniforms.h.value = amount / SH.res
    gl.setRenderTarget(r.rtB)
    gl.render(r.quad, r.quadCam)
    r.quad.material = r.blurV
    r.blurV.uniforms.tDiffuse.value = r.rtB.texture
    r.blurV.uniforms.v.value = amount / SH.res
    gl.setRenderTarget(r.rtA)
    gl.render(r.quad, r.quadCam)
  }
  blur(10)
  blur(5)
  blur(2)
  gl.setRenderTarget(prevTarget)
  gl.setClearColor(prevColor, prevAlpha)
  r.baked.current = true
}


// ---------------------------------------------------------------------------

interface LinePt {
  x: number
  z: number
  /** 1 = tramo con ancho, 0 = corte (línea perdida) */
  w: number
}

interface GroundState {
  pts: LinePt[]
  off: number
  slope: number
  kappa: number
  wasTracking: boolean
  epoch: number
  seeded: boolean
  /** Pose integrada del mundo (cm, rad) para mover la tela */
  pa: number
  pb: number
  psi: number
}

interface GroundCtx {
  scene: THREE.Scene
  mode: SceneMode
  grid: { material: THREE.LineBasicMaterial; lines: THREE.LineSegments }
  lona: { material: THREE.MeshStandardMaterial; mesh: THREE.Mesh; tex: { normal: THREE.Texture; albedo: THREE.Texture } }
  line: {
    material: THREE.MeshStandardMaterial
    mesh: THREE.Mesh
    geometry: THREE.BufferGeometry
    positions: Float32Array
    xs: Float32Array
    zs: Float32Array
    ws: Float32Array
  }
  shadowMesh: THREE.Mesh | null
  st: GroundState
}

/** Visibilidad grilla/lona (el plano de barrido decide qué se ve), odometría de la tela y rastro de la línea */
function stepGround(ctx: GroundCtx, dt: number) {
  const { scene, mode, grid, lona, line, shadowMesh, st } = ctx
  const warm = mode.frame < 3
  const e = mode.e
  const s = st

  // Niebla: en espera más cerca (el plano se desvanece antes); en vivo más lejos
  // para que la franja oscura del horizonte sea corta. Color del fondo.
  if (scene.fog instanceof THREE.Fog) {
    scene.fog.color.copy(mode.fogColor)
    scene.fog.near = lerp(45, 80, e)
    scene.fog.far = lerp(120, 200, e)
  }

  // Sin fundidos: la lona (z ≤ sf) y la grilla (z ≥ sf) se reparten el piso
  grid.lines.visible = warm || mode.p < 1
  lona.mesh.visible = warm || mode.p > 0
  line.mesh.visible = lona.mesh.visible
  if (shadowMesh) shadowMesh.visible = lona.mesh.visible

  // Al entrar en vivo se siembra una línea recta bajo el carrito
  if (s.epoch !== mode.epoch || !s.seeded) {
    if (mode.target === 1 || !s.seeded) {
      s.pts.length = 0
      const x0 = mode.target === 1 ? mode.lineX : 0
      for (let z = TAIL_Z - 2; z > CAR.barZ + SPACING; z -= 2) s.pts.push({ x: x0, z, w: 1 })
      s.off = x0
      s.slope = 0
      s.kappa = 0
      s.wasTracking = true
      s.seeded = true
    }
    s.epoch = mode.epoch
  }
  if (!lona.mesh.visible) return

  // 1) Pose del mundo para la tela (odometría)
  const v = mode.v
  const w = mode.omega
  s.psi = (s.psi + w * dt) % (Math.PI * 2)
  s.pa = (s.pa - Math.sin(s.psi) * v * dt) % TILE
  s.pb = (s.pb + Math.cos(s.psi) * v * dt) % TILE
  const c = Math.cos(s.psi)
  const sn = Math.sin(s.psi)
  const k = LONA / TILE
  const tx = (s.pa - (LONA / 2) * (c - sn)) / TILE
  const ty = (s.pb - (LONA / 2) * (sn + c)) / TILE
  for (const t of [lona.tex.normal, lona.tex.albedo]) t.matrix.set(k * c, -k * sn, tx, k * sn, k * c, ty, 0, 0, 1)

  // 2) El rastro se mueve con el mundo: p ← R_y(−ω·dt)·(p + (0, 0, v·dt))
  const pts = s.pts
  const b = -w * dt
  const cb = Math.cos(b)
  const sb = Math.sin(b)
  const dz = v * dt
  for (const p of pts) {
    const z = p.z + dz
    const x = p.x
    p.x = x * cb + z * sb
    p.z = -x * sb + z * cb
  }
  while (pts.length && pts[0].z > TAIL_Z) pts.shift()

  // 3) Punto medido bajo la regleta
  s.off += (mode.lineX - s.off) * (1 - Math.exp(-dt / 0.04))
  const tracking = mode.tracking
  const last = pts[pts.length - 1]
  if (!tracking && s.wasTracking && last) pts.push({ x: last.x, z: last.z, w: 0 })
  if (tracking && !s.wasTracking) pts.push({ x: s.off, z: CAR.barZ, w: 0 })
  s.wasTracking = tracking
  if (tracking) {
    // En reversa los puntos pasan adelante de la regleta: se descartan
    while (pts.length && pts[pts.length - 1].z < CAR.barZ) pts.pop()
    const h = pts[pts.length - 1]
    if (!h || h.w === 0 || h.z - CAR.barZ >= SPACING) pts.push({ x: s.off, z: CAR.barZ, w: 1 })
  }
  while (pts.length > MAX_PTS) pts.shift()

  // 4) Pendiente y curvatura para extrapolar adelante de la regleta
  if (tracking) {
    let ref: LinePt | null = null
    for (let i = pts.length - 1; i >= 0; i--) {
      if (pts[i].w === 0) break
      if (pts[i].z >= CAR.barZ + 5) {
        ref = pts[i]
        break
      }
    }
    const raw = ref ? (s.off - ref.x) / (CAR.barZ - ref.z) : 0
    s.slope += (Math.max(-1, Math.min(1, raw)) - s.slope) * (1 - Math.exp(-dt / 0.15))
    const kGoal = v > 5 ? Math.max(-0.02, Math.min(0.02, w / Math.max(v, 25))) : 0
    s.kappa += (kGoal - s.kappa) * (1 - Math.exp(-dt / 0.2))
  }

  // 5) Cinta: rastro + punto en la regleta + tramo extrapolado
  const { xs, zs, ws } = line
  let n = 0
  for (const p of pts) {
    xs[n] = p.x
    zs[n] = p.z
    ws[n] = p.w
    n++
  }
  if (tracking) {
    xs[n] = s.off
    zs[n] = CAR.barZ
    ws[n] = 1
    n++
    const x25 = s.off - s.slope * 25 - (s.kappa * 625) / 2
    const d25 = -s.slope - s.kappa * 25
    for (const sa of AHEAD) {
      xs[n] = sa <= 25 ? s.off - s.slope * sa - (s.kappa * sa * sa) / 2 : x25 + d25 * (sa - 25)
      zs[n] = CAR.barZ - sa
      ws[n] = 1
      n++
    }
  }
  const P = line.positions
  for (let i = 0; i < n; i++) {
    const i0 = Math.max(0, i - 1)
    const i1 = Math.min(n - 1, i + 1)
    let tx2 = xs[i1] - xs[i0]
    let tz2 = zs[i1] - zs[i0]
    const len = Math.hypot(tx2, tz2)
    if (len < 1e-5) {
      tx2 = 0
      tz2 = -1
    } else {
      tx2 /= len
      tz2 /= len
    }
    const hw = LINE_HALF * ws[i]
    const nx = -tz2 * hw
    const nz = tx2 * hw
    const o = i * 6
    P[o] = xs[i] + nx
    P[o + 1] = 0
    P[o + 2] = zs[i] + nz
    P[o + 3] = xs[i] - nx
    P[o + 4] = 0
    P[o + 5] = zs[i] - nz
  }
  line.geometry.setDrawRange(0, Math.max(0, n - 1) * 6)
  line.geometry.getAttribute('position').needsUpdate = true
}

/**
 * Pista: en espera, una grilla tenue; en vivo, la lona con la línea negra.
 * El carrito está fijo y el mundo se mueve debajo según los PWM medidos.
 * En la transición, el mismo plano que barre el carrito barre el piso.
 */
export function Ground({ build, mode }: { build: CarBuild; mode: SceneMode }) {
  const scene = useThree((s) => s.scene)
  const gl = useThree((s) => s.gl)
  const shadow = useBakedShadow(build, mode.floorCut)

  const grid = useMemo(() => {
    const geometry = makeGrid()
    // Transparente (sin escribir profundidad) para dibujarse después del oclusor del plano técnico
    const material = new THREE.LineBasicMaterial({
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      toneMapped: false,
      clippingPlanes: [mode.gridCut],
    })
    const lines = new THREE.LineSegments(geometry, material)
    lines.position.y = 0.005
    lines.renderOrder = 3
    return { geometry, material, lines }
  }, [mode])

  const lona = useMemo(() => {
    const tex = makeClothTextures()
    const geometry = new THREE.PlaneGeometry(LONA, LONA).rotateX(-Math.PI / 2)
    // Opaca: lo que muestra la decide el plano de barrido, no la opacidad. Un
    // albedo apenas gris para que no deslumbre junto a la interfaz oscura.
    const material = new THREE.MeshStandardMaterial({
      color: '#c9c8c3',
      roughness: 0.9,
      map: tex.albedo,
      normalMap: tex.normal,
      normalScale: new THREE.Vector2(0.35, 0.35),
      clippingPlanes: [mode.floorCut],
    })
    const mesh = new THREE.Mesh(geometry, material)
    mesh.renderOrder = 0
    return { tex, geometry, material, mesh }
  }, [mode])

  const line = useMemo(() => {
    const verts = (MAX_PTS + AHEAD.length + 2) * 2
    const positions = new Float32Array(verts * 3)
    const normals = new Float32Array(verts * 3)
    for (let i = 0; i < verts; i++) normals[i * 3 + 1] = 1
    const index: number[] = []
    for (let i = 0; i < verts / 2 - 1; i++) {
      const a = i * 2
      index.push(a, a + 2, a + 1, a + 1, a + 2, a + 3)
    }
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3).setUsage(THREE.DynamicDrawUsage))
    geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3))
    geometry.setIndex(index)
    geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 500)
    geometry.setDrawRange(0, 0)
    // Opaca, justo después de la lona (renderOrder 0.1) y sin escribir profundidad
    const material = new THREE.MeshStandardMaterial({
      color: '#121212',
      roughness: 0.55,
      side: THREE.DoubleSide,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -4,
      clippingPlanes: [mode.floorCut],
    })
    const mesh = new THREE.Mesh(geometry, material)
    mesh.position.y = LINE_Y
    mesh.renderOrder = 0.1
    mesh.frustumCulled = false
    const n = verts / 2
    return { geometry, material, mesh, positions, xs: new Float32Array(n), zs: new Float32Array(n), ws: new Float32Array(n) }
  }, [mode])

  useEffect(
    () => () => {
      grid.geometry.dispose()
      grid.material.dispose()
      lona.geometry.dispose()
      lona.material.dispose()
      lona.tex.normal.dispose()
      lona.tex.albedo.dispose()
      line.geometry.dispose()
      line.material.dispose()
    },
    [grid, lona, line],
  )

  // Estado del rastro (marco del carrito) y pose integrada del mundo
  const st = useRef<GroundState>({
    pts: [],
    off: 0,
    slope: 0,
    kappa: 0,
    wasTracking: true,
    epoch: -1,
    seeded: false,
    pa: 0,
    pb: 0,
    psi: 0,
  })

  const shadowMesh = useRef<THREE.Mesh>(null)

  useFrame((_, rawDt) => {
    if (!shadow.baked.current) bakeShadow(gl, shadow)

    stepGround({ scene, mode, grid, lona, line, shadowMesh: shadowMesh.current, st: st.current }, Math.min(rawDt, 0.1))
  })

  return (
    <group>
      <primitive object={grid.lines} />
      <primitive object={lona.mesh} />
      <primitive object={line.mesh} />
      <mesh
        ref={shadowMesh}
        geometry={shadow.plane}
        material={shadow.material}
        position={[0, 0.03, SH.cz]}
        renderOrder={2}
      />
    </group>
  )
}
