import { useLiveSample } from '../../hooks/useLive'
import { POS_MAX, SENSOR_COUNT, SENSOR_NAMES } from '../../lib/protocol/frames'
import { Badge } from '../layout/Controls'
import { fmtNum } from './chartKit'
import { SERIES_COLOR } from './palette'

/** Error de la línea (pos − 3500) y su lugar en la regleta D8…D1. */
export function LinePositionGauge() {
  const t = useLiveSample()
  const lost = t?.state === 'LOST' || t?.state === 'HALT'
  const err = t?.err
  const side = err === undefined ? '' : Math.abs(err) < 150 ? 'centrada' : err < 0 ? 'a la izquierda' : 'a la derecha'
  return (
    <div className="flex h-full min-h-0 flex-col justify-center gap-3">
      <div className="flex items-baseline gap-2">
        <span className={`num text-[28px] leading-8 font-semibold ${t ? 'text-fg' : 'text-fg-3'}`}>
          {err === undefined ? '—' : fmtNum(err)}
        </span>
        <span className="text-[12px] text-fg-3">pos.</span>
        <span className="ml-auto">
          {lost ? (
            <Badge tone="warn" dot>
              Línea perdida
            </Badge>
          ) : (
            <span className="text-[12px] text-fg-2">{side ? `Línea ${side}` : ''}</span>
          )}
        </span>
      </div>
      <div>
        <div className="relative h-5 rounded-[3px] border border-border bg-surface-2">
          {Array.from({ length: SENSOR_COUNT }, (_, i) => (
            <div key={i} className="absolute top-1 bottom-1 w-px bg-border-strong" style={{ left: `${(i / (SENSOR_COUNT - 1)) * 100}%` }} />
          ))}
          <div className="absolute -top-px -bottom-px left-1/2 w-px bg-fg-3" />
          {t && (
            <div
              className="absolute -top-0.5 -bottom-0.5 w-[3px] -translate-x-1/2 rounded-[1px]"
              style={{ left: `${(t.pos / POS_MAX) * 100}%`, background: lost ? 'var(--color-warn)' : SERIES_COLOR.error }}
            />
          )}
        </div>
        {/* D8 y D1 se alinean a los extremos para no salirse de la pista; si la
            pista es angosta solo quedan los extremos y los dos centrales */}
        <div className="@container relative mt-1 h-4" aria-hidden>
          {SENSOR_NAMES.map((n, i) => {
            const edge = i === 0 ? 'translate-x-0' : i === SENSOR_COUNT - 1 ? '-translate-x-full' : '-translate-x-1/2'
            const inner = i === 1 || i === 2 || i === 5 || i === 6
            return (
              <span
                key={n}
                className={`absolute ${edge} text-[11px] leading-4 text-fg-3 ${inner ? '@max-[230px]:hidden' : ''}`}
                style={{ left: `${(i / (SENSOR_COUNT - 1)) * 100}%` }}
              >
                {n}
              </span>
            )
          })}
        </div>
      </div>
    </div>
  )
}
