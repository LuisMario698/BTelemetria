import { useEffect, useState } from 'react'
import { useLiveMode } from '../../hooks/useLive'
import { actions } from '../../lib/link'
import { PARAM_DEFS, PARAM_GROUPS, PRESETS, type ParamKey, type Params } from '../../lib/params'
import { db } from '../../lib/sessions/db'
import { useAppStore } from '../../store/useAppStore'
import { Button } from '../layout/Button'
import { Badge, Segmented, Switch } from '../layout/Controls'
import { IconChevronRight, IconRefresh, IconSave, IconSend } from '../layout/Icons'
import { Menu } from '../layout/Menu'
import { Panel } from '../layout/Panel'
import { ParamSlider } from './ParamSlider'

/** Unidad de cada ajuste (en lugar del nombre de la variable del firmware). */
const UNIT: Record<ParamKey, string> = {
  kp: '',
  kd: '',
  maxder: 'PWM',
  vrecta: 'PWM',
  vcurva: 'PWM',
  vmax: 'PWM',
  vrev: 'PWM',
  vgiro: 'PWM',
  frena: 'pos.',
  bajar: 'PWM/ciclo',
  subir: 'PWM/ciclo',
  contraste: 'ADC',
  fuerza: '0–1',
  ventana: 'sensores',
  confirma: 'lecturas',
  suavizado: '0–1',
  rate: 'Hz',
}

/** Parámetros guardados con la sesión que se reproduce. */
function useReplayParams(sessionId: number | undefined) {
  const [state, setState] = useState<{ id: number; params: Params | null } | null>(null)
  useEffect(() => {
    if (sessionId === undefined) return
    let cancel = false
    void db.sessions.get(sessionId).then((m) => {
      if (!cancel) setState({ id: sessionId, params: m?.params ?? null })
    })
    return () => {
      cancel = true
    }
  }, [sessionId])
  return sessionId !== undefined && state?.id === sessionId ? state.params : null
}

