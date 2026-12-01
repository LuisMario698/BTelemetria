/**
 * Medidas del carrito #128 tomadas de las fotos, en centímetros.
 *
 * Sistema de coordenadas de toda la escena (el carrito queda FIJO en el origen):
 * - Origen en el piso, bajo el punto medio del eje de las ruedas.
 * - −Z es el frente (la regleta), +X la derecha del carrito y +Y arriba.
 *
 * Los planos de corte de la transición están en espacio mundo, así que el
 * carrito nunca se mete en un grupo desplazado.
 */
export const CAR = {
  /** Vía: centro a centro de las llantas */
  track: 13.2,
  wheelR: 1.7,
  wheelW: 0.8,
  axleY: 1.7,
  boardBottom: 1.04,
  boardTop: 1.2,
  /** Centro de la regleta (Z) */
  barZ: -15.3,
  barW: 6.4,
  barD: 1.8,
  barBottom: 0.45,
  barTop: 0.61,
  /** Paso entre sensores de la regleta */
  sensorPitch: 0.7,
  sensorZ: -15.7,
  /** Frente de la regleta y parte trasera de la LiPo */
  frontZ: -16.2,
  rearZ: 2.05,
  /** Ancho total sobre las caras exteriores de las llantas */
  width: 14.0,
  height: 4.9,
} as const

/** Centro y radio de la esfera que envuelve al carrito (para encuadrar la cámara) */
export const CAR_BOUNDS = { cx: 0, cy: 1.6, cz: -7.1, radius: 11.7 } as const

/** Posición de la luz principal (direccional, apunta al origen); la sombra horneada usa la misma */
export const KEY_LIGHT: [number, number, number] = [-10, 22, 14]

/** Velocidad estimada (cm/s) con PWM 255; igual que V_MAX del simulador */
export const V_MAX_CM = 220

/** X del centro del sensor i (0 = D8, a la izquierda del carrito) */
export function sensorX(i: number) {
  return (i - 3.5) * CAR.sensorPitch
}
