import { batteryPercent } from '../../lib/format'
import { useAppStore } from '../../store/useAppStore'
import { Tip } from '../layout/Tooltip'

/** Voltaje de la LiPo 2S. Muestra "— V" mientras no haya medición. */
export function BatteryPill() {
  const vbat = useAppStore((s) => s.vbat)
  const connected = useAppStore((s) => s.status === 'connected' || !!s.replay)
  const has = connected && vbat > 0
  const pct = has ? batteryPercent(vbat) : 0
  const tone = !has ? 'text-fg-3' : pct <= 20 ? 'text-bad' : pct <= 45 ? 'text-warn' : 'text-fg'
  return (
    <Tip content={has ? `Batería LiPo 2S: ${Math.round(pct)} %` : 'Batería LiPo 2S: sin medición'} side="bottom">
      <span className="flex h-8 items-center gap-1.5" tabIndex={0} aria-label={has ? `Batería ${(vbat / 1000).toFixed(2)} voltios` : 'Batería sin medición'}>
        <span aria-hidden className="relative inline-flex h-3 w-6 items-center rounded-[2px] border border-fg-3 p-px">
          {has && <span className={`h-full rounded-[1px] ${pct <= 20 ? 'bg-bad' : pct <= 45 ? 'bg-warn' : 'bg-fg-2'}`} style={{ width: `${pct}%` }} />}
          <span className="absolute top-1/2 -right-[3px] h-1.5 w-[2px] -translate-y-1/2 rounded-r-[1px] bg-fg-3" />
        </span>
        <span className={`num w-[6ch] text-[12px] ${tone}`}>{has ? `${(vbat / 1000).toFixed(2)} V` : '— V'}</span>
      </span>
    </Tip>
  )
}
