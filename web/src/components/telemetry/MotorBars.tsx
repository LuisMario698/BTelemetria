import { useTelemetry } from '../../hooks/useTelemetry'

/** PWM de cada motor, corrección PD y velocidad base actual. */
export function MotorBars() {
  const t = useTelemetry(30)
  return (
    <div className="grid grid-cols-[1fr_1fr_1.15fr] gap-3">
      <Bar label="Rueda izq" value={t?.pwmL ?? 0} />
      <Bar label="Rueda der" value={t?.pwmR ?? 0} />
      <div className="flex flex-col justify-center gap-2">
        <div>
          <div className="label">Corrección PD</div>
          <div className="num text-xl font-bold text-gold">{t?.corr ?? 0}</div>
        </div>
        <div>
          <div className="label">Vel. base</div>
          <div className="num text-sm text-ink-100">
            {t?.vel ?? 0} <span className="text-ink-400">/ 255</span>
          </div>
          <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-white/[0.06]">
            <div className="h-full rounded-full bg-ok transition-all duration-100" style={{ width: `${((t?.vel ?? 0) / 255) * 100}%` }} />
          </div>
        </div>
      </div>
    </div>
  )
}

function Bar({ label, value }: { label: string; value: number }) {
  const pct = Math.max(-1, Math.min(1, value / 255))
  const positive = pct >= 0
  return (
    <div className="flex flex-col items-center">
      <div className="relative h-24 w-full overflow-hidden rounded-lg bg-white/[0.04]">
        <div className="absolute inset-x-0 top-1/2 h-px bg-white/15" />
        <div
          className="absolute inset-x-1.5 rounded transition-all duration-75"
          style={{
            top: positive ? `${50 - pct * 50}%` : '50%',
            height: `${Math.abs(pct) * 50}%`,
            background: positive ? 'linear-gradient(180deg, #7ee8fa, #22d3ee)' : 'linear-gradient(180deg, #e53935, #ff6b5e)',
            boxShadow: `0 0 12px ${positive ? 'rgba(34,211,238,.5)' : 'rgba(229,57,53,.6)'}`,
          }}
        />
      </div>
      <div className="num mt-1 text-sm font-semibold">{value}</div>
      <div className="label">{label}</div>
    </div>
  )
}
