import { batteryPercent } from '../../lib/format'
import { useAppStore } from '../../store/useAppStore'

export function BatteryPill() {
  const vbat = useAppStore((s) => s.vbat)
  if (!vbat) return null
  const pct = batteryPercent(vbat)
  const color = pct > 50 ? 'bg-ok' : pct > 20 ? 'bg-warn' : 'bg-bad'
  return (
    <div className="flex items-center gap-2 rounded-lg bg-black/25 px-2.5 py-1.5" title="Batería LiPo 2S">
      <div className="relative h-3.5 w-7 rounded-[3px] border border-white/40 p-px">
        <div className={`h-full rounded-[1px] ${color}`} style={{ width: `${pct}%` }} />
        <div className="absolute top-1/2 -right-1 h-1.5 w-0.5 -translate-y-1/2 rounded-r bg-white/40" />
      </div>
      <span className="num text-xs">{(vbat / 1000).toFixed(2)} V</span>
    </div>
  )
}
