import { Html, RoundedBox } from '@react-three/drei'
import { useFrame } from '@react-three/fiber'
import { useMemo, useRef } from 'react'
import * as THREE from 'three'
import { telemetry } from '../../lib/telemetry/telemetryStore'
import { CAR, V_MAX_CM, sensorX } from './carGeometry'

const PCB_BLACK = '#0d0f12'
const SILK = '#d8dde4'

/** Viga entre dos puntos (los brazos del chasis). */
function Beam({ from, to, width, thickness, color }: { from: [number, number, number]; to: [number, number, number]; width: number; thickness: number; color: string }) {
  const { position, quaternion, length } = useMemo(() => {
    const a = new THREE.Vector3(...from)
    const b = new THREE.Vector3(...to)
    const dir = b.clone().sub(a)
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir.clone().normalize())
    return { position: a.clone().add(b).multiplyScalar(0.5), quaternion: q, length: dir.length() }
  }, [from, to])
  return (
    <group position={position} quaternion={quaternion}>
      <mesh castShadow receiveShadow>
        <boxGeometry args={[width, thickness, length]} />
        <meshStandardMaterial color={color} roughness={0.55} metalness={0.15} />
      </mesh>
      {/* agujeros/marcas serigrafiadas */}
      {Array.from({ length: Math.floor(length / 1.3) }, (_, i) => (
        <mesh key={i} position={[0, thickness / 2 + 0.001, -length / 2 + 0.8 + i * 1.3]} rotation-x={-Math.PI / 2}>
          <circleGeometry args={[0.13, 12]} />
          <meshStandardMaterial color="#4b5563" metalness={0.8} roughness={0.3} />
        </mesh>
      ))}
    </group>
  )
}

function Wheel({ side, wheelRef }: { side: 1 | -1; wheelRef: React.RefObject<THREE.Group | null> }) {
  const treads = 28
  return (
    <group position={[side * CAR.trackHalf, CAR.wheelRadius, CAR.axleZ]}>
      <group ref={wheelRef}>
        <mesh rotation-z={Math.PI / 2} castShadow>
          <cylinderGeometry args={[CAR.wheelRadius, CAR.wheelRadius, CAR.wheelWidth, 40]} />
          <meshStandardMaterial color="#121212" roughness={0.95} />
        </mesh>
        {/* dibujo de la llanta */}
        {Array.from({ length: treads }, (_, i) => {
          const a = (i / treads) * Math.PI * 2
          return (
            <mesh key={i} position={[0, Math.sin(a) * CAR.wheelRadius, Math.cos(a) * CAR.wheelRadius]} rotation-x={-a}>
              <boxGeometry args={[CAR.wheelWidth * 0.92, 0.08, 0.14]} />
              <meshStandardMaterial color="#1c1c1c" roughness={1} />
            </mesh>
          )
        })}
        {/* rin blanco */}
        <mesh rotation-z={Math.PI / 2} position={[side * 0.05, 0, 0]}>
          <cylinderGeometry args={[1.05, 1.05, CAR.wheelWidth + 0.04, 32]} />
          <meshStandardMaterial color="#eceff3" roughness={0.4} />
        </mesh>
        {[0, 1, 2].map((k) => (
          <mesh key={k} rotation-x={(k * Math.PI * 2) / 3} position={[side * (CAR.wheelWidth / 2 + 0.03), 0, 0]}>
            <boxGeometry args={[0.06, 1.9, 0.28]} />
            <meshStandardMaterial color="#b8bec7" />
          </mesh>
        ))}
        <mesh rotation-z={Math.PI / 2} position={[side * (CAR.wheelWidth / 2 + 0.05), 0, 0]}>
          <cylinderGeometry args={[0.28, 0.28, 0.1, 16]} />
          <meshStandardMaterial color="#9ca3af" metalness={0.9} roughness={0.2} />
        </mesh>
      </group>
    </group>
  )
}