/** Ajustes del firmware v21-BT por grupos, con las versiones v19/v20/v21. */
export function SettingsPanel({ className = '' }: { className?: string }) {
  const mode = useLiveMode()
  const draft = useAppStore((s) => s.draft)
  const params = useAppStore((s) => s.params)
  const pending = useAppStore((s) => s.pendingKeys)
  const rateMax = useAppStore((s) => s.rateMax)
  const replayId = useAppStore((s) => s.replay?.sessionId)
  const setDraft = useAppStore((s) => s.setDraft)
  const applyDraft = useAppStore((s) => s.applyDraft)
  const replayParams = useReplayParams(replayId)
  const [autoSend, setAutoSend] = useState(true)
  const [open, setOpen] = useState<Record<string, boolean>>({ pd: true, vel: true, det: false, tele: false })

  const live = mode === 'live'
  const shown: Params | null = live ? draft : mode === 'replay' ? replayParams : null
  const reference: Params | null = live ? params : null
  const editable = live && !!draft

  const isDirty = (key: string, step: number) =>
    live && !!draft && !!params && draft[key] !== undefined && params[key] !== undefined && Math.abs(draft[key]! - params[key]!) > step / 2
  const dirtyCount = PARAM_DEFS.filter((p) => isDirty(p.key, p.step)).length
  const presetOf = (p: Params | null) =>
    p ? PRESETS.find((pr) => Object.entries(pr.values).every(([k, v]) => p[k] !== undefined && Math.abs(p[k]! - v!) < 1e-6)) : undefined
  const activePreset = presetOf(live ? params : replayParams)
  const hasValues = !!shown && Object.keys(shown).length > 0

  return (
    <Panel
      title="Ajustes"
      meta={mode === 'replay' ? <Badge>De la grabación</Badge> : undefined}
      actions={<Switch checked={autoSend} onChange={setAutoSend} label="Auto-enviar" title="Envía cada cambio al soltar el control" />}
      body="flush"
      className={className}
      bodyClassName="flex flex-col"
      footer={
        <>
          <Button
            variant="primary"
            size="sm"
            disabled={!editable || dirtyCount === 0}
            onClick={() => void actions.sendDraft()}
            icon={<IconSend width={14} height={14} className="max-xl:hidden" />}
          >
            Enviar{dirtyCount ? ` (${dirtyCount})` : ''}
          </Button>
          <Button
            size="sm"
            disabled={!live}
            onClick={() => void actions.save()}
            icon={<IconSave width={14} height={14} className="max-xl:hidden" />}
            title="Guarda los ajustes en la EEPROM del carrito: se conservan al apagarlo"
          >
            {/* Un solo nodo: el gap del botón no debe caer entre "Guardar" y "en carrito" */}
            <span>
              Guardar<span className="max-xl:hidden"> en carrito</span>
            </span>
          </Button>
          <Button
            size="sm"
            variant="ghost"
            disabled={!live}
            onClick={() => void actions.refresh()}
            icon={<IconRefresh width={14} height={14} className="max-xl:hidden" />}
            title="Vuelve a leer los ajustes del carrito"
          >
            Leer
          </Button>
          <span className="ml-auto">
            <Menu
              label="Más acciones de ajustes"
              items={[
                {
                  label: 'Cargar valores de fábrica (v21)',
                  disabled: !live,
                  onSelect: () => void actions.defaults(),
                },
                {
                  label: 'Recargar lo guardado en el carrito',
                  disabled: !live,
                  onSelect: () => void actions.load(),
                },
              ]}
            />
          </span>
        </>
      }
    >
      <div className="flex shrink-0 items-center gap-2 border-b border-border px-3 py-2">
        <span className="text-[12px] text-fg-2">Versión</span>
        <Segmented
          label="Versión del código"
          options={PRESETS.map((p) => ({ value: p.id, label: p.name, hint: p.desc }))}
          value={activePreset?.id ?? null}
          disabled={!editable}
          onChange={(id) => {
            const pr = PRESETS.find((p) => p.id === id)
            if (!pr) return
            applyDraft(pr.values)
            if (autoSend) setTimeout(() => void actions.sendDraft(), 0)
          }}
        />
        <span className="ml-auto truncate text-[12px] text-fg-2">
          {hasValues && !activePreset ? 'Personalizado' : ''}
        </span>
      </div>
      {mode === 'off' && <p className="shrink-0 border-b border-border px-3 py-2 text-[12px] text-fg-2">Se leen del carrito al conectar.</p>}
      {mode === 'live' && !hasValues && (
        <p className="shrink-0 border-b border-border px-3 py-2 text-[12px] text-fg-2">Leyendo ajustes del carrito…</p>
      )}
      {mode === 'replay' && !hasValues && (
        <p className="shrink-0 border-b border-border px-3 py-2 text-[12px] text-fg-2">Esta grabación no guardó los ajustes.</p>
      )}

      <div className="scroll-thin min-h-0 flex-1 overflow-y-auto">
        {PARAM_GROUPS.map((g) => {
          const groupDirty = g.params.filter((p) => isDirty(p.key, p.step)).length
          const isOpen = !!open[g.id]
          return (
            <div key={g.id} className="border-b border-border last:border-b-0">
              <button
                type="button"
                className="flex h-9 w-full items-center gap-2 px-3 text-left text-[12px] font-semibold text-fg-2 transition-colors hover:text-fg"
                onClick={() => setOpen((o) => ({ ...o, [g.id]: !o[g.id] }))}
                aria-expanded={isOpen}
              >
                <IconChevronRight width={14} height={14} className={`text-fg-3 transition-transform duration-150 ${isOpen ? 'rotate-90' : ''}`} />
                {g.title}
                <span className="font-normal text-fg-3">{g.params.length}</span>
                {groupDirty > 0 && (
                  <span className="ml-auto flex items-center gap-1.5 font-normal text-warn">
                    <span className="h-2 w-2 rounded-full bg-warn" aria-hidden />
                    {groupDirty} sin enviar
                  </span>
                )}
              </button>
              {isOpen && (
                <div className="px-3 pb-2">
                  {g.params.map((p) => (
                    <ParamSlider
                      key={p.key}
                      label={p.label}
                      unit={UNIT[p.key]}
                      help={p.hint}
                      code={p.code}
                      min={p.min}
                      max={p.key === 'rate' && rateMax ? rateMax : p.max}
                      step={p.step}
                      decimals={p.decimals}
                      value={shown?.[p.key]}
                      carValue={reference?.[p.key]}
                      pending={live && pending.includes(p.key)}
                      disabled={!editable || draft?.[p.key] === undefined}
                      onChange={(v) => setDraft(p.key, v)}
                      onCommit={(v) => {
                        if (autoSend && params?.[p.key] !== undefined && Math.abs(params[p.key]! - v) > p.step / 2) void actions.setParam(p.key, v)
                      }}
                    />
                  ))}
                </div>
              )}
            </div>
          )
        })}
      </div>
    </Panel>
  )
}
