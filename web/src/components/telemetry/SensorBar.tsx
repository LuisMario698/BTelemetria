import { useTelemetry } from '../../hooks/useTelemetry'
import { SENSOR_COUNT, SENSOR_NAMES } from '../../lib/protocol/frames'

/**
 * Barras de los 8 sensores de izquierda (D8) a derecha (D1) con la lectura cruda
 * del ADC (0-1023, negro = alto). La línea punteada es la "mitad" que usa la v21
 * para decidir qué sensor ve negro.
 */
export function SensorBar({ height = 110 }: { height?: number }) {
  const t = useTelemetry(30)
  const values = t?.sensors ?? new Array(SENSOR_COUNT).fill(0)
  const min = Math.min(...values)
  const mid = t ? min + t.contrast / 2 : null
  return (
    <div>
      <div className="relative flex items-end gap-1.5" style={{ height }}>
        {values.map((v, i) => {
          const pct = Math.max(0, Math.min(1, v / 1023))
          const dark = mid !== null && v > mid && t!.contrast > 60
          return (
            <div key={i} className="relative flex h-full flex-1 items-end overflow-hidden rounded-md bg-white/[0.04]">
              <div
                className="w-full rounded-md transition-[height] duration-75"
                style={{
                  height: `${pct * 100}%`,
                  background: dark
                    ? 'linear-gradient(180deg, #7ee8fa, #22d3ee)'
                    : 'linear-gradient(180deg, rgba(147,161,181,0.55), rgba(147,161,181,0.2))',
                  boxShadow: dark ? `0 0 ${14 * pct}px rgba(34,211,238,${pct * 0.8})` : undefined,
                }}
              />
            </div>
          )
        })}
        {mid !== null && (
          <div
            className="pointer-events-none absolute inset-x-0 border-t border-dashed border-gold/70"
            style={{ bottom: `${(mid / 1023) * 100}%` }}
            title="Mitad entre el más blanco y el más oscuro"
          />
        )}
      </div>
      <div className="mt-1.5 flex gap-1.5">
        {values.map((v, i) => (
          <div key={i} className="flex-1 text-center">
            <div className="num text-[10px] text-ink-300">{v}</div>
            <div className="text-[9px] text-ink-400">{SENSOR_NAMES[i]}</div>
          </div>
        ))}
      </div>
      <div className="mt-2 flex justify-between text-[10px] text-ink-400">
        <span>
          contraste <span className="num text-ink-100">{t?.contrast ?? 0}</span>
        </span>
        <span>
          <span className="mr-1 inline-block w-3 border-t border-dashed border-gold/70 align-middle" />
          mitad
        </span>
      </div>
    </div>
  )
}
