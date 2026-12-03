import { methodAvailability, type ConnectMethod, type Env } from '../../lib/env'
import type { LastLink } from '../../lib/transport/prefs'
import type { TransportError } from '../../lib/transport/Transport'

/**
 * Qué ofrecer en el aviso de error del diálogo de conexión, según el método que
 * falló. Cada botón es un clic nuevo, así que el selector del navegador
 * (requestDevice/requestPort) se puede abrir en ese mismo clic.
 */

export type HwMethod = Exclude<ConnectMethod, 'simulator'>

export interface ErrorAction {
  /** Método que abre (el diálogo lo lanza como si se presionara "Buscar" en su fila) */
  method: HwMethod
  label: string
  /** La acción recomendada: botón primario */
  primary?: boolean
}

export interface FailedAttempt {
  error: TransportError
  /** Método con el que se intentó */
  kind: ConnectMethod
}

/** Textos de los botones: "Probar con" + el nombre de la fila del método */
export const TRY_LABEL: Record<HwMethod, string> = {
  ble: 'Probar con Bluetooth LE',
  bluetooth: 'Probar con Bluetooth clásico',
  serial: 'Probar con Puerto serie',
}

export function errorActions(f: FailedAttempt, env: Env): ErrorAction[] {
  const { error, kind } = f
  const can = (m: HwMethod) => methodAvailability(env, m).ok
  const mac = env.os === 'mac'
  const out: ErrorAction[] = []
  if (kind === 'bluetooth' && error.code === 'open-failed') {
    // En Mac el RFCOMM de Chrome falla seguido con módulos dobles (BT04-A): BLE va primero
    if (can('ble')) out.push({ method: 'ble', label: TRY_LABEL.ble, primary: mac })
    // El puerto del sistema (cu.BT04-A en Mac, COM saliente en Windows) usa otro camino que RFCOMM
    if (can('serial')) out.push({ method: 'serial', label: TRY_LABEL.serial })
  } else if (kind === 'serial' && error.code === 'open-failed' && mac && error.bluetoothPort && !/busy/i.test(error.detail ?? '')) {
    // cu.BT04-A tampoco abrió: queda Bluetooth LE. Con un cable USB, o un puerto
    // ocupado por otro programa ("Resource busy"), BLE no tiene nada que ver.
    if (can('ble')) out.push({ method: 'ble', label: TRY_LABEL.ble, primary: true })
  } else if (kind === 'ble' && error.code === 'no-service') {
    if (can('bluetooth')) out.push({ method: 'bluetooth', label: TRY_LABEL.bluetooth })
  } else if (kind === 'ble' && error.code === 'open-failed') {
    if (can('ble')) out.push({ method: 'ble', label: 'Buscar de nuevo', primary: true })
    if (can('bluetooth')) out.push({ method: 'bluetooth', label: TRY_LABEL.bluetooth })
  }
  return out
}

/** Errores que no vale la pena diagnosticar (el usuario canceló) */
export function canCopyDiagnostic(error: TransportError): boolean {
  return error.code !== 'cancelled' && error.code !== 'aborted'
}

/** Lo mínimo de un dispositivo autorizado para elegir el botón principal */
export interface RememberedLike {
  id: string
  kind: HwMethod
  /** Ya conectó y es el último usado (ver RememberedDevice.last) */
  last?: boolean
}

/**
 * Cuál es el único botón primario del diálogo (clave del botón):
 *  - null: el aviso de error ya tiene su acción principal.
 *  - Con un error a la vista, nunca un dispositivo autorizado: sería repetir lo
 *    que acaba de fallar. Queda el primer método disponible.
 *  - Sin error: el último dispositivo con el que se conectó ('mem-<id>'); si no
 *    hay, el método que funcionó la última vez (p. ej. 'ble' con un BT04-A en
 *    Mac). Un puerto autorizado que nunca abrió no es primario.
 */
export function primaryKey(o: {
  env: Env
  suggested: readonly ErrorAction[]
  failed: boolean
  remembered: readonly RememberedLike[]
  lastLink: LastLink | null
}): string | null {
  if (o.suggested.some((a) => a.primary)) return null
  const ok = (m: ConnectMethod) => methodAvailability(o.env, m).ok
  const fallback = (['bluetooth', 'serial', 'simulator'] as const).find(ok) ?? 'simulator'
  if (o.failed) return fallback
  const last = o.remembered.find((d) => d.last && ok(d.kind))
  if (last) return `mem-${last.id}`
  if (o.lastLink && ok(o.lastLink.kind)) return o.lastLink.kind
  return fallback
}
