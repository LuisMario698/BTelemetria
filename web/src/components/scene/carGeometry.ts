/** Medidas aproximadas del carrito de las fotos, en centímetros. El frente apunta a -Z. */
export const CAR = {
  wheelRadius: 1.6,
  wheelWidth: 0.85,
  trackHalf: 5.3, // distancia del centro a cada rueda
  axleZ: 1.2,
  boardY: 2.05,
  boardW: 9.4,
  boardD: 6.2,
  boardZ: 1.4,
  barZ: -13.2,
  barY: 0.95,
  barW: 7.8,
  barD: 1.5,
  sensorSpacing: 0.95,
} as const

/** Velocidad máxima estimada (cm/s) con PWM 255 */
export const V_MAX_CM = 160

export function sensorX(i: number) {
  return (i - 3.5) * CAR.sensorSpacing
}
