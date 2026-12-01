import { actions } from '../../lib/link'
import { RUNNING_STATES } from '../../lib/protocol/frames'
import { useAppStore } from '../../store/useAppStore'
import { Button } from '../layout/Button'
import { IconPlay, IconStop } from '../layout/Icons'
import { TiltCard } from '../layout/TiltCard'

export function ControlPanel() {
  const connected = useAppStore((s) => s.status === 'connected')
  const state = useAppStore((s) => s.carState)
  const busy = RUNNING_STATES.includes(state) || state === 'WAIT'
  return (
    <TiltCard title="Control" subtitle="Espacio = paro de emergencia · el botón D12 también arranca/detiene" accent="pcb" tilt={0}>
      <div className="grid grid-cols-3 gap-2">
        <Button variant="success" disabled={!connected || busy} onClick={() => void actions.start()} icon={<IconPlay width={13} />} title="Arranca de inmediato">
          Start
        </Button>
        <Button disabled={!connected || busy} onClick={() => void actions.start(3000)} title="Espera 3 s (para quitar la mano) y arranca">
          Start 3 s
        </Button>
        <Button variant="danger" disabled={!connected} onClick={() => void actions.stop()} icon={<IconStop width={13} />}>
          Stop
        </Button>
      </div>
    </TiltCard>
  )
}
