import { useLiveSample } from '../../hooks/useLive'
import { SENSOR_COUNT, SENSOR_NAMES } from '../../lib/protocol/frames'

/**
 * Barras de los 8 sensores, de izquierda (D8) a derecha (D1), con la lectura
 * cruda del ADC (0–1023, negro = alto). La línea punteada es el umbral que usa
 * la v21 (la mitad entre el más blanco y el más oscuro): las barras que lo
 * pasan son las que ven la línea. Sin transición: la barra sigue cada lectura
 * sin retraso (una transición de 75 ms se reiniciaba con cada trama).
 */
export function SensorBar({ className = '' }: { className?: string }) {
  const t = useLiveSample()
  const values = t?.sensors
  const min = values ? Math.min(...values) : 0
  const mid = t ? min + t.contrast / 2 : null
  return (
    <div className={`flex h-full min-h-0 flex-col ${className}`}>
      <div className="relative flex min-h-0 flex-1 items-end gap-1.5" role="img" aria-label={sensorAria(values)}>
        {Array.from({ length: SENSOR_COUNT }, (_, i) => {
          const v = values?.[i]
          const pct = v === undefined ? 0 : Math.max(0, Math.min(1, v / 1023))
          const dark = v !== undefined && mid !== null && v > mid && t!.contrast > 60
          return (
            <div key={i} className="relative flex h-full flex-1 items-end overflow-hidden rounded-[3px] bg-surface-2">
              <div
                className={`w-full rounded-t-[2px] ${dark ? 'bg-fg' : 'bg-fg-3'}`}
                style={{ height: `${pct * 100}%` }}
              />
            </div>
          )
        })}
        {mid !== null && (
          <div
            className="pointer-events-none absolute inset-x-0 border-t border-dashed border-fg-2"
            style={{ bottom: `${(mid / 1023) * 100}%` }}
          />
        )}
      </div>
      <div className="mt-1 flex shrink-0 gap-1.5" aria-hidden>
        {Array.from({ length: SENSOR_COUNT }, (_, i) => (
          <div key={i} className="flex-1 text-center leading-tight">
            <div className={`num text-[11px] ${values ? 'text-fg-2' : 'text-fg-3'}`}>{values ? values[i] : '—'}</div>
            <div className="text-[11px] text-fg-3">{SENSOR_NAMES[i]}</div>
          </div>
        ))}
      </div>
    </div>
  )
}

function sensorAria(values: number[] | undefined) {
  if (!values) return 'Sensores sin datos'
  return `Sensores: ${values.map((v, i) => `${SENSOR_NAMES[i]} ${v}`).join(', ')}`
}

/** Contraste actual y clave del umbral (para el encabezado del panel). */
export function SensorMeta() {
  const t = useLiveSample()
  return (
    <div className="flex items-center gap-3 text-[12px] text-fg-2">
      <span className="flex items-center gap-1.5 max-xl:hidden">
        <span aria-hidden className="inline-block w-3 border-t border-dashed border-fg-2" />
        umbral
      </span>
      <span>
        contraste <span className={`num ${t ? 'text-fg' : 'text-fg-3'}`}>{t ? t.contrast : '—'}</span>
      </span>
    </div>
  )
}
