import { actions } from '../../lib/link'
import { useAppStore } from '../../store/useAppStore'
import { Button } from '../layout/Button'
import { IconPlay, IconStop, IconTarget } from '../layout/Icons'
import { TiltCard } from '../layout/TiltCard'

export function ControlPanel() {
  const connected = useAppStore((s) => s.status === 'connected')
  const state = useAppStore((s) => s.carState)
  const running = state === 'RUN' || state === 'LOST'
  return (
    <TiltCard title="Control" subtitle="Espacio = paro de emergencia" accent="pcb" tilt={3}>
      <div className="grid grid-cols-3 gap-2">
        <Button disabled={!connected || running} onClick={() => void actions.calibrate()} icon={<IconTarget width={14} />}>
          Calibrar
        </Button>
        <Button variant="success" disabled={!connected || running} onClick={() => void actions.start()} icon={<IconPlay width={13} />}>
          Start
        </Button>
        <Button variant="danger" disabled={!connected} onClick={() => void actions.stop()} icon={<IconStop width={13} />}>
          Stop
        </Button>
      </div>
    </TiltCard>
  )
}
