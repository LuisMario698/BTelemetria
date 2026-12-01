import { useTelemetry } from '../../hooks/useTelemetry'
import { POS_CENTER, POS_MAX } from '../../lib/protocol/frames'

/** Posición de la línea respecto al centro de la regleta. */
export function LinePositionGauge() {
  const t = useTelemetry(30)
  const pos = t?.pos ?? POS_CENTER
  const err = t?.err ?? 0
  const pct = (pos / POS_MAX) * 100
  const lost = t?.state === 'LOST'
  return (
    <div>
      <div className="flex items-baseline justify-between">
        <span className="label">Error de línea</span>
        <span className={`num text-2xl font-bold ${Math.abs(err) > 2500 ? 'text-pcb-soft' : 'text-ink-100'}`}>
          {err > 0 ? '+' : ''}
          {err}
        </span>
      </div>
      <div className="relative mt-2 h-8 rounded-lg bg-white/[0.04]">
        {/* marcas */}
        {Array.from({ length: 8 }, (_, i) => (
          <div key={i} className="absolute top-1 bottom-1 w-px bg-white/10" style={{ left: `${(i / 7) * 100}%` }} />
        ))}
        <div className="absolute top-0 bottom-0 left-1/2 w-0.5 -translate-x-1/2 bg-pcb/70" />
        <div
          className={`absolute top-1/2 h-6 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full transition-[left] duration-75 ${
            lost ? 'bg-warn shadow-[0_0_14px_rgba(251,191,36,0.9)]' : 'bg-tele shadow-[0_0_14px_rgba(34,211,238,0.9)]'
          }`}
          style={{ left: `${pct}%` }}
        />
      </div>
      <div className="mt-1 flex justify-between text-[10px] text-ink-400">
        <span>← izquierda</span>
        <span className="num">pos {pos}</span>
        <span>derecha →</span>
      </div>
    </div>
  )
}
