import { useLiveMode } from '../../hooks/useLive'
import { actions } from '../../lib/link'
import { RUNNING_STATES } from '../../lib/protocol/frames'
import { useAppStore } from '../../store/useAppStore'
import { Button } from '../layout/Button'
import { Kbd } from '../layout/Controls'
import { IconPlay, IconStop, IconTimer } from '../layout/Icons'
import { Panel } from '../layout/Panel'
import { LapTimer } from '../sessions/LapTimer'

/** Arranque y paro del carrito, más el cronómetro de vueltas. */
export function ControlPanel({ className = '' }: { className?: string }) {
  const mode = useLiveMode()
  const state = useAppStore((s) => s.carState)
  const connected = mode === 'live'
  const busy = connected && (RUNNING_STATES.includes(state) || state === 'WAIT')
  return (
    <Panel
      title="Control"
      className={className}
      actions={
        <span className="flex items-center gap-1.5 text-[12px] text-fg-2">
          <Kbd>Espacio</Kbd> detiene
        </span>
      }
    >
      <div className="grid grid-cols-3 gap-2">
        <Button
          variant="primary"
          disabled={!connected || busy}
          onClick={() => void actions.start()}
          icon={<IconPlay width={14} height={14} />}
          title="Arranca de inmediato"
        >
          Start
        </Button>
        <Button
          disabled={!connected || busy}
          onClick={() => void actions.start(3000)}
          icon={<IconTimer width={14} height={14} />}
          title="Espera 3 s (para quitar la mano) y arranca"
        >
          Start 3 s
        </Button>
        <Button
          variant="danger"
          filled
          disabled={!connected}
          onClick={() => void actions.stop()}
          icon={<IconStop width={14} height={14} />}
          title="Paro (tecla Espacio). El botón D12 del carrito también arranca y detiene."
        >
          Stop
        </Button>
      </div>
      {mode === 'replay' && <p className="mt-2 text-[12px] text-fg-2">Reproduciendo una grabación: el control está desactivado.</p>}
      <LapTimer />
    </Panel>
  )
}
