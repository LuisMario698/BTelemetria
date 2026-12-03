/**
 * - bluetooth: módulo Bluetooth clásico (HC-05, HC-06, BT04-A) por Web Serial RFCOMM
 * - ble: módulos Bluetooth LE (HM-10, AT-09, BT05, JDY, lado LE del BT04-A) por Web Bluetooth
 * - serial: cualquier puerto serie (cable USB, cu.HC-05 o cu.BT04-A en Mac, COM en Windows)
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

/**
 * Huella del enlace de hardware: dos transportes con la misma huella usan el
 * mismo dispositivo (o no se pueden distinguir). Así una pestaña solo le pide el
 * carrito a otra si es el mismo enlace.
 *  - 'spp': Bluetooth clásico (puerto RFCOMM o puerto Bluetooth del sistema, como cu.HC-05)
 *  - 'usb:1a86:7523': cable USB (vendor:product)
 *  - 'ble:<id>': módulo Bluetooth LE
 */
export type LinkKey = string

/**
 * Ganchos de la apertura de un transporte de hardware (los pasa link.connect).
 * El selector del navegador (requestPort/requestDevice) va siempre antes que todo
 * esto: el permiso del clic dura poco.
 */
export interface OpenHooks {
  /**
   * Se espera justo antes de abrir (port.open / gatt.connect): después del selector,
   * o de inmediato con un dispositivo ya autorizado. Sirve para que otras pestañas
   * suelten el mismo dispositivo (`key`).
   */
  beforeOpen?: (key: LinkKey) => Promise<void>
  /**
   * Progreso para la UI ("No respondió. Intento 2 de 3…"). `detail` es el texto
   * del navegador del intento que falló (solo para la consola).
   */
  onProgress?: (text: string, detail?: string) => void
  /** Cancela la apertura (el usuario cerró el diálogo): no queda nada abierto */
  signal?: AbortSignal
  /** Dato técnico de la apertura, en orden (dispositivo elegido, servicios BLE…) para el diagnóstico */
  onDiagnostic?: (line: string) => void
}

export interface Transport {
  readonly kind: TransportKind
  /** Nombre legible del dispositivo conectado */
  readonly label: string
  /** Huella del dispositivo (hardware), una vez elegido */
  readonly linkKey?: LinkKey
  /** true mientras se cierra (por el usuario o porque se perdió el enlace) */
  readonly closing?: boolean
  /**
   * false si el módulo solo envía datos (BLE sin característica de escritura):
   * los comandos no llegan. undefined = sí acepta.
   */
  readonly canWrite?: boolean
  /** Avisos para el usuario tras conectar (p. ej. "no confirmó las notificaciones") */
  readonly notices?: readonly string[]
  /**
   * Datos técnicos de la apertura para "Copiar diagnóstico" (dispositivo elegido,
   * getInfo del puerto, servicios BLE). Se conservan aunque connect() falle; cada
   * línea también va a OpenHooks.onDiagnostic en cuanto se sabe.
   */
  readonly diagnostics?: readonly string[]
  connect(): Promise<void>
  /** Cierra; si ya se está cerrando, espera a que termine */
  disconnect(): Promise<void>
  write(text: string): Promise<void>
}

/** Causa de un fallo de conexión, para elegir el mensaje y la ayuda en la UI */
export type TransportErrorCode =
  | 'cancelled' // el usuario cerró el selector (o la lista salió vacía)
  | 'aborted' // el usuario canceló mientras se abría (cerró el diálogo)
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
  /**
   * Lo mismo que `hint`, separado en pasos (de la causa más común a la menos);
   * el diálogo los muestra como lista
   */
  readonly steps?: readonly string[]
  /**
   * El puerto que no abrió es un enlace Bluetooth (RFCOMM, o el puerto del
   * sistema como cu.BT04-A en Mac), no un cable USB: el diálogo ofrece Bluetooth LE
   */
  readonly bluetoothPort?: boolean

  constructor(
    message: string,
    code: TransportErrorCode = 'unknown',
    hint?: string,
    detail?: string,
    steps?: readonly string[],
    extra: { bluetoothPort?: boolean } = {},
  ) {
    super(message)
    this.name = 'TransportError'
    this.code = code
    this.hint = hint ?? steps?.join(' ')
    this.detail = detail
    this.steps = steps
    if (extra.bluetoothPort) this.bluetoothPort = true
  }
}
