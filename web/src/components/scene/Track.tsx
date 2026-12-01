import { Grid } from '@react-three/drei'
import { useFrame } from '@react-three/fiber'
import { useMemo, useRef } from 'react'
import * as THREE from 'three'
import { POS_CENTER } from '../../lib/protocol/frames'
import { telemetry } from '../../lib/telemetry/telemetryStore'
import { CAR, V_MAX_CM } from './carGeometry'

const MAX_POINTS = 220
const LINE_HALF = 0.95 // línea de 19 mm
const TAIL_Z = 40
const AHEAD = 14

/**
 * La línea de la pista vista desde el carrito: cada trama agrega un punto bajo
 * la regleta en la posición medida, y los puntos viejos se desplazan hacia atrás
 * según la velocidad estimada. Así se "dibuja" la pista que va recorriendo.
 */
export function Track() {
  const pts = useRef<{ x: number; z: number }[]>([])
  const offset = useRef(0)
  const travelled = useRef(0)
  const grid = useRef<THREE.Mesh>(null)
  const lastVersion = useRef(-1)

  const { geometry, positions, alphas } = useMemo(() => {
    const g = new THREE.BufferGeometry()
    const total = MAX_POINTS + 2
    const positions = new Float32Array(total * 2 * 3)
    const alphas = new Float32Array(total * 2)
    const index: number[] = []
    for (let i = 0; i < total - 1; i++) {
      const a = i * 2
      index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2)
    }
    g.setAttribute('position', new THREE.BufferAttribute(positions, 3).setUsage(THREE.DynamicDrawUsage))
    g.setAttribute('alpha', new THREE.BufferAttribute(alphas, 1).setUsage(THREE.DynamicDrawUsage))
    g.setIndex(index)
    return { geometry: g, positions, alphas }
  }, [])

  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        uniforms: { uColor: { value: new THREE.Color('#f4f7fb') } },
        vertexShader: /* glsl */ `
          attribute float alpha;
          varying float vAlpha;
          void main() {
            vAlpha = alpha;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }`,
        fragmentShader: /* glsl */ `
          uniform vec3 uColor;
          varying float vAlpha;
          void main() { gl_FragColor = vec4(uColor * 1.15, vAlpha); }`,
      }),
    [],
  )

  useFrame((_, rawDt) => {
    const dt = Math.min(rawDt, 0.1)
    const t = telemetry.latest
    const v = t ? (((t.pwmL + t.pwmR) / 2 / 255) * V_MAX_CM) : 0
    const dz = v * dt
    travelled.current += dz
    const target = t ? ((t.pos - POS_CENTER) / 1000) * CAR.sensorSpacing : 0
    offset.current += (target - offset.current) * Math.min(1, dt * 20)

    const list = pts.current
    for (const p of list) p.z += dz
    while (list.length && list[0].z > TAIL_Z) list.shift()

    const head = list[list.length - 1]
    if (!head || Math.abs(head.z - CAR.barZ) > 0.35) {
      list.push({ x: offset.current, z: CAR.barZ })
      if (list.length > MAX_POINTS) list.shift()
    } else if (telemetry.version !== lastVersion.current) {
      head.x = offset.current
    }
    lastVersion.current = telemetry.version

    // Reconstruye la cinta: puntos de atrás hacia adelante + extensión al frente
    const ribbon = [...list]
    if (ribbon.length) {
      const last = ribbon[ribbon.length - 1]
      const prev = ribbon[ribbon.length - 2] ?? last
      const slope = prev.z !== last.z ? (last.x - prev.x) / (last.z - prev.z) : 0
      const clampedSlope = Math.max(-0.4, Math.min(0.4, slope))
      ribbon.push({ x: last.x + clampedSlope * -AHEAD, z: last.z - AHEAD })
    }
    let vi = 0
    for (let i = 0; i < ribbon.length; i++) {
      const p = ribbon[i]
      // Desvanece la cola y el tramo de adelante (que no se conoce)
      const tail = Math.min(1, (TAIL_Z - p.z) / 14)
      const ahead = p.z < CAR.barZ ? 0.0 : 1
      const a = Math.max(0, tail) * (i === ribbon.length - 1 ? ahead : 1) * 0.92
      positions[vi * 3] = p.x - LINE_HALF
      positions[vi * 3 + 1] = 0.02
      positions[vi * 3 + 2] = p.z
      alphas[vi] = a
      vi++
      positions[vi * 3] = p.x + LINE_HALF
      positions[vi * 3 + 1] = 0.02
      positions[vi * 3 + 2] = p.z
      alphas[vi] = a
      vi++
    }
    geometry.setDrawRange(0, Math.max(0, (ribbon.length - 1) * 6))
    geometry.attributes.position.needsUpdate = true
    geometry.attributes.alpha.needsUpdate = true
    geometry.computeBoundingSphere()

    if (grid.current) grid.current.position.z = travelled.current % 10
  })

  return (
    <group>
      <mesh rotation-x={-Math.PI / 2} receiveShadow position={[0, -0.01, 0]}>
        <planeGeometry args={[400, 400]} />
        <meshStandardMaterial color="#07090d" roughness={0.92} metalness={0.05} />
      </mesh>
      <Grid
        ref={grid}
        position={[0, 0.005, 0]}
        args={[200, 200]}
        cellSize={2}
        cellThickness={0.6}
        cellColor="#18324a"
        sectionSize={10}
        sectionThickness={1.1}
        sectionColor="#1f5f7a"
        fadeDistance={110}
        fadeStrength={1.6}
        infiniteGrid
      />
      <mesh geometry={geometry} material={material} frustumCulled={false} />
    </group>
  )
}
