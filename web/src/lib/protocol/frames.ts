export const SENSOR_COUNT = 8
/** Posición máxima de la línea: (SENSOR_COUNT - 1) * 1000 */
export const POS_MAX = (SENSOR_COUNT - 1) * 1000
export const POS_CENTER = POS_MAX / 2

export const CAR_STATES = ['IDLE', 'CALIB', 'READY', 'RUN', 'LOST', 'FAILSAFE'] as const
export type CarState = (typeof CAR_STATES)[number]

export const STATE_LABEL: Record<CarState, string> = {
  IDLE: 'En espera',
  CALIB: 'Calibrando',
  READY: 'Listo',
  RUN: 'Corriendo',
  LOST: 'Línea perdida',
  FAILSAFE: 'Failsafe',
}

/** $T — telemetría periódica */
export interface TelemetryFrame {
  type: 'T'
  /** millis() del Arduino */
  ms: number
  /** Lecturas calibradas 0-1000, índice 0 = sensor izquierdo */
  sensors: number[]
  /** Posición de la línea 0-7000 */
  pos: number
  /** Error = pos - 3500 */
  err: number
  /** Salida del PID */
  pid: number
  pwmL: number
  pwmR: number
  /** Voltaje de batería en mV (0 = no medido) */
  vbat: number
  state: CarState
}

export interface CarParams {
  kp: number
  ki: number
  kd: number
  vbase: number
  vmax: number
  /** Frecuencia de telemetría en Hz */
  rate: number
}

export type ParamKey = keyof CarParams

/** $P — parámetros actuales */
export interface ParamsFrame extends CarParams {
  type: 'P'
}

/** $C — calibración por sensor (lecturas crudas del ADC) */
export interface CalibFrame {
  type: 'C'
  min: number[]
  max: number[]
}

/** $A — confirmación de un comando */
export interface AckFrame {
  type: 'A'
  cmd: string
  detail: string
}

/** $E — error reportado por el carrito */
export interface ErrorFrame {
  type: 'E'
  message: string
}

/** $L — log de texto */
export interface LogFrame {
  type: 'L'
  message: string
}

/** $O — respuesta a $PING (eco del valor enviado) */
export interface PongFrame {
  type: 'O'
  token: number
}

export type Frame = TelemetryFrame | ParamsFrame | CalibFrame | AckFrame | ErrorFrame | LogFrame | PongFrame