function Motor({ side }: { side: 1 | -1 }) {
  return (
    <group position={[side * 3.35, CAR.wheelRadius, CAR.axleZ]}>
      {/* lata del motor N20 */}
      <mesh position={[-side * 0.55, 0, 0]} castShadow>
        <boxGeometry args={[1.5, 1.0, 1.2]} />
        <meshStandardMaterial color="#c9cdd2" metalness={0.85} roughness={0.3} />
      </mesh>
      {/* caja reductora dorada */}
      <mesh position={[side * 0.75, 0, 0]} castShadow>
        <boxGeometry args={[0.95, 1.0, 1.2]} />
        <meshStandardMaterial color="#c99a3b" metalness={0.9} roughness={0.25} />
      </mesh>
      {[-0.35, 0.35].map((dz) =>
        [-0.35, 0.35].map((dy) => (
          <mesh key={`${dz}${dy}`} position={[side * 0.75, dy, dz]} rotation-z={Math.PI / 2}>
            <cylinderGeometry args={[0.07, 0.07, 1.05, 8]} />
            <meshStandardMaterial color="#e5c07b" metalness={1} roughness={0.2} />
          </mesh>
        )),
      )}
      <mesh position={[side * 1.45, 0, 0]} rotation-z={Math.PI / 2}>
        <cylinderGeometry args={[0.12, 0.12, 0.6, 10]} />
        <meshStandardMaterial color="#e5e7eb" metalness={1} roughness={0.15} />
      </mesh>
    </group>
  )
}

function Nano() {
  const y = CAR.boardY + 0.25
  return (
    <group position={[0, y, -0.3]}>
      <mesh castShadow>
        <boxGeometry args={[4.4, 0.16, 1.8]} />
        <meshStandardMaterial color="#1f4fa8" roughness={0.45} metalness={0.2} />
      </mesh>
      {/* ATmega328P */}
      <mesh position={[0.2, 0.13, 0]} rotation-y={Math.PI / 4}>
        <boxGeometry args={[0.7, 0.1, 0.7]} />
        <meshStandardMaterial color="#111" roughness={0.6} />
      </mesh>
      {/* mini USB */}
      <mesh position={[2.0, 0.22, 0]}>
        <boxGeometry args={[0.8, 0.4, 0.75]} />
        <meshStandardMaterial color="#d4d4d8" metalness={0.95} roughness={0.2} />
      </mesh>
      {/* botón reset */}
      <mesh position={[-0.9, 0.14, 0]}>
        <boxGeometry args={[0.35, 0.12, 0.35]} />
        <meshStandardMaterial color="#f1f5f9" />
      </mesh>
      {/* headers */}
      {[-0.78, 0.78].map((z) => (
        <mesh key={z} position={[0, -0.25, z]}>
          <boxGeometry args={[4.2, 0.4, 0.25]} />
          <meshStandardMaterial color="#0a0a0a" />
        </mesh>
      ))}
      {/* LEDs */}
      {[-1.4, -1.2, -1.0].map((x, i) => (
        <mesh key={x} position={[x, 0.1, -0.55]}>
          <boxGeometry args={[0.12, 0.06, 0.08]} />
          <meshStandardMaterial color={i === 0 ? '#22c55e' : '#f97316'} emissive={i === 0 ? '#22c55e' : '#f97316'} emissiveIntensity={2} toneMapped={false} />
        </mesh>
      ))}
    </group>
  )
}

function DriverBoard() {
  return (
    <group position={[-0.9, CAR.boardY + 0.16, 2.6]}>
      <mesh castShadow>
        <boxGeometry args={[2.1, 0.14, 2.0]} />
        <meshStandardMaterial color="#c81e1e" roughness={0.5} />
      </mesh>
      <mesh position={[0, 0.1, 0]}>
        <boxGeometry args={[0.8, 0.08, 0.65]} />
        <meshStandardMaterial color="#0a0a0a" />
      </mesh>
      {[-0.85, 0.85].map((z) =>
        Array.from({ length: 8 }, (_, i) => (
          <mesh key={`${z}-${i}`} position={[-0.88 + i * 0.25, 0.08, z]}>
            <cylinderGeometry args={[0.07, 0.07, 0.06, 8]} />
            <meshStandardMaterial color="#d6b56b" metalness={1} roughness={0.25} />
          </mesh>
        )),
      )}
    </group>
  )
}

