import { useFrame } from '@react-three/fiber'
import { useEffect, useMemo } from 'react'
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js'
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js'
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js'
import { CAR } from './carGeometry'
import { smoothstep, type SceneMode } from './sceneMode'
import { useLineResolution } from './useLineResolution'

const ACCENT = '#5b9cf6'

interface SweepLines {
  geometry: LineSegmentsGeometry
  material: LineMaterial
  lines: LineSegments2
}

function stepSweep(frame: SweepLines, floor: SweepLines, mode: SceneMode) {
  const p = mode.p
  const warm = mode.frame < 3
  const fade = smoothstep(0, 0.04, p) * (1 - smoothstep(0.96, 1, p))
  // El trazo del piso va con el plano por toda la pista; el marco solo mientras cruza el carrito
  floor.lines.visible = warm || (!mode.reduced && fade > 0.001)
  floor.lines.position.z = Math.max(-1e4, Math.min(1e4, mode.sf))
  floor.material.opacity = 0.55 * fade
  frame.lines.visible = warm || (!mode.reduced && mode.onCar > 0.001)
  frame.lines.position.z = mode.s
  frame.material.opacity = 0.85 * mode.onCar
}

/**
 * Plano de barrido de la transición: un trazo a todo lo ancho del piso en z = sf
 * (la frontera entre la grilla y la lona) y el contorno de la sección del
 * carrito en z = s mientras lo cruza. Con prueba de profundidad, como un plano físico.
 */
export function Sweep({ mode }: { mode: SceneMode }) {
  const parts = useMemo(() => {
    const mk = (pts: number[]): SweepLines => {
      const geometry = new LineSegmentsGeometry()
      geometry.setPositions(pts)
      const material = new LineMaterial({
        color: ACCENT,
        linewidth: 1,
        worldUnits: false,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        toneMapped: false,
        fog: true,
      })
      const lines = new LineSegments2(geometry, material)
      lines.renderOrder = 10
      return { geometry, material, lines }
    }
    const x = CAR.width / 2 + 0.6
    const h = CAR.height + 0.2
    const frame = mk([-x, 0.03, 0, -x, h, 0, -x, h, 0, x, h, 0, x, h, 0, x, 0.03, 0])
    // La niebla desvanece los extremos
    const floor = mk([-200, 0.03, 0, 200, 0.03, 0])
    return { frame, floor }
  }, [])
  useEffect(
    () => () => {
      for (const p of [parts.frame, parts.floor]) {
        p.geometry.dispose()
        p.material.dispose()
      }
    },
    [parts],
  )
  const mats = useMemo(() => [parts.frame.material, parts.floor.material], [parts])
  useLineResolution(mats)

  useFrame(() => stepSweep(parts.frame, parts.floor, mode))

  return (
    <group>
      <primitive object={parts.frame.lines} />
      <primitive object={parts.floor.lines} />
    </group>
  )
}
