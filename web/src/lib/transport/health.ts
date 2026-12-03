import type { OsName } from '../env'
import type { TransportKind } from './Transport'
import { DEFAULT_BAUD } from './WebSerialTransport'

/**
 * Vigilancia después de conectar: si en unos segundos no llega ninguna trama
 * válida, explica las causas probables según el tipo de conexión.
 */

export const NO_DATA_TIMEOUT_MS = 4000
/** Si a esta hora no llegaron ajustes ($P), se vuelve a pedir $GET una vez */
export const GET_RETRY_MS = 800

export interface RxStats {
  /** Caracteres recibidos */
  bytes: number
  /** Tramas válidas */
  valid: number
  /** Líneas que el parser rechazó */
  invalid: number
}

export interface NoDataDiagnosis {
  /** silent: no llega nada · garbage: llegan bytes pero ninguna trama válida */
  kind: 'silent' | 'garbage'
  title: string
  causes: string[]
}

const FIRMWARE = 'El firmware BTelemetria no está cargado en el Nano. La v21 original no manda telemetría: sube firmware/BTelemetria.'
const POWER = 'El carrito está apagado o la LiPo está baja: revisa el switch y el conector XT60.'
const HC05_WIRING =
  'El módulo está mal conectado: TXD del módulo va a RX (D0) del Nano y RXD a TX (D1); revisa que esté bien asentado en el conector GND…Rx de la placa.'
const NANO_RUNNING = 'El Nano no está corriendo el programa o se reinicia: revisa que su LED de encendido esté prendido y que no parpadee el LED L sin parar.'
/** Nombres con que macOS crea el puerto del módulo Bluetooth clásico */
export const MAC_BT_PORTS = 'cu.HC-05 o cu.BT04-A (o cu.HC-05-DevB, cu.HC-05-SPPDev, o el nombre de tu módulo)'

/**
 * Para Bluetooth clásico (RFCOMM) y BLE, este aviso solo sale después de que
 * el navegador abrió el enlace: Chrome resuelve open() de RFCOMM al conectar
 * el socket y BLE después de gatt.connect + startNotifications. El módulo
 * (alimentado por el carrito) está prendido y enlazado, así que "apagado" y
 * "LED parpadeando rápido" no aplican; esas causas quedan para 'serial', donde
 * cu.HC-05 (o cu.BT04-A) o un COM pueden abrir sin enlace.
 */
export function diagnoseNoData(stats: RxStats, kind: TransportKind, os: OsName, baud: number = DEFAULT_BAUD): NoDataDiagnosis | null {
  if (stats.valid > 0 || kind === 'simulator') return null

  if (stats.bytes > 0) {
    const causes: string[] = []
    if (kind === 'serial') {
      causes.push(
        baud === DEFAULT_BAUD
          ? `Si cambiaste SERIAL_BAUD en config.h (p. ej. a 115200), elige esa velocidad aquí; el firmware de fábrica usa ${DEFAULT_BAUD}.`
          : `La velocidad no coincide: elegiste ${baud} baud y el firmware usa ${DEFAULT_BAUD} (SERIAL_BAUD en config.h).`,
      )
      causes.push(
        'Si es el puerto Bluetooth del sistema (cu.HC-05, cu.BT04-A o el COM del módulo), la velocidad que elijas aquí no importa: la del propio módulo (AT+UART en el HC-05, AT+BAUD en HC-06 o BT04-A) no coincide con SERIAL_BAUD.',
      )
    } else if (kind === 'bluetooth') {
      causes.push(
        `La velocidad del módulo no coincide con SERIAL_BAUD de config.h (${DEFAULT_BAUD} de fábrica). Si la cambiaste (AT+UART en el HC-05, AT+BAUD en HC-06 o BT04-A), pon la misma en SERIAL_BAUD y vuelve a subir el código.`,
      )
    } else {
      causes.push(`La velocidad del módulo BLE (AT+BAUD) no coincide con SERIAL_BAUD de config.h (${DEFAULT_BAUD}).`)
    }
    causes.push('El Nano tiene otro programa que imprime texto sin el formato $…*XX.')
    return { kind: 'garbage', title: 'Llegan datos, pero ninguna trama es válida', causes }
  }

  const causes: string[] = []
  if (kind === 'bluetooth') {
    causes.push(FIRMWARE, HC05_WIRING, NANO_RUNNING)
    return { kind: 'silent', title: 'Conectado al módulo Bluetooth, pero no llegan datos', causes }
  }
  if (kind === 'ble') {
    causes.push(FIRMWARE, HC05_WIRING, NANO_RUNNING)
    causes.push(`La velocidad del módulo BLE no coincide con SERIAL_BAUD (${DEFAULT_BAUD}); el HM-10, el AT-09 y el BT04-A vienen a 9600.`)
    causes.push('El módulo manda los datos por otra característica: copia el diagnóstico (Consola → Copiar diagnóstico) y compártelo para agregarlo.')
    return { kind: 'silent', title: 'Conectado al módulo BLE, pero no llegan datos', causes }
  }
  // serial
  if (os === 'windows') {
    causes.push('Si es Bluetooth: elegiste el COM entrante. Usa el saliente (en Más opciones de Bluetooth → Puertos COM, el que dice "Saliente").')
  } else if (os === 'mac') {
    causes.push(`Elegiste otro puerto: usa ${MAC_BT_PORTS}, cu.usbserial… o cu.wchusbserial…; no Bluetooth-Incoming-Port ni debug-console.`)
  }
  causes.push(FIRMWARE)
  causes.push(POWER)
  causes.push(
    'Si es el puerto Bluetooth del sistema: el puerto puede abrir sin enlace. El LED del módulo parpadea rápido mientras no hay enlace y cambia cuando sí lo hay (fijo, o doble parpadeo cada 2 s en el HC-05).',
  )
  return { kind: 'silent', title: 'El puerto abrió, pero no llegan datos', causes }
}
