import { useTelemetry } from '../../hooks/useTelemetry'
import { STATE_LABEL, type CarState } from '../../lib/protocol/frames'
import { useAppStore } from '../../store/useAppStore'

const STATE_STYLE: Record<CarState, string> = {
  STOP: 'text-ink-300 border-white/15 bg-white/5',
  WAIT: 'text-warn border-warn/40 bg-warn/10',
  RUN: 'text-ok border-ok/50 bg-ok/10 shadow-[0_0_30px_-6px_rgba(52,211,153,0.7)]',
  MARK: 'text-gold border-gold/60 bg-gold/15 shadow-[0_0_30px_-6px_rgba(224,178,90,0.8)]',
  IGNORE: 'text-tele border-tele/50 bg-tele/10',
  LOST: 'text-warn border-warn/50 bg-warn/15 shadow-[0_0_30px_-6px_rgba(251,191,36,0.7)]',
  HALT: 'text-bad border-bad/50 bg-bad/15',
}

/** Indicador grande del estado sobre la escena 3D. */
export function StatsStrip() {
  const status = useAppStore((s) => s.status)
  const replay = useAppStore((s) => s.replay)
  const t = useTelemetry(15)
  if (status !== 'connected' && !replay) {
    return (
      <div className="glass pointer-events-auto rounded-2xl px-5 py-3 text-center">
        <div className="text-sm font-semibold">Sin conexión</div>
        <div className="text-xs text-ink-400">
          Pulsa <b className="text-tele">Conectar</b> → Bluetooth, o prueba el <b className="text-tele">Simulador</b>
        </div>
      </div>
    )
  }
  const state = t?.state ?? 'STOP'
  return (
    <div className="flex items-center gap-3">
      <div className={`rounded-full border px-4 py-1.5 text-sm font-bold tracking-wide uppercase backdrop-blur ${STATE_STYLE[state]}`}>
        {STATE_LABEL[state]}
      </div>
      {t && (
        <div className="glass num rounded-full px-3 py-1.5 text-xs text-ink-300">
          t<sub>car</sub> {(t.ms / 1000).toFixed(1)} s
        </div>
      )}
    </div>
  )
}