function BluetoothModule() {
  return (
    <group position={[3.3, CAR.boardY - 0.05, 5.2]} rotation-y={-0.08}>
      <mesh castShadow>
        <boxGeometry args={[1.6, 0.12, 3.7]} />
        <meshStandardMaterial color="#1e56b0" roughness={0.4} />
      </mesh>
      {/* chip */}
      <mesh position={[0, 0.09, -0.1]}>
        <boxGeometry args={[1.25, 0.06, 2.0]} />
        <meshStandardMaterial color="#cbd5e1" metalness={0.7} roughness={0.35} />
      </mesh>
      {/* antena serpenteante */}
      <mesh position={[0, 0.07, 1.45]}>
        <boxGeometry args={[1.3, 0.02, 0.5]} />
        <meshStandardMaterial color="#e8c46a" metalness={1} roughness={0.3} />
      </mesh>
      {/* LED de estado (parpadea) */}
      <mesh position={[0.55, 0.1, -1.6]} name="bt-led">
        <sphereGeometry args={[0.08, 10, 10]} />
        <meshStandardMaterial color="#ef4444" emissive="#ef4444" emissiveIntensity={4} toneMapped={false} />
      </mesh>
    </group>
  )
}

function Battery() {
  return (
    <group position={[-3.0, CAR.boardY + 0.75, 4.6]} rotation-y={0.05}>
      <RoundedBox args={[2.5, 1.3, 4.6]} radius={0.25} castShadow>
        <meshStandardMaterial color="#9aa3ad" metalness={0.75} roughness={0.35} />
      </RoundedBox>
      <mesh position={[0, 0.66, -0.3]}>
        <boxGeometry args={[2.52, 0.02, 2.0]} />
        <meshStandardMaterial color="#1d4ed8" roughness={0.6} />
      </mesh>
      {/* cinta azul */}
      <mesh position={[0, 0, 1.2]}>
        <boxGeometry args={[2.56, 1.36, 0.6]} />
        <meshStandardMaterial color="#2563eb" roughness={0.9} />
      </mesh>
      {/* cables y conector XT30 */}
      <mesh position={[0.4, 0.2, 2.6]} rotation-x={Math.PI / 2}>
        <cylinderGeometry args={[0.14, 0.14, 1, 8]} />
        <meshStandardMaterial color="#dc2626" />
      </mesh>
      <mesh position={[-0.1, 0.2, 2.6]} rotation-x={Math.PI / 2}>
        <cylinderGeometry args={[0.14, 0.14, 1, 8]} />
        <meshStandardMaterial color="#111" />
      </mesh>
      <mesh position={[0.15, 0.2, 3.25]}>
        <boxGeometry args={[0.9, 0.45, 0.55]} />
        <meshStandardMaterial color="#f59e0b" roughness={0.5} />
      </mesh>
    </group>
  )
}

const WIRE_COLORS = ['#3b82f6', '#ef4444', '#f8fafc', '#facc15', '#a855f7', '#ef4444', '#cbd5e1', '#8b5cf6', '#f8fafc', '#f97316', '#9ca3af', '#facc15']

/** Bonche de cables de colores del Nano a la regleta, como en la foto. */
function WireBundle() {
  const tubes = useMemo(() => {
    return WIRE_COLORS.map((color, i) => {
      const n = WIRE_COLORS.length
      const u = i / (n - 1) - 0.5
      const curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(u * 3.6, CAR.boardY + 0.05, -1.25),
        new THREE.Vector3(u * 2.2 + 0.4, CAR.boardY + 2.8 + Math.sin(i) * 0.4, -3.8),
        new THREE.Vector3(u * 1.6 - 0.6 + Math.cos(i * 1.7) * 0.5, CAR.boardY + 3.6, -7.5),
        new THREE.Vector3(u * 3.2, CAR.barY + 2.2, -11.6),
        new THREE.Vector3(u * 5.2, CAR.barY + 0.15, CAR.barZ + 0.1),
      ])
      return { color, geometry: new THREE.TubeGeometry(curve, 48, 0.07, 6, false) }
    })
  }, [])
  return (
    <group>
      {tubes.map((t, i) => (
        <mesh key={i} geometry={t.geometry} castShadow>
          <meshStandardMaterial color={t.color} roughness={0.5} />
        </mesh>
      ))}
    </group>
  )
}

