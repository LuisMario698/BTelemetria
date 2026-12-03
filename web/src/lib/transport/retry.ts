import { TransportError } from './Transport'

/**
 * Esperas y cancelación para abrir un transporte con reintentos.
 * Las esperas se cortan en cuanto el usuario cancela (AbortSignal).
 */

/** Esperas entre intentos de port.open() en Bluetooth clásico: 3 intentos en total */
export const SERIAL_OPEN_RETRY_DELAYS_MS: readonly number[] = [1500, 2500]

/** Espera antes del único reintento de gatt.connect() en Bluetooth LE */
export const BLE_CONNECT_RETRY_DELAYS_MS: readonly number[] = [1500]

/**
 * Variación al azar (±) de las esperas por defecto: dos pestañas que conectan a
 * la vez no reintentan en el mismo instante
 */
export const RETRY_JITTER_MS = 300

/**
 * Tope de tiempo para reintentar port.open(): no se empieza otro intento si
 * llegaría después de esto (contado desde el primero). Con el carrito apagado o
 * lejos cada intento tarda unos 5 s en fallar (macOS espera el page timeout de
 * Bluetooth): así el error llega en ~12 s y no en ~20 s. Los fallos rápidos
 * (el módulo aún soltaba el enlace anterior) sí tienen sus 3 intentos.
 */
export const OPEN_RETRY_BUDGET_MS = 8000

/** Texto de progreso de un reintento: `attempt` es el número del intento que empieza */
export function retryText(attempt: number, total: number): string {
  return `No respondió. Intento ${attempt} de ${total}…`
}

/** `ms` ± `spread` al azar (nunca negativo) */
export function jitter(ms: number, spread = RETRY_JITTER_MS): number {
  if (spread <= 0) return ms
  return Math.max(0, Math.round(ms + (Math.random() * 2 - 1) * spread))
}

export function cancelledError(): TransportError {
  return new TransportError('Se canceló la conexión.', 'aborted')
}

export function throwIfAborted(signal?: AbortSignal) {
  if (signal?.aborted) throw cancelledError()
}

/**
 * Resuelve con `p`, o rechaza con "Se canceló la conexión." si `signal` se
 * cancela antes. `p` sigue su curso: quien llama decide qué hacer con él.
 */
export function untilAborted<T>(p: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return p
  if (signal.aborted) return Promise.reject(cancelledError())
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(cancelledError())
    signal.addEventListener('abort', onAbort, { once: true })
    p.then(
      (v) => {
        signal.removeEventListener('abort', onAbort)
        resolve(v)
      },
      (e: unknown) => {
        signal.removeEventListener('abort', onAbort)
        reject(e)
      },
    )
  })
}

/** Espera `ms`; si se cancela antes, rechaza con "Se canceló la conexión." */
export function wait(ms: number, signal?: AbortSignal): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const p = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, ms)
  })
  return untilAborted(p, signal).finally(() => clearTimeout(timer))
}
