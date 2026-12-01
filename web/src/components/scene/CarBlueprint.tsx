import { useFrame } from '@react-three/fiber'
import { useEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js'
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js'
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js'
import type { CarBuild } from './carParts'
import type { SceneMode } from './sceneMode'
import { useLineResolution } from './useLineResolution'

/**
 * Plano técnico: aristas del carrito en fg-2 (principales) y fg-3 (detalle),
 * con una pasada de profundidad para ocultar lo que queda detrás y una segunda
 * pasada tenue de las líneas ocultas, como en un dibujo técnico.
 *
 * Orden de dibujo: la lona (0) y la línea (0.1) son opacas y van primero; en la
 * lista transparente siguen la sombra (2), el oclusor (2.5), la grilla (3), las
 * aristas (3.5) y las aristas ocultas (3.6). Así el oclusor nunca tapa el piso
 * real: durante el barrido, detrás de las líneas se ve la lona o la grilla y no
 * un hueco, y la grilla sigue quedando oculta detrás del carrito.
 */
export function CarBlueprint({ build, mode }: { build: CarBuild; mode: SceneMode }) {
  const parts = useMemo(() => {
    const clippingPlanes = [mode.lineCut]
    const geometry = new LineSegmentsGeometry()
    geometry.setPositions(build.edgePositions)
    geometry.setColors(build.edgeColors)
    const visible = new LineMaterial({
      linewidth: 1,
      vertexColors: true,
      worldUnits: false,
      alphaToCoverage: true,
      transparent: true,
      toneMapped: false,
      fog: true,
      clippingPlanes,
    })
    const hidden = new LineMaterial({
      color: '#6d7581',
      linewidth: 1,
      worldUnits: false,
      transparent: true,
      opacity: 0.16,
      depthWrite: false,
      depthFunc: THREE.GreaterDepth,
      toneMapped: false,
      fog: true,
      clippingPlanes,
    })
    // Solo escribe profundidad; transparente para quedar después del piso
    const occluderMat = new THREE.MeshBasicMaterial({
      colorWrite: false,
      transparent: true,
      depthWrite: true,
      polygonOffset: true,
      polygonOffsetFactor: 1,
      polygonOffsetUnits: 1,
      clippingPlanes,
    })
    const lines = new LineSegments2(geometry, visible)
    lines.renderOrder = 3.5
    const hiddenLines = new LineSegments2(geometry, hidden)
    hiddenLines.renderOrder = 3.6
    const occluder = new THREE.Mesh(build.occluder, occluderMat)
    occluder.renderOrder = 2.5
    return { geometry, visible, hidden, occluderMat, lines, hiddenLines, occluder }
  }, [build, mode])

  useEffect(
    () => () => {
      parts.geometry.dispose()
      parts.visible.dispose()
      parts.hidden.dispose()
      parts.occluderMat.dispose()
    },
    [parts],
  )
  const lineMats = useMemo(() => [parts.visible, parts.hidden], [parts])
  useLineResolution(lineMats)

  const group = useRef<THREE.Group>(null)
  useFrame(() => {
    if (group.current) group.current.visible = mode.frame < 3 || mode.p < 1
  })

  return (
    <group ref={group}>
      <primitive object={parts.occluder} />
      <primitive object={parts.lines} />
      <primitive object={parts.hiddenLines} />
    </group>
  )
}