/** LEDs indicadores sobre la regleta + haz IR hacia el piso, según la lectura de cada sensor. */
function SensorLeds() {
  const mats = useRef<THREE.MeshStandardMaterial[]>([])
  const beams = useRef<THREE.MeshBasicMaterial[]>([])
  const smooth = useRef(new Array(8).fill(0))
  useFrame((_, dt) => {
    const s = telemetry.latest?.sensors
    for (let i = 0; i < 8; i++) {
      const target = s ? s[i] / 1000 : 0
      smooth.current[i] += (target - smooth.current[i]) * Math.min(1, dt * 18)
      const v = smooth.current[i]
      const m = mats.current[i]
      if (m) m.emissiveIntensity = 0.15 + v * 7
      const b = beams.current[i]
      if (b) b.opacity = 0.03 + v * 0.32
    }
  })
  return (
    <group position={[0, CAR.barY, CAR.barZ]}>
      {Array.from({ length: 8 }, (_, i) => (
        <group key={i} position={[sensorX(i), 0, 0]}>
          <mesh position={[0, 0.11, 0.25]}>
            <boxGeometry args={[0.32, 0.1, 0.32]} />
            <meshStandardMaterial
              ref={(m) => {
                if (m) mats.current[i] = m
              }}
              color="#0e7490"
              emissive="#22d3ee"
              emissiveIntensity={0.2}
              toneMapped={false}
            />
          </mesh>
          {/* haz hacia el piso */}
          <mesh position={[0, -CAR.barY / 2, 0]}>
            <coneGeometry args={[0.38, CAR.barY, 14, 1, true]} />
            <meshBasicMaterial
              ref={(m) => {
                if (m) beams.current[i] = m
              }}
              color="#22d3ee"
              transparent
              opacity={0.05}
              depthWrite={false}
              blending={THREE.AdditiveBlending}
              side={THREE.DoubleSide}
            />
          </mesh>
        </group>
      ))}
    </group>
  )
}

