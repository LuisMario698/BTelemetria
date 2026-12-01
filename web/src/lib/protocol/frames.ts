export const SENSOR_COUNT = 8
/** Posición máxima de la línea: (SENSOR_COUNT - 1) * 1000 */
export const POS_MAX = (SENSOR_COUNT - 1) * 1000
export const POS_CENTER = POS_MAX / 2
/** Nombre de cada sensor de izquierda a derecha (como en la serigrafía del sensor) */
export const SENSOR_NAMES = ['D8', 'D7', 'D6', 'D5', 'D4', 'D3', 'D2', 'D1']
/** Pin del Nano de cada sensor, de izquierda a derecha */
export const SENSOR_PINS = ['A7', 'A6', 'A5', 'A4', 'A3', 'A2', 'A1', 'A0']

/** Estados del firmware v21-BT (el índice es el número que viaja en $T) */
export const CAR_STATES = ['STOP', 'WAIT', 'RUN', 'MARK', 'IGNORE', 'LOST', 'HALT'] as const
export type CarState = (typeof CAR_STATES)[number]

export const STATE_LABEL: Record<CarState, string> = {
  STOP: 'Detenido',
  WAIT: 'Arranque',
  RUN: 'Siguiendo',
  MARK: 'Meta',
  IGNORE: 'Ignora mancha',
  LOST: 'Buscando línea',
  HALT: 'Sin línea',
}

/** Estados en los que el carrito está corriendo */
export const RUNNING_STATES: CarState[] = ['RUN', 'MARK', 'IGNORE', 'LOST', 'HALT']

/** $T — telemetría periódica */
export interface TelemetryFrame {
  type: 'T'
  /** millis() del Arduino */
  ms: number
  /** Lecturas crudas del ADC 0-1023, índice 0 = sensor izquierdo (D8). Negro = alto. */
  sensors: number[]
  /** Posición filtrada de la línea 0-7000 */
  pos: number
  /** Error = pos - 3500 */
  err: number
  /** Corrección PD que se suma/resta a cada rueda */
  corr: number
  pwmL: number
  pwmR: number
  /** Velocidad base actual (velActual: entre velCurva y velRecta) */
  vel: number
  /** Contraste del instante: sensor más oscuro − más blanco */
  contrast: number
  /** Voltaje de batería en mV (0 = no medido) */
  vbat: number
  state: CarState
}

/** $P — uno o varios ajustes como clave=valor */
export interface ParamsFrame {
  type: 'P'
  values: Record<string, number>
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

/** $L — log de texto ($L,LAP,ms = tiempo de vuelta) */
export interface LogFrame {
  type: 'L'
  message: string
}

/** $O — respuesta a $PING (eco del valor enviado) */
export interface PongFrame {
  type: 'O'
  token: number
}

export type Frame = TelemetryFrame | ParamsFrame | AckFrame | ErrorFrame | LogFrame | PongFrame
