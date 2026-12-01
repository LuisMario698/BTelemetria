import { fmtMs } from '../../lib/format'
import { markLap } from '../../lib/link'
import { useAppStore } from '../../store/useAppStore'
import { useNow } from '../../hooks/useTelemetry'
import { Button } from '../layout/Button'
import { Kbd } from '../layout/Controls'
import { IconFlag } from '../layout/Icons'

const SHOWN = 3

/** Cronómetro de la carrera y últimas vueltas (sección del panel Control). */
export function LapTimer() {
  const liveRun = useAppStore((s) => (s.replay ? null : s.runStartedAt))
  const lastRun = useAppStore((s) => (s.replay ? null : s.lastRunMs))
  const replayPos = useAppStore((s) => s.replay?.position)
  const laps = useAppStore((s) => s.laps)
  const set = useAppStore((s) => s.set)
  const now = useNow(50, liveRun !== null)
  const replaying = replayPos !== undefined
  // En reproducción se muestra el tiempo de la grabación; al parar, el tiempo
  // final se queda (en fg-2) hasta el siguiente Start
  const elapsed = replaying ? replayPos * 1000 : liveRun ? Math.max(0, now - liveRun) : (lastRun ?? 0)
  const active = replaying || liveRun !== null
  const finished = !active && lastRun !== null
  const best = laps.length ? Math.min(...laps.map((l) => l.ms)) : null
  // "mejor" en una sola fila: la primera con el tiempo mínimo
  const bestIndex = laps.length > 1 ? laps.find((l) => l.ms === best)?.index : undefined
  const recent = [...laps].reverse().slice(0, SHOWN)

  return (
    <div className="mt-3 border-t border-border pt-3">
      <div className="flex items-center gap-2">
        <span className="text-[12px] text-fg-2">
          {replaying ? 'Tiempo de la grabación' : finished ? 'Última carrera' : 'Cronómetro'}
          {laps.length > 0 && <span className="text-fg-3"> · {laps.length === 1 ? '1 vuelta' : `${laps.length} vueltas`}</span>}
        </span>
        <span className="ml-auto flex items-center gap-1">
          {laps.length > 0 && !replaying && (
            <Button size="sm" variant="ghost" onClick={() => set({ laps: [], lastRunMs: null })}>
              Limpiar
            </Button>
          )}
          <Button size="sm" disabled={!liveRun} onClick={markLap} icon={<IconFlag width={14} height={14} />} aria-keyshortcuts="L">
            Vuelta <Kbd>L</Kbd>
          </Button>
        </span>
      </div>
      <div
        className={`num mt-1 text-[28px] leading-8 font-semibold ${active ? 'text-fg' : finished ? 'text-fg-2' : 'text-fg-3'}`}
        role="timer"
        aria-label="Tiempo de carrera"
      >
        {fmtMs(elapsed)}
      </div>
      <ol className="mt-2 h-[60px] text-[12px]" aria-label="Vueltas">
        {recent.length === 0 && <li className="leading-5 text-fg-3">Sin vueltas</li>}
        {recent.map((l) => {
          const isBest = l.index === bestIndex
          return (
            <li key={l.index} className="flex h-5 items-center gap-2">
              <span className="text-fg-2">Vuelta {l.index}</span>
              {/* Las automáticas (al cruzar la meta) son lo normal: solo se marcan las manuales */}
              {l.source === 'manual' && (
                <span className="text-[11px] text-fg-3" title="Marcada a mano con la tecla L">
                  manual
                </span>
              )}
              {isBest && (
                <span className="inline-flex h-4 items-center rounded-[3px] bg-ok/12 px-1 text-[11px] leading-none font-medium text-ok">mejor</span>
              )}
              <span className={`num ml-auto ${isBest ? 'font-semibold text-fg' : 'text-fg-2'}`}>{fmtMs(l.ms)}</span>
            </li>
          )
        })}
      </ol>
    </div>
  )
}
