/**
 * - bluetooth: HC-05/HC-06 (Bluetooth clásico) por Web Serial RFCOMM
 * - ble: módulos Bluetooth LE (HM-10, AT-09, BT05, JDY) por Web Bluetooth
 * - serial: cualquier puerto serie (cable USB, cu.HC-05 en Mac, COM en Windows)
 * - simulator: carrito virtual
 */
export type TransportKind = 'bluetooth' | 'ble' | 'serial' | 'simulator'

export interface TransportEvents {
  /** Texto recibido (puede traer tramas partidas) */
  onData: (chunk: string) => void
  /**
   * La conexión se cerró (por el usuario o por error). `reason` va en español
   * para la interfaz; `detail` es el texto original del navegador (solo consola).
   */
  onClose: (reason?: string, detail?: string) => void
}

export interface Transport {
  readonly kind: TransportKind
  /** Nombre legible del dispositivo conectado */
  readonly label: string
  connect(): Promise<void>
  disconnect(): Promise<void>
  write(text: string): Promise<void>
}

/** Causa de un fallo de conexión, para elegir el mensaje y la ayuda en la UI */
export type TransportErrorCode =
  | 'cancelled' // el usuario cerró el selector (o la lista salió vacía)
  | 'no-devices'
  | 'blocked-policy' // página dentro de un iframe sin allow="serial; bluetooth"
  | 'gesture' // el selector se pidió sin un clic reciente
  | 'unsupported' // el navegador no tiene la API o rechaza el filtro
  | 'denied' // permiso bloqueado en el navegador o en el sistema
  | 'open-failed' // el puerto o el módulo no respondió al abrir
  | 'busy' // el puerto ya está abierto por otra pestaña o programa
  | 'adapter-off' // Bluetooth apagado o sin permiso del sistema
  | 'brave-disabled'
  | 'no-service' // el dispositivo BLE no tiene un servicio UART conocido
  | 'lost'
  | 'unknown'

export class TransportError extends Error {
  readonly code: TransportErrorCode
  /** Qué hacer para resolverlo (texto para mostrar debajo del mensaje) */
  readonly hint?: string
  /** Texto original del navegador (en inglés): solo para la consola */
  readonly detail?: string

  constructor(message: string, code: TransportErrorCode = 'unknown', hint?: string, detail?: string) {
    super(message)
    this.name = 'TransportError'
    this.code = code
    this.hint = hint
    this.detail = detail
  }
}
