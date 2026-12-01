import { STATE_LABEL, type CarState } from '../../lib/protocol/frames'
import { useAppStore } from '../../store/useAppStore'
import { useLiveMode } from '../../hooks/useLive'
import { Badge, type Tone } from '../layout/Controls'
import { IconFlag } from '../layout/Icons'

const TONE: Record<CarState, Tone> = {
  STOP: 'neutral',
  WAIT: 'warn',
  RUN: 'ok',
  MARK: 'neutral',
  IGNORE: 'neutral',
  LOST: 'warn',
  HALT: 'bad',
}

/** Estado del carrito (punto + texto); nada si no hay datos vigentes. */
export function StateBadge() {
  const mode = useLiveMode()
  const state = useAppStore((s) => s.carState)
  if (mode === 'off') return null
  return (
    <Badge tone={TONE[state]} dot={state !== 'MARK'} icon={state === 'MARK' ? <IconFlag width={13} height={13} /> : undefined}>
      {STATE_LABEL[state]}
    </Badge>
  )
}
