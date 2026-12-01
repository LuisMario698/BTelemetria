import { useFrame } from '@react-three/fiber'
import { useEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { CAR } from './carGeometry'
import type { CarBuild, MatKey } from './carParts'
import type { CarTextures } from './carTextures'
import { smoothstep, type SceneMode } from './sceneMode'

type Materials = Record<MatKey, THREE.Material> & {
  led: THREE.MeshStandardMaterial
  tire: THREE.MeshStandardMaterial
}

/** Una instancia por material, todas recortadas por el plano del sólido desde el montaje */
function createMaterials(tex: CarTextures, cut: THREE.Plane): Materials {
  const clippingPlanes = [cut]
  const std = (p: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial({ ...p, clippingPlanes })
  return {
    purple: std({ map: tex.board, roughness: 0.42 }),
    blackPcb: std({ map: tex.arm, roughness: 0.45 }),
    redPcb: std({ map: tex.bar, roughness: 0.42 }),
    bluePcb: std({ color: '#1f4fa3', roughness: 0.45 }),
    tbRed: std({ color: '#c8232b', roughness: 0.42 }),
    tin: std({ color: '#c7c9cc', metalness: 1, roughness: 0.35 }),
    dorado: std({ color: '#d4af5a', metalness: 1, roughness: 0.3 }),
    nickel: std({ color: '#c9ccd0', metalness: 1, roughness: 0.28 }),
    brass: std({ color: '#c6a052', metalness: 1, roughness: 0.32 }),
    steel: std({ color: '#b5b9be', metalness: 1, roughness: 0.3 }),
    plastic: std({ color: '#141414', roughness: 0.55 }),
    beige: std({ color: '#d9cfb4', roughness: 0.6 }),
    // Llanta de hule gris (como las del #128), mate
    tire: std({ color: '#5a5f66', roughness: 0.95, normalMap: tex.knurl, normalScale: new THREE.Vector2(0.8, 0.8) }),
    rim: std({ color: '#ecebe6', roughness: 0.45 }),
    xt60: std({ color: '#e2b13c', roughness: 0.55 }),
    jst: std({ color: '#e6e3dc', roughness: 0.6 }),
    lipo: new THREE.MeshPhysicalMaterial({
      map: tex.carbon,
      metalness: 0.55,
      roughness: 0.35,
      clearcoat: 0.5,
      clearcoatRoughness: 0.2,
      clippingPlanes,
    }),
    decal: std({
      map: tex.decals,
      roughness: 0.6,
      alphaTest: 0.5,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -4,
    }),
    tape: std({ color: '#34499e', roughness: 0.85 }),
    silRed: std({ color: '#c8221c', roughness: 0.5 }),
    ribbon: std({ vertexColors: true, roughness: 0.45 }),
    // LEDs rojos tenues: el brillo de cada uno sale del mapa emisivo 8×1
    led: std({ color: '#4a2622', roughness: 0.4, emissive: '#ff3b2f', emissiveMap: tex.led, emissiveIntensity: 0.9 }),
  }
}

interface SolidNodes {
  root: THREE.Group
  body: THREE.Group
  wheelL: THREE.Group
  wheelR: THREE.Group
  caps: THREE.Mesh
}

/** Visibilidad, giro de ruedas, alabeo y brillo de los LEDs (cada frame) */
function stepSolid(n: SolidNodes, tire: THREE.MeshStandardMaterial, led: THREE.DataTexture, mode: SceneMode, dt: number) {
  // Los primeros frames dibujan todo (recortado) para compilar los shaders de una vez
  const warm = mode.frame < 3
  n.root.visible = warm || mode.p > 0
  n.caps.visible = warm || (mode.p > 0 && mode.p < 1)
  if (!n.root.visible) return

  n.wheelL.rotation.x -= (mode.vL / CAR.wheelR) * dt
  n.wheelR.rotation.x -= (mode.vR / CAR.wheelR) * dt
  // Arriba de ~10 vueltas/s el moleteado se desvanece (evita el efecto estroboscópico)
  const rps = Math.max(Math.abs(mode.vL), Math.abs(mode.vR)) / (2 * Math.PI * CAR.wheelR)
  const ns = 0.8 * (1 - smoothstep(6, 12, rps))
  tire.normalScale.set(ns, ns)
  n.body.rotation.z = mode.roll

  const data = led.image.data as Uint8Array
  let changed = false
  for (let i = 0; i < 8; i++) {
    const v = Math.round((0.03 + 0.97 * mode.leds[i]) * 255)
    if (data[i * 4] !== v) {
      data[i * 4] = v
      data[i * 4 + 1] = v
      data[i * 4 + 2] = v
      data[i * 4 + 3] = 255
      changed = true
    }
  }
  if (changed) led.needsUpdate = true
}

/** Modelo sólido para el modo en vivo */
export function CarSolid({ build, tex, mode }: { build: CarBuild; tex: CarTextures; mode: SceneMode }) {
  const mats = useMemo(() => createMaterials(tex, mode.solidCut), [tex, mode])
  // Tapas de sección: las caras traseras solo se ven por el corte y la sección parece maciza
  const capMat = useMemo(
    () =>
      new THREE.MeshBasicMaterial({
        color: '#2a3039',
        side: THREE.BackSide,
        clippingPlanes: [mode.solidCut],
        toneMapped: false,
      }),
    [mode],
  )
  useEffect(
    () => () => {
      for (const m of Object.values(mats)) m.dispose()
      capMat.dispose()
    },
    [mats, capMat],
  )

  const root = useRef<THREE.Group>(null)
  const body = useRef<THREE.Group>(null)
  const wheelL = useRef<THREE.Group>(null)
  const wheelR = useRef<THREE.Group>(null)
  const caps = useRef<THREE.Mesh>(null)

  useFrame((_, rawDt) => {
    if (!root.current || !body.current || !wheelL.current || !wheelR.current || !caps.current) return
    stepSolid(
      { root: root.current, body: body.current, wheelL: wheelL.current, wheelR: wheelR.current, caps: caps.current },
      mats.tire,
      tex.led,
      mode,
      Math.min(rawDt, 0.1),
    )
  })

  return (
    <group ref={root}>
      <group ref={body}>
        {build.body.map(([key, g]) => (
          <mesh key={key} geometry={g} material={mats[key]} />
        ))}
        <mesh geometry={build.leds} material={mats.led} />
      </group>
      <group ref={wheelL} position={build.wheelPos.L}>
        {build.wheels.L.map(([key, g]) => (
          <mesh key={key} geometry={g} material={mats[key]} />
        ))}
      </group>
      <group ref={wheelR} position={build.wheelPos.R}>
        {build.wheels.R.map(([key, g]) => (
          <mesh key={key} geometry={g} material={mats[key]} />
        ))}
      </group>
      <mesh ref={caps} geometry={build.caps} material={capMat} />
    </group>
  )
}
