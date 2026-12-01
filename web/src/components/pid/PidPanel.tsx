import { useState } from 'react'
import { actions } from '../../lib/link'
import type { ParamKey } from '../../lib/protocol/frames'
import { useAppStore } from '../../store/useAppStore'
import { Button } from '../layout/Button'
import { IconRefresh, IconSave, IconSend } from '../layout/Icons'
import { TiltCard } from '../layout/TiltCard'
import { ParamSlider } from './ParamSlider'

const FIELDS: { key: ParamKey; label: string; hint: string; min: number; max: number; step: number; decimals: number }[] = [
  { key: 'kp', label: 'Kp', hint: 'proporcional', min: 0, max: 0.5, step: 0.001, decimals: 3 },
  { key: 'ki', label: 'Ki', hint: 'integral', min: 0, max: 0.002, step: 0.00001, decimals: 5 },
  { key: 'kd', label: 'Kd', hint: 'derivativo', min: 0, max: 20, step: 0.05, decimals: 2 },
  { key: 'vbase', label: 'Vel. base', hint: 'PWM 0-255', min: 0, max: 255, step: 1, decimals: 0 },
  { key: 'vmax', label: 'Vel. máx', hint: 'límite PWM', min: 0, max: 255, step: 1, decimals: 0 },
  { key: 'rate', label: 'Telemetría', hint: 'Hz', min: 5, max: 100, step: 5, decimals: 0 },
]

export function PidPanel() {
  const draft = useAppStore((s) => s.draft)
  const params = useAppStore((s) => s.params)
  const pending = useAppStore((s) => s.pendingKeys)
  const setDraft = useAppStore((s) => s.setDraft)
  const connected = useAppStore((s) => s.status === 'connected')
  const [autoSend, setAutoSend] = useState(true)

  const dirtyCount = draft && params ? FIELDS.filter((f) => Math.abs(draft[f.key] - params[f.key]) > f.step / 2).length : 0

  return (
    <TiltCard
      title="Ajuste PID"
      subtitle={params ? 'En vivo · los cambios se aplican al instante' : 'Conecta el carrito para leer los parámetros'}
      accent="tele"
      tilt={3}
      actions={
        <label className="flex cursor-pointer items-center gap-1.5 text-[11px] text-ink-300 select-none">
          <input type="checkbox" className="accent-tele" checked={autoSend} onChange={(e) => setAutoSend(e.target.checked)} />
          Auto-enviar
        </label>
      }
    >
      <div className="flex flex-col gap-3.5">
        {FIELDS.map((f) => (
          <ParamSlider
            key={f.key}
            label={f.label}
            hint={f.hint}
            min={f.min}
            max={f.max}
            step={f.step}
            decimals={f.decimals}
            value={draft?.[f.key] ?? 0}
            carValue={params?.[f.key]}
            pending={pending.includes(f.key)}
            disabled={!draft || !connected}
            onChange={(v) => setDraft(f.key, v)}
            onCommit={(v) => {
              if (autoSend && params && Math.abs(params[f.key] - v) > f.step / 2) void actions.setParam(f.key, v)
            }}
          />
        ))}
      </div>
      <div className="mt-4 grid grid-cols-3 gap-2">
        <Button variant="primary" size="sm" disabled={!connected || dirtyCount === 0} onClick={() => void actions.sendDraft()} icon={<IconSend width={14} />}>
          Enviar{dirtyCount ? ` (${dirtyCount})` : ''}
        </Button>
        <Button size="sm" disabled={!connected} onClick={() => void actions.save()} icon={<IconSave width={14} />} title="Guardar en EEPROM">
          EEPROM
        </Button>
        <Button size="sm" disabled={!connected} onClick={() => void actions.refresh()} icon={<IconRefresh width={14} />} title="Leer del carrito">
          Leer
        </Button>
      </div>
    </TiltCard>
  )
}
