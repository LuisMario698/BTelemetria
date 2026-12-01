import { useAppStore } from '../store/useAppStore'
import { useTelemetry } from './useTelemetry'

/**
 * De dónde vienen los datos que se muestran:
 * - live: conectado al carrito (o al simulador)
 * - replay: reproduciendo una grabación
 * - off: sin conexión; lo que quede en telemetryStore es de la última sesión
 */
export type LiveMode = 'live' | 'replay' | 'off'

export function useLiveMode(): LiveMode {
  return useAppStore((s) => (s.replay ? 'replay' : s.status === 'connected' ? 'live' : 'off'))
}

/** Última muestra solo si está vigente (conectado o en replay); si no, null. Ritmo común: DISPLAY_FPS. */
export function useLiveSample() {
  const mode = useLiveMode()
  const t = useTelemetry()
  return mode === 'off' ? null : t
}
