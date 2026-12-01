import { useThree } from '@react-three/fiber'
import { useEffect } from 'react'
import type { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js'

function setResolution(materials: LineMaterial[], width: number, height: number) {
  for (const m of materials) m.resolution.set(width, height)
}

/** Mantiene la resolución (px CSS) de los LineMaterial: grosor igual con dpr 1 y 2 */
export function useLineResolution(materials: LineMaterial[]) {
  const size = useThree((s) => s.size)
  useEffect(() => {
    setResolution(materials, size.width, size.height)
  }, [materials, size.width, size.height])
}
