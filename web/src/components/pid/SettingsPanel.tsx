import { useState } from 'react'
import { actions } from '../../lib/link'
import { PARAM_DEFS, PARAM_GROUPS, PRESETS } from '../../lib/params'
import { useAppStore } from '../../store/useAppStore'
import { Button } from '../layout/Button'
import { IconRefresh, IconSave, IconSend } from '../layout/Icons'
import { TiltCard } from '../layout/TiltCard'
import { ParamSlider } from './ParamSlider'

/** Todos los ajustes del firmware v21-BT, agrupados, con las versiones v19/v20/v21. */
export function SettingsPanel() {
  const draft = useAppStore((s) => s.draft)
  const params = useAppStore((s) => s.params)
  const pending = useAppStore((s) => s.pendingKeys)
  const rateMax = useAppStore((s) => s.rateMax)
  const setDraft = useAppStore((s) => s.setDraft)
  const applyDraft = useAppStore((s) => s.applyDraft)
  const connected = useAppStore((s) => s.status === 'connected')
  const [autoSend, setAutoSend] = useState(true)
  const [open, setOpen] = useState<Record<string, boolean>>({ pd: true, vel: true, det: false, tele: false })

  const isDirty = (key: string, step: number) =>
    !!draft && !!params && draft[key] !== undefined && params[key] !== undefined && Math.abs(draft[key]! - params[key]!) > step / 2
  const dirtyCount = PARAM_DEFS.filter((p) => isDirty(p.key, p.step)).length
  const activePreset = params
    ? PRESETS.find((pr) => Object.entries(pr.values).every(([k, v]) => params[k] !== undefined && Math.abs(params[k]! - v!) < 1e-6))
    : undefined

  return (
    <TiltCard
      title="Ajustes del carrito"
      subtitle={params ? (activePreset ? `En vivo · igual a la ${activePreset.name}` : 'En vivo · ajustes personalizados') : 'Conecta el carrito para leer sus ajustes'}
      accent="tele"
      tilt={0}
      actions={
        <label className="flex cursor-pointer items-center gap-1.5 text-[11px] text-ink-300 select-none" title="Envía cada cambio al soltar el control">
          <input type="checkbox" className="accent-tele" checked={autoSend} onChange={(e) => setAutoSend(e.target.checked)} />
          Auto-enviar
        </label>
      }
    >
      <div className="mb-3">
        <div className="label mb-1.5">Versiones del código</div>
        <div className="grid grid-cols-3 gap-1.5">
          {PRESETS.map((pr) => (
            <button
              key={pr.id}
              type="button"
              title={pr.desc}
              disabled={!draft || !connected}
              onClick={() => {
                applyDraft(pr.values)
                if (autoSend) setTimeout(() => void actions.sendDraft(), 0)
              }}
              className={`rounded-lg border px-2 py-1.5 text-xs font-semibold transition disabled:opacity-40 ${
                activePreset?.id === pr.id ? 'border-tele/60 bg-tele/15 text-tele' : 'border-white/10 bg-white/[0.03] text-ink-300 hover:border-white/25 hover:text-ink-100'
              }`}
            >
              {pr.name}
            </button>
          ))}
        </div>
      </div>

      <div className="flex flex-col gap-2">
        {PARAM_GROUPS.map((g) => (
          <div key={g.id} className="rounded-xl border border-white/6 bg-black/15">
            <button
              type="button"
              className="flex w-full items-center justify-between px-3 py-2 text-left text-[12px] font-semibold tracking-wide text-ink-300 hover:text-ink-100"
              onClick={() => setOpen((o) => ({ ...o, [g.id]: !o[g.id] }))}
              aria-expanded={!!open[g.id]}
            >
              {g.title}
              <span className="text-ink-400">{open[g.id] ? '−' : '+'}</span>
            </button>
            {open[g.id] && (
              <div className="flex flex-col gap-3 px-3 pb-3">
                {g.params.map((p) => (
                  <ParamSlider
                    key={p.key}
                    label={p.label}
                    hint={p.code}
                    help={p.hint}
                    min={p.min}
                    max={p.key === 'rate' && rateMax ? rateMax : p.max}
                    step={p.step}
                    decimals={p.decimals}
                    value={draft?.[p.key] ?? 0}
                    carValue={params?.[p.key]}
                    pending={pending.includes(p.key)}
                    disabled={!draft || draft[p.key] === undefined || !connected}
                    onChange={(v) => setDraft(p.key, v)}
                    onCommit={(v) => {
                      if (autoSend && params?.[p.key] !== undefined && Math.abs(params[p.key]! - v) > p.step / 2) void actions.setParam(p.key, v)
                    }}
                  />
                ))}
              </div>
            )}
          </div>
        ))}
      </div>

      <div className="mt-3 grid grid-cols-3 gap-2">
        <Button variant="primary" size="sm" disabled={!connected || dirtyCount === 0} onClick={() => void actions.sendDraft()} icon={<IconSend width={14} />}>
          Enviar{dirtyCount ? ` (${dirtyCount})` : ''}
        </Button>
        <Button size="sm" disabled={!connected} onClick={() => void actions.save()} icon={<IconSave width={14} />} title="Guardar en la EEPROM: se conservan al apagar">
          EEPROM
        </Button>
        <Button size="sm" disabled={!connected} onClick={() => void actions.refresh()} icon={<IconRefresh width={14} />} title="Leer los ajustes del carrito">
          Leer
        </Button>
      </div>
      <button
        type="button"
        disabled={!connected}
        onClick={() => void actions.defaults()}
        className="mt-2 w-full text-center text-[11px] text-ink-400 underline-offset-2 hover:text-ink-100 hover:underline disabled:opacity-40"
      >
        Regresar a los valores de fábrica (v21)
      </button>
    </TiltCard>
  )
}
