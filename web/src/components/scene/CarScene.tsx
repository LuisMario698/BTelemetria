import { ContactShadows, Environment, Lightformer, OrbitControls } from '@react-three/drei'
import { Canvas } from '@react-three/fiber'
import { Bloom, EffectComposer, Vignette } from '@react-three/postprocessing'
import { Suspense } from 'react'
import { useAppStore } from '../../store/useAppStore'
import { CarModel } from './CarModel'
import { Track } from './Track'

/** Escena 3D de fondo: el carrito, la pista y efectos de post-proceso. */
export function CarScene({ dimmed = false }: { dimmed?: boolean }) {
  const idle = useAppStore((s) => s.status !== 'connected' && !s.replay)
  return (
    <div className={`absolute inset-0 transition-[filter,opacity] duration-500 ${dimmed ? 'opacity-40 blur-[2px]' : ''}`}>
      <Canvas
        shadows
        dpr={[1, 2]}
        camera={{ position: [30, 27, 36], fov: 36, near: 0.5, far: 600 }}
        gl={{ antialias: true, alpha: true, powerPreference: 'high-performance' }}
        onCreated={({ scene }) => {
          scene.background = null
        }}
      >
        <fog attach="fog" args={['#05070a', 55, 150]} />
        <ambientLight intensity={0.25} />
        <directionalLight
          position={[14, 30, 12]}
          intensity={1.6}
          castShadow
          shadow-mapSize={[2048, 2048]}
          shadow-camera-left={-25}
          shadow-camera-right={25}
          shadow-camera-top={25}
          shadow-camera-bottom={-25}
        />
        <pointLight position={[-14, 6, -10]} intensity={260} color="#e53935" distance={60} />
        <pointLight position={[14, 5, 12]} intensity={200} color="#22d3ee" distance={60} />
        <Suspense fallback={null}>
          <Environment resolution={256} frames={1}>
            <Lightformer form="rect" intensity={2.5} position={[0, 12, 0]} rotation-x={Math.PI / 2} scale={[20, 6, 1]} />
            <Lightformer form="rect" intensity={1.5} color="#22d3ee" position={[-12, 4, 6]} rotation-y={Math.PI / 2} scale={[12, 3, 1]} />
            <Lightformer form="rect" intensity={1.5} color="#e53935" position={[12, 4, -6]} rotation-y={-Math.PI / 2} scale={[12, 3, 1]} />
            <Lightformer form="ring" intensity={1.2} position={[0, 6, -14]} scale={6} />
          </Environment>
          <group position={[0, 0, 4]}>
            <CarModel showLabels={!dimmed} />
          </group>
          <group position={[0, 0, 4]}>
            <Track />
          </group>
          <ContactShadows position={[0, 0.03, 2]} opacity={0.75} scale={34} blur={2.4} far={8} resolution={512} color="#000" />
        </Suspense>
        <OrbitControls
          makeDefault
          enablePan={false}
          minDistance={16}
          maxDistance={80}
          maxPolarAngle={Math.PI / 2.15}
          target={[0, 1, -2]}
          autoRotate={idle}
          autoRotateSpeed={0.6}
          enableDamping
        />
        <EffectComposer multisampling={4}>
          <Bloom mipmapBlur luminanceThreshold={0.85} luminanceSmoothing={0.2} intensity={1.1} radius={0.7} />
          <Vignette eskil={false} offset={0.25} darkness={0.7} />
        </EffectComposer>
      </Canvas>
    </div>
  )
}
