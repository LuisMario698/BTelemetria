import { seekReplay, setReplayPlaying, setReplaySpeed, stopReplay } from '../../lib/sessions/replay'
import { useAppStore } from '../../store/useAppStore'
import { Button } from '../layout/Button'
import { Segmented } from '../layout/Controls'
import { IconPause, IconPlay, IconX } from '../layout/Icons'

const SPEEDS = [0.25, 0.5, 1, 2, 4]

/** Controles de reproducción (pie del panel de la vista 3D). */
export function ReplayControls() {
  const replay = useAppStore((s) => s.replay)
  if (!replay) return null
  const pct = replay.duration > 0 ? (replay.position / replay.duration) * 100 : 0
  return (
    <div className="flex h-11 shrink-0 items-center gap-3 border-t border-border px-3">
      <Button
        variant="secondary"
        size="sm"
        iconOnly
        onClick={() => setReplayPlaying(!replay.playing)}
        aria-label={replay.playing ? 'Pausar' : 'Reproducir'}
        icon={replay.playing ? <IconPause width={14} height={14} /> : <IconPlay width={14} height={14} />}
      />
      <input
        type="range"
        className="slider min-w-0 flex-1"
        style={{ ['--fill' as string]: `${pct}%` }}
        min={0}
        max={replay.duration}
        step={0.05}
        value={replay.position}
        onChange={(e) => seekReplay(Number(e.target.value))}
        aria-label="Posición de la reproducción"
        aria-valuetext={`${replay.position.toFixed(1)} de ${replay.duration.toFixed(1)} segundos`}
      />
      <span className="num w-[14ch] shrink-0 text-right text-[12px] whitespace-nowrap text-fg-2">
        {replay.position.toFixed(1)} / {replay.duration.toFixed(1)} s
      </span>
      <Segmented
        label="Velocidad de reproducción"
        size="xs"
        options={SPEEDS.map((s) => ({ value: String(s), label: `${s}×` }))}
        value={String(replay.speed)}
        onChange={(v) => setReplaySpeed(Number(v))}
      />
      <Button size="sm" variant="ghost" onClick={stopReplay} icon={<IconX width={14} height={14} />}>
        Salir
      </Button>
    </div>
  )
}