export function CarModel({ showLabels = true }: { showLabels?: boolean }) {
  const root = useRef<THREE.Group>(null)
  const body = useRef<THREE.Group>(null)
  const wheelL = useRef<THREE.Group>(null)
  const wheelR = useRef<THREE.Group>(null)
  const labelL = useRef<HTMLSpanElement>(null)
  const labelR = useRef<HTMLSpanElement>(null)
  const sm = useRef({ l: 0, r: 0, blink: 0 })

  useFrame((state, dt) => {
    const t = telemetry.latest
    const s = sm.current
    const k = Math.min(1, dt * 10)
    s.l += ((t?.pwmL ?? 0) - s.l) * k
    s.r += ((t?.pwmR ?? 0) - s.r) * k
    const vl = (s.l / 255) * V_MAX_CM
    const vr = (s.r / 255) * V_MAX_CM
    if (wheelL.current) wheelL.current.rotation.x -= (vl / CAR.wheelRadius) * dt
    if (wheelR.current) wheelR.current.rotation.x -= (vr / CAR.wheelRadius) * dt
    const turn = (s.l - s.r) / 255
    if (root.current) root.current.rotation.y = -turn * 0.12
    if (body.current) {
      body.current.rotation.z = turn * 0.035
      body.current.rotation.x = -((s.l + s.r) / 510) * 0.02
      body.current.position.y = Math.sin(state.clock.elapsedTime * 30) * 0.008 * Math.min(1, Math.abs(s.l + s.r) / 200)
    }
    if (labelL.current) labelL.current.textContent = String(Math.round(s.l))
    if (labelR.current) labelR.current.textContent = String(Math.round(s.r))
    // LED del HC-05: parpadea rápido sin enlace, lento con enlace
    s.blink += dt
    const led = root.current?.getObjectByName('bt-led') as THREE.Mesh | undefined
    if (led) {
      const linked = telemetry.latest !== null
      const on = linked ? Math.floor(s.blink / 1.0) % 2 === 0 && s.blink % 1 < 0.12 : Math.floor(s.blink * 5) % 2 === 0
      ;(led.material as THREE.MeshStandardMaterial).emissiveIntensity = on ? 6 : 0.2
    }
  })

  const armTop = CAR.boardY + 0.02
  return (
    <group ref={root}>
      <Wheel side={-1} wheelRef={wheelL} />
      <Wheel side={1} wheelRef={wheelR} />
      <group ref={body}>
        {/* tarjeta principal */}
        <RoundedBox args={[CAR.boardW, 0.16, CAR.boardD]} radius={0.06} position={[0, CAR.boardY, CAR.boardZ]} castShadow receiveShadow>
          <meshStandardMaterial color={PCB_BLACK} roughness={0.55} metalness={0.2} />
        </RoundedBox>
        {/* etiqueta serigrafiada */}
        <mesh position={[0, CAR.boardY + 0.085, 1.25]} rotation-x={-Math.PI / 2}>
          <planeGeometry args={[3.6, 0.32]} />
          <meshStandardMaterial color={SILK} roughness={0.8} />
        </mesh>
        <mesh position={[0, CAR.boardY + 0.085, 1.75]} rotation-x={-Math.PI / 2}>
          <planeGeometry args={[3.0, 0.22]} />
          <meshStandardMaterial color={SILK} roughness={0.8} />
        </mesh>
        {/* botón D12 */}
        <group position={[3.4, CAR.boardY + 0.2, -0.9]}>
          <mesh>
            <boxGeometry args={[0.6, 0.25, 0.6]} />
            <meshStandardMaterial color="#27272a" metalness={0.6} />
          </mesh>
          <mesh position={[0, 0.17, 0]}>
            <cylinderGeometry args={[0.18, 0.18, 0.12, 14]} />
            <meshStandardMaterial color="#111" />
          </mesh>
        </group>
        {/* brazos del chasis */}
        <Beam from={[-3.6, armTop, -1.4]} to={[-2.9, CAR.barY + 0.1, CAR.barZ + 0.2]} width={0.85} thickness={0.16} color={PCB_BLACK} />
        <Beam from={[3.6, armTop, -1.4]} to={[2.9, CAR.barY + 0.1, CAR.barZ + 0.2]} width={0.85} thickness={0.16} color={PCB_BLACK} />
        {/* regleta de sensores roja */}
        <RoundedBox args={[CAR.barW, 0.16, CAR.barD]} radius={0.05} position={[0, CAR.barY, CAR.barZ]} castShadow>
          <meshStandardMaterial color="#d1202a" roughness={0.45} metalness={0.1} />
        </RoundedBox>
        {/* tornillos/patines de la regleta */}
        {[-3.3, 3.3].map((x) => (
          <mesh key={x} position={[x, CAR.barY / 2, CAR.barZ - 0.3]} castShadow>
            <cylinderGeometry args={[0.13, 0.13, CAR.barY + 0.3, 10]} />
            <meshStandardMaterial color="#18181b" metalness={0.7} roughness={0.3} />
          </mesh>
        ))}
        <SensorLeds />
        <Motor side={-1} />
        <Motor side={1} />
        <Nano />
        <DriverBoard />
        <BluetoothModule />
        <Battery />
        <WireBundle />
      </group>

      <Html position={[-CAR.trackHalf - 1.6, CAR.wheelRadius * 2 + 0.6, CAR.axleZ]} center distanceFactor={28} zIndexRange={[10, 0]}>
        <div className={`glass pointer-events-none rounded-md px-1.5 py-0.5 text-[11px] whitespace-nowrap transition-opacity ${showLabels ? '' : 'opacity-0'}`}>
          <span className="text-ink-400">L </span>
          <span ref={labelL} className="num font-semibold text-tele">
            0
          </span>
        </div>
      </Html>
      <Html position={[CAR.trackHalf + 1.6, CAR.wheelRadius * 2 + 0.6, CAR.axleZ]} center distanceFactor={28} zIndexRange={[10, 0]}>
        <div className={`glass pointer-events-none rounded-md px-1.5 py-0.5 text-[11px] whitespace-nowrap transition-opacity ${showLabels ? '' : 'opacity-0'}`}>
          <span className="text-ink-400">R </span>
          <span ref={labelR} className="num font-semibold text-tele">
            0
          </span>
        </div>
      </Html>
    </group>
  )
}
