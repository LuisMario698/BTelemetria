import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react'
import * as THREE from 'three'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import { useAppStore } from '../../store/useAppStore'
import { CameraRig } from './CameraRig'
import { CarBlueprint } from './CarBlueprint'
import { KEY_LIGHT } from './carGeometry'
import { buildCar } from './carParts'
import { CarSolid } from './CarSolid'
import { createCarTextures, fontsReady } from './carTextures'
import { DimensionLabels, Dimensions } from './Dimensions'
import { Ground } from './Ground'
import { createSceneMode, setInsetBottom, setModeTarget, setReducedMotion, stepSceneMode, type SceneMode } from './sceneMode'
import { Sweep } from './Sweep'

/** Opciones fijas del renderer (constantes para no reaplicarlas en cada render) */
const GL: THREE.WebGLRendererParameters & Partial<THREE.WebGLRenderer> = {
  antialias: true,
  alpha: true,
  powerPreference: 'high-performance',
  toneMapping: THREE.NeutralToneMapping,
  toneMappingExposure: 1,
  localClippingEnabled: true,
}
const CAMERA = { fov: 30, near: 1, far: 400, position: [40, 22, 30] as [number, number, number] }
const CANVAS_STYLE = { position: 'absolute', inset: 0 } as const

/** Normaliza cualquier color CSS a rgb()/rgba() con un canvas 2D */
function normalizeColor(css: string): { css: string; alpha: number } | null {
  const ctx = document.createElement('canvas').getContext('2d')
  if (!ctx) return null
  ctx.fillStyle = '#000'
  ctx.fillStyle = css
  const out = String(ctx.fillStyle)
  if (out.startsWith('#')) return { css: out, alpha: 1 }
  const m = /rgba?\(([^)]+)\)/.exec(out)
  if (!m) return null
  const parts = m[1].split(/[\s,/]+/).filter(Boolean)
  const alpha = parts.length > 3 ? Number(parts[3]) : 1
  return { css: `rgb(${parts[0]}, ${parts[1]}, ${parts[2]})`, alpha }
}

/** Fondo efectivo detrás del canvas (transparente): primer ancestro con fondo opaco */
function resolveBackground(el: HTMLElement | null): string {
  for (let node = el; node; node = node.parentElement) {
    const c = normalizeColor(getComputedStyle(node).backgroundColor)
    if (c && c.alpha > 0.99) return c.css
  }
  const token = getComputedStyle(document.documentElement).getPropertyValue('--color-bg').trim()
  return normalizeColor(token)?.css ?? '#0e1013'
}

/**
 * Escena 3D del carrito #128: plano técnico en espera y sólido en vivo. Llena su contenedor.
 * `insetBottom`: px que tapa una franja opaca al pie (el encuadre en espera los descuenta).
 */
export function CarScene({ insetBottom = 0 }: { insetBottom?: number }) {
  const live = useAppStore((s) => s.status === 'connected' || !!s.replay)
  const [mode] = useState(() => createSceneMode(live))
  const container = useRef<HTMLDivElement>(null)
  const labels = useRef<(HTMLDivElement | null)[]>([])

  useLayoutEffect(() => {
    const el = container.current
    if (!el) return
    const bg = resolveBackground(el.parentElement)
    el.style.setProperty('--scene-bg', bg)
    mode.fogColor.setStyle(bg)
  }, [mode])


  useEffect(() => {
    setModeTarget(mode, live)
  }, [mode, live])

  useEffect(() => {
    setInsetBottom(mode, insetBottom)
  }, [mode, insetBottom])

  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)')
    const apply = () => setReducedMotion(mode, mq.matches)
    apply()
    mq.addEventListener('change', apply)
    return () => mq.removeEventListener('change', apply)
  }, [mode])

  return (
    <div ref={container} className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden>
      <Canvas frameloop="demand" dpr={[1, 2]} gl={GL} camera={CAMERA} style={CANVAS_STYLE}>
        <SceneContent mode={mode} labels={labels} />
      </Canvas>
      <DimensionLabels refs={labels} />
    </div>
  )
}

