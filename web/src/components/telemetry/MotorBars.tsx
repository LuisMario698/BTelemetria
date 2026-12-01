import { useTelemetry } from '../../hooks/useTelemetry'

/** PWM de cada motor (-255..255) y salida del PID. */
export function MotorBars() {
  const t = useTelemetry(30)
  return (
    <div className="grid grid-cols-[1fr_1fr_1.1fr] gap-3">
      <Bar label="Motor L" value={t?.pwmL ?? 0} />
      <Bar label="Motor R" value={t?.pwmR ?? 0} />
      <div className="flex flex-col justify-center gap-2">
        <div>
          <div className="label">Salida PID</div>
          <div className="num text-xl font-bold text-gold">{t?.pid ?? 0}</div>
        </div>
        <div>
          <div className="label">Velocidad est.</div>
          <div className="num text-sm text-ink-100">
            {t ? (((t.pwmL + t.pwmR) / 2 / 255) * 1.6).toFixed(2) : '0.00'} <span className="text-ink-400">m/s</span>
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
            background: positive
              ? 'linear-gradient(180deg, #7ee8fa, #22d3ee)'
              : 'linear-gradient(180deg, #e53935, #ff6b5e)',
            boxShadow: `0 0 12px ${positive ? 'rgba(34,211,238,.5)' : 'rgba(229,57,53,.6)'}`,
          }}
        />
      </div>
      <div className="num mt-1 text-sm font-semibold">{value}</div>
      <div className="label">{label}</div>
    </div>
  )
}
