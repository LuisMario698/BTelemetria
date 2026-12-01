import { useTelemetry } from '../../hooks/useTelemetry'
import { SENSOR_COUNT } from '../../lib/protocol/frames'

/** Barras verticales de los 8 sensores (0 = izquierda), con brillo según la lectura. */
export function SensorBar({ height = 110 }: { height?: number }) {
  const t = useTelemetry(30)
  const values = t?.sensors ?? new Array(SENSOR_COUNT).fill(0)
  return (
    <div>
      <div className="flex items-end gap-1.5" style={{ height }}>
        {values.map((v, i) => {
          const pct = Math.max(0, Math.min(1, v / 1000))
          return (
            <div key={i} className="relative flex h-full flex-1 items-end overflow-hidden rounded-md bg-white/[0.04]">
              <div
                className="w-full rounded-md transition-[height] duration-75"
                style={{
                  height: `${pct * 100}%`,
                  background: `linear-gradient(180deg, rgba(126,232,250,${0.5 + pct * 0.5}), rgba(34,211,238,${0.15 + pct * 0.35}))`,
                  boxShadow: pct > 0.5 ? `0 0 ${12 * pct}px rgba(34,211,238,${pct * 0.8})` : undefined,
                }}
              />
            </div>
          )
        })}
      </div>
      <div className="mt-1.5 flex gap-1.5">
        {values.map((v, i) => (
          <div key={i} className="flex-1 text-center">
            <div className="num text-[10px] text-ink-300">{v}</div>
            <div className="text-[9px] text-ink-600">S{i}</div>
          </div>
        ))}
      </div>
    </div>
  )
}
