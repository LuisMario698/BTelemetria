import { useLiveSample } from '../../hooks/useLive'
import { fmtNum } from './chartKit'
import { SERIES_COLOR } from './palette'

/**
 * PWM de cada rueda (−255 a 255, desde el centro), con la velocidad base como
 * marca punteada en la barra (explicada en su tooltip); abajo, la corrección
 * PD y la velocidad base. Sin transiciones: un instrumento no se retrasa.
 */
export function MotorBars() {
  const t = useLiveSample()
  return (
    <div className="flex h-full min-h-0 flex-col gap-3">
      <div className="space-y-2">
        <Bar label="Izq" value={t?.pwmL} base={t?.vel} color={SERIES_COLOR.left} />
        <Bar label="Der" value={t?.pwmR} base={t?.vel} color={SERIES_COLOR.right} />
      </div>
      <dl className="grid grid-cols-2 gap-3 text-[12px]">
        <div>
          <dt className="text-fg-2">Corrección PD</dt>
          <dd className={`num text-[16px] leading-5 ${t ? 'text-fg' : 'text-fg-3'}`}>{t ? fmtNum(t.corr) : '—'}</dd>
        </div>
        <div>
          <dt className="text-fg-2">Vel. base</dt>
          <dd className={`num text-[16px] leading-5 ${t ? 'text-fg' : 'text-fg-3'}`}>{t ? t.vel : '—'}</dd>
        </div>
      </dl>
    </div>
  )
}

function Bar({ label, value, base, color }: { label: string; value?: number; base?: number; color: string }) {
  const pct = value === undefined ? 0 : Math.max(-1, Math.min(1, value / 255))
  return (
    <div className="flex items-center gap-2">
      <span className="w-7 shrink-0 text-[12px] text-fg-2">{label}</span>
      <div
        className="relative h-3.5 flex-1 rounded-[3px] border border-border bg-surface-2"
        title="PWM de la rueda. La marca punteada es la velocidad base."
        role="meter"
        aria-label={`Rueda ${label === 'Izq' ? 'izquierda' : 'derecha'}`}
        aria-valuemin={-255}
        aria-valuemax={255}
        aria-valuenow={value ?? 0}
      >
        {value !== undefined && (
          <div
            className="absolute top-0 bottom-0"
            style={{
              left: pct >= 0 ? '50%' : `${50 + pct * 50}%`,
              width: `${Math.abs(pct) * 50}%`,
              background: color,
            }}
          />
        )}
        <div className="absolute -top-px -bottom-px left-1/2 w-px bg-fg-3" />
        {base !== undefined && base > 0 && (
          <div
            className="absolute -top-0.5 -bottom-0.5 border-l border-dashed border-fg-2"
            style={{ left: `${50 + Math.min(1, base / 255) * 50}%` }}
          />
        )}
      </div>
      <span className={`num w-10 shrink-0 text-right text-[13px] ${value === undefined ? 'text-fg-3' : 'text-fg'}`}>
        {value === undefined ? '—' : fmtNum(value)}
      </span>
    </div>
  )
}
