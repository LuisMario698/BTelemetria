import { seekReplay, setReplayPlaying, setReplaySpeed, stopReplay } from '../../lib/sessions/replay'
import { useAppStore } from '../../store/useAppStore'
import { Button } from '../layout/Button'
import { IconPause, IconPlay, IconX } from '../layout/Icons'

export function ReplayControls() {
  const replay = useAppStore((s) => s.replay)
  if (!replay) return null
  return (
    <div className="glass pointer-events-auto flex items-center gap-3 rounded-2xl px-3 py-2">
      <span className="rounded-md bg-gold/15 px-2 py-0.5 text-[11px] font-bold tracking-wider text-gold uppercase">Replay</span>
      <button
        type="button"
        className="grid h-8 w-8 place-items-center rounded-full bg-white/10 hover:bg-white/20"
        onClick={() => setReplayPlaying(!replay.playing)}
        aria-label={replay.playing ? 'Pausa' : 'Reproducir'}
      >
        {replay.playing ? <IconPause width={14} /> : <IconPlay width={14} />}
      </button>
      <input
        type="range"
        className="slider w-56 lg:w-80"
        style={{ ['--fill' as string]: `${(replay.position / replay.duration) * 100}%` }}
        min={0}
        max={replay.duration}
        step={0.05}
        value={replay.position}
        onChange={(e) => seekReplay(Number(e.target.value))}
        aria-label="Posición"
      />
      <span className="num w-24 text-xs text-ink-300">
        {replay.position.toFixed(1)} / {replay.duration.toFixed(1)} s
      </span>
      <select
        className="h-8 rounded-md border border-white/10 bg-black/40 px-1.5 text-xs"
        value={replay.speed}
        onChange={(e) => setReplaySpeed(Number(e.target.value))}
        aria-label="Velocidad"
      >
        {[0.25, 0.5, 1, 2, 4].map((s) => (
          <option key={s} value={s}>
            {s}×
          </option>
        ))}
      </select>
      <Button size="sm" variant="ghost" onClick={stopReplay} icon={<IconX width={13} />}>
        Salir
      </Button>
    </div>
  )
}