function SceneContent({ mode, labels }: { mode: SceneMode; labels: RefObject<(HTMLDivElement | null)[]> }) {
  const build = useMemo(() => buildCar(), [])
  const tex = useMemo(() => createCarTextures(), [])
  useEffect(() => {
    let alive = true
    void fontsReady().then(() => {
      if (alive) tex.redraw()
    })
    return () => {
      alive = false
    }
  }, [tex])
  useEffect(
    () => () => {
      build.dispose()
      tex.dispose()
    },
    [build, tex],
  )

  return (
    <>
      <Stage mode={mode} />
      <FrameDriver mode={mode} />
      <CameraRig mode={mode} />
      <CarSolid build={build} tex={tex} mode={mode} />
      <CarBlueprint build={build} mode={mode} />
      <Ground build={build} mode={mode} />
      <Dimensions mode={mode} labels={labels} />
      <Sweep mode={mode} />
    </>
  )
}

/** Ambiente neutro sin descargas (RoomEnvironment) y niebla del color del fondo */
function setupStage(gl: THREE.WebGLRenderer, scene: THREE.Scene, mode: SceneMode) {
  gl.setClearColor(0x000000, 0)
  scene.background = null
  scene.fog = new THREE.Fog(mode.fogColor.clone(), 45, 120)
  const pmrem = new THREE.PMREMGenerator(gl)
  const room = new RoomEnvironment()
  const env = pmrem.fromScene(room, 0.04)
  room.dispose()
  pmrem.dispose()
  scene.environment = env.texture
  scene.environmentIntensity = 0.55
  return () => {
    scene.environment = null
    scene.fog = null
    env.dispose()
  }
}

/** Luz de estudio neutra: hemisférica de relleno + direccional blanca */
function Stage({ mode }: { mode: SceneMode }) {
  const gl = useThree((s) => s.gl)
  const scene = useThree((s) => s.scene)

  useLayoutEffect(() => setupStage(gl, scene, mode), [gl, scene, mode])

  // Primero que todo: avance de la transición y lectura de la telemetría
  useFrame((_, dt) => stepSceneMode(mode, Math.min(dt, 0.1)), -2)

  return (
    <>
      <hemisphereLight args={['#ffffff', '#cfcfca', 0.35]} />
      <directionalLight position={KEY_LIGHT} intensity={1.4} />
    </>
  )
}

/**
 * Ritmo de dibujo (frameloop "demand"): hasta 60 fps durante las transiciones
 * y con el carrito en movimiento; 30 fps en vivo con el carrito quieto y en
 * espera; nada si el canvas no está en pantalla. Así un monitor de 120/144 Hz
 * no dibuja la escena a su frecuencia máxima todo el tiempo.
 */
function FrameDriver({ mode }: { mode: SceneMode }) {
  const invalidate = useThree((s) => s.invalidate)
  const gl = useThree((s) => s.gl)
  useEffect(() => {
    let raf = 0
    let last = 0
    let onScreen = true
    const host = gl.domElement.parentElement ?? gl.domElement
    const io =
      typeof IntersectionObserver === 'undefined'
        ? null
        : new IntersectionObserver((entries) => {
            onScreen = entries[entries.length - 1]?.isIntersecting ?? true
            if (onScreen) invalidate()
          })
    io?.observe(host)
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick)
      if (!onScreen) return
      const moving = Math.abs(mode.vL) > 0.5 || Math.abs(mode.vR) > 0.5 || Math.abs(mode.roll) > 1e-4
      const transition = (mode.p > 0 && mode.p < 1) || mode.sinceChange < 2.5 || mode.frame < 4
      const fast = transition || (mode.target === 1 && moving)
      // En vivo y quieto basta con 30 fps (los LEDs de la regleta siguen cada trama)
      const interval = fast ? 1000 / 60 : mode.target === 0 && mode.reduced ? 250 : 1000 / 30
      if (now - last >= interval - 4) {
        last = now
        invalidate()
      }
    }
    raf = requestAnimationFrame(tick)
    return () => {
      cancelAnimationFrame(raf)
      io?.disconnect()
    }
  }, [invalidate, gl, mode])
  return null
}
