import { APP_URL, type OsName } from '../env'
import { TransportError } from './Transport'

/**
 * Traduce las DOMException de Web Serial y Web Bluetooth a TransportError con
 * un mensaje en español y una pista según el sistema operativo.
 * Los textos originales de Chromium se comprobaron en Chrome 158.
 */

interface ErrLike {
  name: string
  message: string
}

function asErr(err: unknown): ErrLike {
  if (err && typeof err === 'object') {
    const e = err as { name?: unknown; message?: unknown }
    return { name: typeof e.name === 'string' ? e.name : 'Error', message: typeof e.message === 'string' ? e.message : String(err) }
  }
  return { name: 'Error', message: String(err) }
}

export function errorText(err: unknown): string {
  const e = asErr(err)
  return e.name && e.name !== 'Error' ? `${e.name}: ${e.message}` : e.message
}

/**
 * Mensaje en español cuando se cae una conexión ya abierta (lectura fatal de
 * Web Serial). El texto de Chrome ("The device has been lost.") va a `detail`.
 */
export function lostConnectionText(err: unknown, kind: 'bluetooth' | 'serial'): { reason: string; detail: string } {
  const e = asErr(err)
  const detail = errorText(err)
  if (e.name === 'NetworkError' || /lost|disconnect/i.test(e.message)) {
    return {
      reason:
        kind === 'bluetooth'
          ? 'Se perdió la conexión Bluetooth con el carrito. ¿Se apagó o se alejó?'
          : 'Se perdió la conexión con el carrito. ¿Se desconectó el cable o se apagó?',
      detail,
    }
  }
  return { reason: 'Se perdió la conexión con el carrito por un error de lectura del puerto.', detail }
}

const IFRAME_HINT = `Ábrela en su propia pestaña: ${APP_URL}`
const GESTURE_HINT = 'Vuelve a presionar el botón; el navegador solo abre la lista justo después de un clic.'

function pairHint(os: OsName): string {
  switch (os) {
    case 'mac':
      return 'Si la lista salió vacía: empareja el HC-05 en Ajustes del Sistema → Bluetooth y da permiso de Bluetooth al navegador en Privacidad y seguridad → Bluetooth (luego ciérralo con ⌘Q y ábrelo).'
    case 'windows':
      return 'Si la lista salió vacía: empareja el HC-05 en Configuración → Bluetooth y dispositivos (en Windows 11, detección "Avanzado").'
    case 'android':
      return 'Si la lista salió vacía: empareja el HC-05 en Ajustes → Bluetooth (PIN 1234).'
    default:
      return 'Si la lista salió vacía: empareja el HC-05 en los ajustes de Bluetooth del sistema (PIN 1234).'
  }
}

function commonRequestError(e: ErrLike): TransportError | null {
  if (e.name === 'SecurityError' || e.name === 'NotAllowedError') {
    if (/permissions? policy|feature policy/i.test(e.message)) {
      return new TransportError('El navegador bloqueó el acceso porque la página está dentro de otra.', 'blocked-policy', IFRAME_HINT)
    }
    if (/gesture/i.test(e.message)) {
      return new TransportError('El navegador pidió un clic directo para abrir la lista.', 'gesture', GESTURE_HINT)
    }
    return new TransportError('El navegador negó el acceso.', 'denied', 'Revisa los permisos del sitio (candado junto a la dirección) y que la página esté en https://.')
  }
  return null
}

export type SerialPickMode = 'bluetooth' | 'any'

/** Fallo de navigator.serial.requestPort() */
export function mapSerialRequestError(err: unknown, os: OsName, mode: SerialPickMode): TransportError {
  const e = asErr(err)
  if (e.name === 'NotFoundError') {
    return new TransportError(
      'No se eligió ningún dispositivo.',
      'cancelled',
      mode === 'bluetooth'
        ? pairHint(os)
        : 'Si no aparece ningún puerto: usa un cable USB de datos, o empareja el HC-05 para que el sistema cree su puerto.',
    )
  }
  const common = commonRequestError(e)
  if (common) return common
  if (e.name === 'TypeError') {
    return new TransportError(
      'Este navegador no acepta la conexión Bluetooth directa de Web Serial.',
      'unsupported',
      'Usa "Puerto serie" con el puerto Bluetooth del sistema, o abre la página en Chrome o Edge 117+.',
    )
  }
  return new TransportError(
    'El navegador no pudo abrir la lista de puertos.',
    'unknown',
    'Vuelve a intentar; si se repite, recarga la página.',
    errorText(err),
  )
}

