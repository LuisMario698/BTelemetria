import { fmtMs } from '../../lib/format'
import { markLap } from '../../lib/link'
import { useAppStore } from '../../store/useAppStore'
import { useTicker } from '../../hooks/useTelemetry'
import { Button } from '../layout/Button'
import { IconFlag } from '../layout/Icons'
import { TiltCard } from '../layout/TiltCard'

export function LapTimer() {
  const runStartedAt = useAppStore((s) => s.runStartedAt)
  const laps = useAppStore((s) => s.laps)
  const set = useAppStore((s) => s.set)
  useTicker(50, runStartedAt !== null)
  const elapsed = runStartedAt ? performance.now() - runStartedAt : 0
  const best = laps.length ? Math.min(...laps.map((l) => l.ms)) : null

  return (
    <TiltCard
      title="Cronómetro"
      subtitle="Tiempo en RUN · L = marcar vuelta"
      tilt={3}
      actions={
        laps.length > 0 && (
          <button type="button" className="text-[11px] text-ink-400 hover:text-ink-100" onClick={() => set({ laps: [] })}>
            Limpiar
          </button>
        )
      }
    >
      <div className="flex items-end justify-between">
        <div className={`num text-3xl font-bold ${runStartedAt ? 'text-ok' : 'text-ink-300'}`}>{fmtMs(elapsed)}</div>
        <Button size="sm" disabled={!runStartedAt} onClick={markLap} icon={<IconFlag width={13} />}>
          Vuelta
        </Button>
      </div>
      {laps.length > 0 && (
        <ol className="scroll-thin mt-3 max-h-28 space-y-1 overflow-y-auto pr-1">
          {[...laps].reverse().map((l) => (
            <li key={l.index} className="flex items-center justify-between rounded-md bg-white/[0.03] px-2 py-1 text-xs">
              <span className="text-ink-400">
                Vuelta {l.index} {l.source === 'auto' && <span className="text-[10px] text-tele">auto</span>}
              </span>
              <span className={`num ${l.ms === best ? 'font-bold text-gold' : ''}`}>{fmtMs(l.ms)}</span>
            </li>
          ))}
        </ol>
      )}
    </TiltCard>
  )
}