/** Fallo de port.open() */
export function mapSerialOpenError(err: unknown, os: OsName, kind: 'bluetooth' | 'serial'): TransportError {
  const e = asErr(err)
  if (e.name === 'InvalidStateError') {
    return new TransportError(
      'El puerto ya está abierto.',
      'busy',
      'Ciérralo en la otra pestaña o programa (Monitor Serie del IDE de Arduino) y vuelve a intentar.',
    )
  }
  const btHint =
    os === 'mac'
      ? 'Revisa que el carrito esté encendido y cerca, y que el HC-05 no esté conectado a otro equipo. Si sigue fallando, en Ajustes del Sistema → Bluetooth olvida el HC-05 y vuelve a emparejarlo.'
      : 'Revisa que el carrito esté encendido y cerca, y que el HC-05 no esté conectado a otro equipo (celular). Si sigue fallando, quita el HC-05 de los dispositivos y vuelve a emparejarlo.'
  if (kind === 'bluetooth') {
    return new TransportError('El HC-05 no respondió al abrir la conexión.', 'open-failed', btHint, errorText(err))
  }
  const serialHint =
    os === 'windows'
      ? 'Puede que otro programa tenga el puerto (Monitor Serie del IDE de Arduino, otra pestaña). Si es Bluetooth, elige el COM saliente y revisa que el carrito esté encendido.'
      : os === 'mac'
        ? 'Puede que otro programa tenga el puerto ("Resource busy"): cierra el Monitor Serie del IDE de Arduino. Si es cu.HC-05, revisa que el carrito esté encendido.'
        : os === 'linux'
          ? 'Puede que otro programa tenga el puerto, o que tu usuario no esté en el grupo dialout.'
          : 'Puede que otro programa tenga el puerto (Monitor Serie del IDE de Arduino).'
  return new TransportError('No se pudo abrir el puerto.', 'open-failed', serialHint, errorText(err))
}

/** Fallo de Web Bluetooth (requestDevice, gatt.connect, servicios) */
export function mapBleError(err: unknown, os: OsName, stage: 'request' | 'connect'): TransportError {
  const e = asErr(err)
  const msg = e.message
  if (/globally disabled/i.test(msg)) {
    return new TransportError(
      'Web Bluetooth está desactivado en este navegador.',
      'brave-disabled',
      'En Brave actívalo en brave://flags ("Web Bluetooth API") y reinicia el navegador, o usa Chrome o Edge.',
    )
  }
  if (/adapter not available|low energy not available/i.test(msg)) {
    return new TransportError(
      'El Bluetooth de la computadora no está disponible.',
      'adapter-off',
      os === 'mac'
        ? 'Enciende el Bluetooth y da permiso al navegador en Ajustes del Sistema → Privacidad y seguridad → Bluetooth; luego ciérralo con ⌘Q y ábrelo.'
        : 'Enciende el Bluetooth de la computadora. Si no tiene, usa un adaptador USB Bluetooth 4.0 o más nuevo.',
    )
  }
  if (/denied|blocked|disabled/i.test(msg) && e.name !== 'SecurityError') {
    return new TransportError(
      'El permiso de Bluetooth está bloqueado.',
      'denied',
      os === 'mac'
        ? 'Permite Bluetooth en el candado junto a la dirección y en Ajustes del Sistema → Privacidad y seguridad → Bluetooth.'
        : 'Permite Bluetooth en el candado junto a la dirección (configuración del sitio).',
    )
  }
  if (e.name === 'NotFoundError') {
    if (stage === 'request') {
      return new TransportError(
        'No se eligió ningún dispositivo.',
        'cancelled',
        'Los módulos BLE no se emparejan: aparecen directo en la lista con nombres como HMSoft, BT05, MLT-BT05, CC41-A, AT-09 o JDY-08.',
      )
    }
    return new TransportError(
      'El dispositivo no tiene un servicio UART conocido.',
      'no-service',
      'Elige el módulo del carrito. Si es un HC-05 o HC-06, es Bluetooth clásico: usa esa opción.',
    )
  }
  const common = commonRequestError(e)
  if (common) return common
  if (e.name === 'NetworkError' || e.name === 'AbortError' || e.name === 'TimeoutError') {
    return new TransportError(
      'El módulo Bluetooth LE no respondió.',
      'open-failed',
      'Revisa que el carrito esté encendido y cerca, y que el módulo no esté conectado a otro equipo (celular o LightBlue).',
      errorText(err),
    )
  }
  if (e.name === 'TypeError') {
    return new TransportError(
      'Este navegador rechazó la solicitud de Bluetooth LE.',
      'unsupported',
      'Usa Chrome o Edge actualizados en Mac, Windows, Android o ChromeOS.',
      errorText(err),
    )
  }
  return new TransportError(
    'Falló la conexión Bluetooth LE.',
    'unknown',
    'Revisa que el carrito esté encendido y cerca, y vuelve a intentar.',
    errorText(err),
  )
}
