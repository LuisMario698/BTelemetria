import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { APP_URL, detectEnv, DUAL_MODE_ASK, envIssues, methodAvailability, type ConnectMethod, type Env, type EnvIssue } from '../../lib/env'
import { connect, forgetRemembered, listRemembered, type ConnectOptions, type RememberedDevice } from '../../lib/link'
import { loadBaud, loadLastLink, saveBaud } from '../../lib/transport/prefs'
import type { TransportError } from '../../lib/transport/Transport'
import { BAUD_OPTIONS, DEFAULT_BAUD } from '../../lib/transport/WebSerialTransport'
import { Button } from '../layout/Button'
import { IconCpu } from '../layout/Icons'
import { CopyDiagnosticButton } from './CopyDiagnosticButton'
import { canCopyDiagnostic, errorActions, primaryKey as pickPrimary, TRY_LABEL, type ErrorAction, type FailedAttempt, type HwMethod } from './errorActions'
import { ModuleIdentify, OsGuide } from './guides'
import { guideTabs, notFoundContent, type GuideOs } from './helpContent'
import { IconAlert, IconBack, IconBluetooth, IconCable, IconChevron, IconClose, IconInfo, IconSignal } from './icons'

/**
 * Diálogo de conexión: métodos (Bluetooth clásico, BLE, puerto serie, simulador),
 * dispositivos ya autorizados, diagnóstico del navegador y guía por sistema operativo.
 * Si el selector se cierra sin elegir nada, pasa a la vista "No aparece mi carrito".
 */

type View = { name: 'main' } | { name: 'help'; method: HwMethod }
type Tone = 'ok' | 'warn' | 'bad' | 'neutral'

interface MethodDef {
  id: ConnectMethod
  title: string
  tag: string
  /** Etiqueta en Mac, si es otra */
  macTag?: string
  desc: string
  /** Nota extra solo en Mac (se oculta mientras hay un aviso de error: el aviso ya lo dice) */
  macNote?: string
  icon: (p: { className?: string }) => ReactNode
}

const METHODS: MethodDef[] = [
  {
    id: 'bluetooth',
    title: 'Bluetooth clásico',
    tag: 'HC-05, HC-06, BT04-A',
    // En Mac el BT04-A va por Bluetooth LE: aquí no se nombra para no dudar entre los dos
    macTag: 'HC-05, HC-06',
    desc: 'Directo por RFCOMM (Web Serial). El módulo debe estar emparejado en el sistema.',
    icon: IconBluetooth,
  },
  {
    id: 'ble',
    title: 'Bluetooth LE',
    tag: 'BT04-A, HM-10, AT-09, BT05, JDY',
    macTag: 'BT04-A (recomendado en Mac), HM-10, BT05, JDY',
    desc: 'Por Web Bluetooth. No se empareja: el módulo aparece directo en la lista.',
    macNote: `${DUAL_MODE_ASK} Usa esta opción.`,
    icon: IconSignal,
  },
  {
    id: 'serial',
    title: 'Puerto serie',
    tag: 'USB o puerto Bluetooth del sistema',
    desc: 'Cable USB del Nano; en Mac el puerto con el nombre de tu módulo (cu.HC-05, cu.BT04-A…); en Windows el COM saliente.',
    icon: IconCable,
  },
  {
    id: 'simulator',
    title: 'Simulador',
    tag: 'Sin hardware',
    desc: 'Carrito virtual con la misma lógica v21 del firmware.',
    icon: IconCpu,
  },
]

const FOCUSABLE = 'a[href], button, select, input, textarea, summary, [tabindex]:not([tabindex="-1"])'

const focusRing = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent'

export function ConnectDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  if (typeof document === 'undefined') return null
  return createPortal(<AnimatePresence>{open && <DialogPanel key="connect-dialog" onClose={onClose} />}</AnimatePresence>, document.body)
}

function DialogPanel({ onClose: closeDialog }: { onClose: () => void }) {
  const reduce = useReducedMotion()
  const titleId = useId()
  const panelRef = useRef<HTMLDivElement>(null)
  const bodyRef = useRef<HTMLDivElement>(null)

  const [env] = useState<Env>(detectEnv)
  // Dentro de un iframe se ofrece abrir esta misma dirección en una pestaña propia
  const [selfUrl] = useState(() => (typeof window !== 'undefined' && window.self !== window.top ? window.location.href : APP_URL))
  const [view, setView] = useState<View>({ name: 'main' })
  const [busy, setBusy] = useState<string | null>(null)
  /** "No respondió. Intento 2 de 3…" mientras se abre; null = texto por defecto */
  const [progress, setProgress] = useState<string | null>(null)
  /** Último intento fallido y con qué método (para ofrecer alternativas) */
  const [failed, setFailed] = useState<FailedAttempt | null>(null)
  const error = failed?.error ?? null
  /** Conexión en curso: cerrar el diálogo la cancela (sin dejar el puerto abierto) */
  const attempt = useRef<AbortController | null>(null)
  const [baud, setBaud] = useState(loadBaud)
  const [remembered, setRemembered] = useState<RememberedDevice[]>([])
  /** Último método que conectó (se lee al abrir el diálogo) */
  const [lastLink] = useState(loadLastLink)
  const [adapter, setAdapter] = useState<'unknown' | 'on' | 'off'>('unknown')

  useEffect(() => {
    let alive = true
    void listRemembered().then((list) => {
      if (alive) setRemembered(list)
    })
    const bt = typeof navigator !== 'undefined' ? navigator.bluetooth : undefined
    bt?.getAvailability?.().then(
      (ok) => {
        if (alive) setAdapter(ok ? 'on' : 'off')
      },
      () => undefined,
    )
    return () => {
      alive = false
    }
  }, [])

  // Si el diálogo se desmonta a media conexión, se cancela
  useEffect(() => () => attempt.current?.abort(), [])

  /** Cerrar (X, Escape, clic fuera) cancela la conexión que esté abriéndose */
  function onClose() {
    attempt.current?.abort()
    attempt.current = null
    closeDialog()
  }

  /** "Cancelar" junto al progreso: corta la conexión y deja el diálogo abierto */
  function cancel() {
    attempt.current?.abort()
    attempt.current = null
    setBusy(null)
    setProgress(null)
    // El botón "Cancelar" desaparece: el foco vuelve al diálogo
    panelRef.current?.focus()
  }

  async function refreshRemembered() {
    setRemembered(await listRemembered())
  }

  // Al abrir o cambiar de vista, el foco va al diálogo y el contenido vuelve arriba
  useEffect(() => {
    panelRef.current?.focus()
    bodyRef.current?.scrollTo({ top: 0 })
  }, [view])

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    // Los atajos globales (Espacio, R, L) no aplican mientras el diálogo está abierto
    e.stopPropagation()
    if (e.key === 'Escape') {
      e.preventDefault()
      onClose()
      return
    }
    if (e.key !== 'Tab') return
    const root = panelRef.current
    if (!root) return
    const items = [...root.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
      (el) => !el.hasAttribute('disabled') && el.getClientRects().length > 0,
    )
    if (!items.length) {
      e.preventDefault()
      return
    }
    const first = items[0]
    const last = items[items.length - 1]
    const active = document.activeElement
    if (e.shiftKey && (active === first || active === root)) {
      e.preventDefault()
      last.focus()
    } else if (!e.shiftKey && (active === last || !root.contains(active))) {
      e.preventDefault()
      first.focus()
    }
  }

  /** Lanza la conexión. Nada de esperas antes: el selector necesita el clic reciente. */
  function run(key: string, kind: ConnectMethod, opts: ConnectOptions = {}) {
    const ac = new AbortController()
    attempt.current?.abort()
    attempt.current = ac
    setBusy(key)
    setProgress(null)
    setFailed(null)
    // El botón presionado conserva el foco (queda ocupado, no deshabilitado)
    const onProgress = (text: string | null) => {
      if (!ac.signal.aborted) setProgress(text)
    }
    void connect(kind, { ...opts, silent: true, signal: ac.signal, onProgress }).then((err) => {
      // Cancelada: el diálogo ya se cerró o se presionó "Cancelar"
      if (ac.signal.aborted) return
      attempt.current = null
      setBusy(null)
      setProgress(null)
      if (!err) {
        closeDialog()
        return
      }
      // Lo que se autorizó en el selector ya se ofrece como "Reconectar"
      if (kind !== 'simulator') void refreshRemembered()
      if (err.code === 'cancelled' && kind !== 'simulator' && !opts.port && !opts.device) {
        setView({ name: 'help', method: kind })
        return
      }
      setFailed({ error: err, kind })
    })
  }

  /** Botón del aviso de error: lanza ese método (abre su lista en este mismo clic) */
  function runSuggested(method: HwMethod) {
    runMethod(method, method)
    // El aviso desaparece con su botón: el foco vuelve al diálogo
    panelRef.current?.focus()
  }

  function runMethod(key: string, kind: ConnectMethod) {
    if (kind === 'serial') run(key, 'serial', { mode: 'any', baud })
    else if (kind === 'bluetooth') run(key, 'bluetooth', { mode: 'bluetooth' })
    else run(key, kind)
  }

  function changeBaud(value: number) {
    setBaud(value)
    saveBaud(value)
  }

  async function forget(d: RememberedDevice) {
    await forgetRemembered(d)
    await refreshRemembered()
  }

  const available = (m: ConnectMethod) => methodAvailability(env, m)
  const suggested = failed ? errorActions(failed, env) : []
  // Un solo botón primario: la acción del aviso de error, el último que conectó o el método que funcionó
  const primaryKey = pickPrimary({ env, suggested, failed: !!failed, remembered, lastLink })
  /** "Buscar BT04-A": el método BLE que funcionó la última vez, con el nombre del módulo */
  const bleSearchLabel = lastLink?.kind === 'ble' && lastLink.name && primaryKey === 'ble' ? `Buscar ${lastLink.name}` : null
  const rememberedLabels = remembered.map((d) => d.label)

  return (
    <motion.div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 p-4"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.15, ease: 'easeOut' }}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <motion.div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        onKeyDown={onKeyDown}
        initial={{ opacity: 0, y: reduce ? 0 : 8 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: reduce ? 0 : 4 }}
        transition={{ duration: 0.2, ease: 'easeOut' }}
        className="flex max-h-[calc(100dvh-32px)] w-full max-w-[880px] flex-col rounded-md border border-border bg-surface font-sans text-[13px] text-fg outline-none"
      >
        <header className="flex h-12 shrink-0 items-center gap-3 border-b border-border px-4">
          <h2 id={titleId} className="text-[14px] font-semibold">
            Conectar al carrito
          </h2>
          {view.name === 'help' && <span className="text-[12px] text-fg-3">No aparece mi carrito</span>}
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar"
            className={`ml-auto grid h-8 w-8 place-items-center rounded-md text-fg-2 transition-colors duration-150 hover:bg-surface-2 hover:text-fg ${focusRing}`}
          >
            <IconClose />
          </button>
        </header>

        {/* Lectores de pantalla: el progreso de la conexión (reintentos) */}
        <p className="sr-only" role="status" aria-live="polite">
          {busy ? (progress ?? 'Conectando…') : ''}
        </p>

        <div ref={bodyRef} className="min-h-0 flex-1 overflow-y-auto [scrollbar-width:thin]">
          {view.name === 'main' ? (
            <div className="grid gap-5 p-4 md:grid-cols-[minmax(0,1fr)_288px]">
              <div className="min-w-0 space-y-5">
                {error && (
                  <ErrorNotice
                    error={error}
                    selfUrl={selfUrl}
                    onDismiss={() => setFailed(null)}
                    actions={suggested}
                    onAction={runSuggested}
                    disabled={!!busy}
                    remembered={rememberedLabels}
                  />
                )}

                {remembered.length > 0 && (
                  <Section title="Autorizados en este navegador" desc="Se abren sin mostrar la lista del navegador.">
                    <ul className="divide-y divide-border rounded-md border border-border">
                      {remembered.map((d) => {
                        const key = `mem-${d.id}`
                        const ok = available(d.kind).ok
                        return (
                          <li key={d.id} className="flex flex-wrap items-center gap-3 px-3 py-2.5">
                            <span className="grid h-8 w-8 shrink-0 place-items-center rounded-md border border-border text-fg-2">
                              {d.kind === 'ble' ? <IconSignal /> : d.kind === 'bluetooth' ? <IconBluetooth /> : <IconCable />}
                            </span>
                            <div className="min-w-0 grow basis-[calc(100%-44px)] sm:basis-0">
                              <div className="flex min-w-0 items-center gap-2">
                                <span className="truncate font-medium">{d.label}</span>
                                {d.last && <span className="shrink-0 text-[12px] text-fg-3">Último usado</span>}
                              </div>
                              <div className="text-[12px] text-fg-3">
                                {d.kind === 'bluetooth' ? 'Bluetooth clásico' : d.kind === 'ble' ? 'Bluetooth LE' : `Puerto serie · ${baud} baud`}
                              </div>
                              {busy === key && <ConnectingLine text={progress} onCancel={cancel} />}
                            </div>
                            <div className="ml-11 flex items-center gap-1.5 sm:ml-0">
                              <Button size="sm" variant="ghost" disabled={!!busy} onClick={() => void forget(d)}>
                                Olvidar
                              </Button>
                              <Button
                                size="sm"
                                variant={key === primaryKey ? 'primary' : 'secondary'}
                                busy={busy === key}
                                disabled={(!!busy && busy !== key) || !ok}
                                onClick={() => run(key, d.kind, { port: d.port, device: d.device, baud })}
                              >
                                {/* "Reconectar" solo si ya conectó: un puerto que nunca abrió se "Abre" */}
                                {busy === key ? 'Conectando…' : d.last ? 'Reconectar' : 'Abrir'}
                              </Button>
                            </div>
                          </li>
                        )
                      })}
                    </ul>
                  </Section>
                )}

                <Section title="Método de conexión">
                  <ul className="space-y-2">
                    {METHODS.map((m) => {
                      const a = available(m.id)
                      const Icon = m.icon
                      return (
                        <li
                          key={m.id}
                          className={`flex flex-wrap items-start gap-3 rounded-md border border-border p-3 sm:flex-nowrap ${a.ok ? '' : 'bg-surface-2/40'}`}
                        >
                          <span
                            className={`grid h-8 w-8 shrink-0 place-items-center rounded-md border border-border ${a.ok ? 'text-fg-2' : 'text-fg-3'}`}
                          >
                            <Icon />
                          </span>
                          {/* En pantallas angostas el botón baja a su propia línea */}
                          <div className="min-w-0 grow basis-[calc(100%-44px)] sm:basis-0">
                            <div className="flex flex-wrap items-baseline gap-x-2">
                              <span className={`font-semibold ${a.ok ? 'text-fg' : 'text-fg-2'}`}>{m.title}</span>
                              <span className="text-[12px] text-fg-3">{env.os === 'mac' ? (m.macTag ?? m.tag) : m.tag}</span>
                            </div>
                            <p className="mt-0.5 text-[12px] leading-relaxed text-fg-2">{m.desc}</p>
                            {a.ok && m.macNote && env.os === 'mac' && !error && (
                              <p className="mt-1 text-[12px] leading-relaxed font-medium text-fg-2">{m.macNote}</p>
                            )}
                            {!a.ok && <p className="mt-1 text-[12px] leading-relaxed text-warn">{a.reason}</p>}
                            {m.id === 'serial' && a.ok && <BaudSelect value={baud} onChange={changeBaud} disabled={!!busy} />}
                            {busy === m.id && m.id !== 'simulator' && <ConnectingLine text={progress} onCancel={cancel} />}
                          </div>
                          <Button
                            size="sm"
                            variant={m.id === primaryKey ? 'primary' : 'secondary'}
                            busy={busy === m.id}
                            disabled={!a.ok || (!!busy && busy !== m.id)}
                            onClick={() => runMethod(m.id, m.id)}
                            className="ml-11 sm:ml-0"
                          >
                            {busy === m.id
                              ? 'Conectando…'
                              : m.id === 'simulator'
                                ? 'Iniciar'
                                : m.id === 'ble' && bleSearchLabel
                                  ? bleSearchLabel
                                  : 'Buscar'}
                          </Button>
                        </li>
                      )
                    })}
                  </ul>
                </Section>
              </div>

              <aside className="min-w-0 space-y-3">
                <Diagnostics env={env} adapter={adapter} />
                <EnvNotices issues={envIssues(env, selfUrl)} />
              </aside>

              <div className="space-y-4 md:col-span-2">
                <GuideSection env={env} />
                <Disclosure title="¿Qué módulo tengo?">
                  <ModuleIdentify />
                </Disclosure>
              </div>
            </div>
          ) : (
            <HelpView
              method={view.method}
              env={env}
              busy={busy}
              progress={progress}
              error={error}
              selfUrl={selfUrl}
              remembered={rememberedLabels}
              onDismissError={() => setFailed(null)}
              onBack={() => {
                setFailed(null)
                setView({ name: 'main' })
              }}
              onAction={(key, kind, opts) => run(key, kind, opts)}
              onCancel={cancel}
              baud={baud}
            />
          )}
        </div>
      </motion.div>
    </motion.div>
  )
}

// ------------------------------------------------------------- piezas

function Section({ title, desc, children }: { title: string; desc?: string; children: ReactNode }) {
  return (
    <section>
      <h3 className="text-[13px] font-semibold text-fg">{title}</h3>
      {desc && <p className="mt-0.5 text-[12px] text-fg-3">{desc}</p>}
      <div className="mt-2">{children}</div>
    </section>
  )
}

function BaudSelect({ value, onChange, disabled }: { value: number; onChange: (v: number) => void; disabled?: boolean }) {
  const id = useId()
  return (
    <div className="mt-2 flex flex-wrap items-center gap-2">
      <label htmlFor={id} className="text-[12px] text-fg-2">
        Velocidad
      </label>
      <select
        id={id}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(Number(e.target.value))}
        className={`h-7 rounded-md border border-border bg-surface-2 px-2 font-mono text-[12px] text-fg tabular-nums hover:border-border-strong disabled:opacity-50 ${focusRing}`}
      >
        {BAUD_OPTIONS.map((b) => (
          <option key={b} value={b}>
            {b === DEFAULT_BAUD ? `${b} (firmware)` : b}
          </option>
        ))}
      </select>
      <span className="text-[12px] text-fg-3">Solo para cable USB; usa 115200 si cambiaste SERIAL_BAUD en config.h.</span>
    </div>
  )
}

const TONE_DOT: Record<Tone, string> = { ok: 'bg-ok', warn: 'bg-warn', bad: 'bg-bad', neutral: 'bg-fg-3' }

function Diagnostics({ env, adapter }: { env: Env; adapter: 'unknown' | 'on' | 'off' }) {
  const browserTone: Tone =
    env.os === 'ios' || env.browser === 'safari'
      ? 'bad'
      : env.browser === 'brave' || env.browser === 'firefox'
        ? 'warn'
        : env.chromium
          ? 'ok'
          : 'bad'
  const serialBlocked = env.inIframe && !env.serialAllowedByPolicy
  const btBlocked = env.inIframe && !env.bluetoothAllowedByPolicy
  const rows: { label: string; value: string; tone: Tone }[] = [
    { label: 'Navegador', value: env.browserLabel, tone: browserTone },
    { label: 'Sistema', value: env.osLabel, tone: 'neutral' },
    { label: 'Conexión segura', value: env.secure ? 'Sí' : 'No (http://)', tone: env.secure ? 'ok' : 'bad' },
    {
      label: 'Pestaña propia',
      value: env.inIframe ? 'No, dentro de otra página' : 'Sí',
      tone: !env.inIframe ? 'ok' : serialBlocked || btBlocked ? 'bad' : 'warn',
    },
    {
      label: 'Web Serial',
      value: !env.hasSerial ? 'No disponible' : serialBlocked ? 'Bloqueado' : 'Disponible',
      tone: env.hasSerial && !serialBlocked ? 'ok' : 'bad',
    },
    {
      label: 'Bluetooth clásico (RFCOMM)',
      value: env.hasSerialBluetooth && !serialBlocked ? 'Disponible' : 'No disponible',
      tone: env.hasSerialBluetooth && !serialBlocked ? 'ok' : env.hasSerial ? 'warn' : 'bad',
    },
    {
      label: 'Web Bluetooth (BLE)',
      value: !env.hasWebBluetooth ? 'No disponible' : btBlocked ? 'Bloqueado' : 'Disponible',
      tone: env.hasWebBluetooth && !btBlocked ? 'ok' : 'warn',
    },
    // getAvailability() dice si hay radio Bluetooth LE, no si está encendido
    {
      label: 'Adaptador Bluetooth',
      value: adapter === 'on' ? 'Presente' : adapter === 'off' ? 'No detectado o sin Bluetooth LE' : 'Sin dato',
      tone: adapter === 'off' ? 'warn' : 'neutral',
    },
  ]
  return (
    <section className="rounded-md border border-border" aria-label="Diagnóstico">
      <h3 className="flex h-9 items-center border-b border-border px-3 text-[13px] font-semibold">Diagnóstico</h3>
      <dl className="divide-y divide-border">
        {rows.map((r) => (
          <div key={r.label} className="flex items-center justify-between gap-3 px-3 py-1.5 text-[12px]">
            <dt className="text-fg-2">{r.label}</dt>
            <dd className="flex min-w-0 items-center gap-1.5 text-right text-fg">
              <span className={`h-2 w-2 shrink-0 rounded-full ${TONE_DOT[r.tone]}`} aria-hidden />
              <span className="truncate">{r.value}</span>
            </dd>
          </div>
        ))}
      </dl>
      <p className="border-t border-border px-3 py-2 text-[12px] leading-relaxed text-fg-3">
        El navegador no puede saber si el Bluetooth está encendido. Si la lista sale vacía, revisa que el Bluetooth{' '}
        {env.os === 'mac' ? 'de la Mac' : 'de la computadora'} esté encendido.
      </p>
    </section>
  )
}

const NOTICE_STYLE: Record<EnvIssue['level'], string> = {
  bad: 'border-bad/35 bg-bad/10',
  warn: 'border-warn/35 bg-warn/10',
  info: 'border-border bg-surface-2',
}
const NOTICE_ICON: Record<EnvIssue['level'], string> = { bad: 'text-bad', warn: 'text-warn', info: 'text-accent' }

function Notice({
  level,
  title,
  children,
  onDismiss,
}: {
  level: EnvIssue['level']
  title?: string
  children?: ReactNode
  onDismiss?: () => void
}) {
  return (
    <div
      role={level === 'bad' ? 'alert' : undefined}
      className={`flex gap-2.5 rounded-md border px-3 py-2.5 text-[12px] leading-relaxed ${NOTICE_STYLE[level]}`}
    >
      <span className={`mt-0.5 shrink-0 ${NOTICE_ICON[level]}`}>{level === 'info' ? <IconInfo /> : <IconAlert />}</span>
      <div className="min-w-0 flex-1">
        {title && <div className="text-[13px] font-semibold text-fg">{title}</div>}
        {children && <div className="text-fg-2">{children}</div>}
      </div>
      {onDismiss && (
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Cerrar aviso"
          className={`-mt-0.5 -mr-1 grid h-6 w-6 shrink-0 place-items-center rounded-md text-fg-3 hover:text-fg ${focusRing}`}
        >
          <IconClose width={14} height={14} />
        </button>
      )}
    </div>
  )
}

function OpenLink({ href }: { href: string }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className={`mt-1 inline-block font-medium text-accent underline-offset-2 hover:underline ${focusRing}`}>
      Abrir en una pestaña nueva
    </a>
  )
}

function EnvNotices({ issues }: { issues: EnvIssue[] }) {
  if (!issues.length) return null
  return (
    <div className="space-y-2">
      {issues.map((i) => (
        <Notice key={i.text} level={i.level}>
          <span className={i.level === 'info' ? '' : 'text-fg'}>{i.text}</span>
          {i.link && (
            <div>
              <OpenLink href={i.link.href} />
            </div>
          )}
        </Notice>
      ))}
    </div>
  )
}

/** Progreso de la conexión debajo de la fila del botón presionado, con "Cancelar" */
function ConnectingLine({ text, onCancel }: { text: string | null; onCancel: () => void }) {
  return (
    <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] leading-relaxed text-fg-2">
      <span className="flex min-w-0 items-center gap-1.5">
        <span className="h-2 w-2 shrink-0 rounded-full bg-warn" aria-hidden />
        <span className="min-w-0">{text ?? 'Puede tardar unos segundos.'}</span>
      </span>
      <Button size="sm" variant="ghost" onClick={onCancel} className="-my-1">
        Cancelar
      </Button>
    </div>
  )
}

/** Pasos numerados en casillas, como "Revisa" y "Pasos para conectar el módulo Bluetooth" */
function NumberedSteps({ items, className = '' }: { items: readonly ReactNode[]; className?: string }) {
  return (
    <ol className={`space-y-1.5 ${className}`}>
      {items.map((item, i) => (
        <li key={i} className="flex gap-2.5">
          <span className="mt-px grid h-5 w-5 shrink-0 place-items-center rounded-[4px] border border-border font-mono text-[11px] text-fg-2">
            {i + 1}
          </span>
          <span className="min-w-0">{item}</span>
        </li>
      ))}
    </ol>
  )
}

function ErrorNotice({
  error,
  selfUrl,
  onDismiss,
  actions = [],
  onAction,
  disabled,
  remembered,
}: {
  error: TransportError
  selfUrl: string
  onDismiss: () => void
  /** Otros métodos que vale la pena probar (cada botón abre su lista en el mismo clic) */
  actions?: readonly ErrorAction[]
  onAction?: (method: HwMethod) => void
  disabled?: boolean
  remembered?: readonly string[]
}) {
  const copy = canCopyDiagnostic(error)
  return (
    <Notice level="bad" title={error.message} onDismiss={onDismiss}>
      {error.steps?.length ? (
        <NumberedSteps items={error.steps} className="mt-1.5" />
      ) : (
        error.hint
      )}
      {error.code === 'blocked-policy' && (
        <div>
          <OpenLink href={selfUrl} />
        </div>
      )}
      {(actions.length > 0 || copy) && (
        <div className="mt-2.5 flex flex-wrap items-center gap-2">
          {actions.map((a) => (
            <Button
              key={a.method}
              size="sm"
              variant={a.primary ? 'primary' : 'secondary'}
              disabled={disabled}
              onClick={() => onAction?.(a.method)}
            >
              {a.label}
            </Button>
          ))}
          {copy && <CopyDiagnosticButton remembered={remembered} />}
        </div>
      )}
      {error.detail && (
        <details className="mt-2 text-[12px]">
          <summary className={`w-fit cursor-pointer rounded-[4px] text-fg-3 select-none hover:text-fg-2 ${focusRing}`}>Detalle técnico</summary>
          <p className="mt-1 font-mono text-[11.5px] break-words text-fg-2">{error.detail}</p>
        </details>
      )}
    </Notice>
  )
}

function GuideSection({ env }: { env: Env }) {
  const tabs = guideTabs(env.os)
  const [tab, setTab] = useState<GuideOs>(tabs[0].id)
  const baseId = useId()
  const refs = useRef<(HTMLButtonElement | null)[]>([])

  function onTabKey(e: KeyboardEvent<HTMLDivElement>) {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return
    e.preventDefault()
    const i = tabs.findIndex((t) => t.id === tab)
    const next = (i + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length
    setTab(tabs[next].id)
    refs.current[next]?.focus()
  }

  return (
    <section className="rounded-md border border-border">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-3 py-1.5">
        <h3 className="text-[13px] font-semibold">Pasos para conectar el módulo Bluetooth</h3>
        <div role="tablist" aria-label="Sistema operativo" className="flex gap-1" onKeyDown={onTabKey}>
          {tabs.map((t, i) => {
            const selected = t.id === tab
            return (
              <button
                key={t.id}
                ref={(el) => {
                  refs.current[i] = el
                }}
                type="button"
                role="tab"
                id={`${baseId}-tab-${t.id}`}
                aria-selected={selected}
                aria-controls={`${baseId}-panel`}
                tabIndex={selected ? 0 : -1}
                onClick={() => setTab(t.id)}
                className={`h-7 rounded-md px-2.5 text-[12px] font-medium transition-colors duration-150 ${focusRing} ${
                  selected ? 'bg-surface-2 text-fg' : 'text-fg-3 hover:text-fg'
                }`}
              >
                {t.label}
                {t.id === env.os && <span className="sr-only"> (tu sistema)</span>}
              </button>
            )
          })}
        </div>
      </div>
      <div
        role="tabpanel"
        id={`${baseId}-panel`}
        aria-labelledby={`${baseId}-tab-${tab}`}
        className="px-3 py-3 text-[13px] text-fg-2"
      >
        <OsGuide os={tab} />
      </div>
    </section>
  )
}

function Disclosure({ title, children }: { title: string; children: ReactNode }) {
  return (
    <details className="group rounded-md border border-border">
      <summary
        className={`flex h-10 cursor-pointer list-none items-center gap-2 px-3 text-[13px] font-semibold select-none [&::-webkit-details-marker]:hidden ${focusRing}`}
      >
        <IconChevron className="text-fg-3 transition-transform duration-150 group-open:rotate-90" />
        {title}
      </summary>
      <div className="border-t border-border px-3 py-3 text-[13px] text-fg-2">{children}</div>
    </details>
  )
}

// ------------------------------------------------------------- vista de ayuda

interface HelpAction {
  key: string
  label: string
  kind: HwMethod
  opts?: ConnectOptions
}

function HelpView({
  method,
  env,
  busy,
  progress,
  error,
  selfUrl,
  remembered,
  baud,
  onBack,
  onAction,
  onCancel,
  onDismissError,
}: {
  method: HwMethod
  env: Env
  busy: string | null
  progress: string | null
  error: TransportError | null
  selfUrl: string
  remembered: readonly string[]
  baud: number
  onBack: () => void
  onAction: (key: string, kind: HwMethod, opts?: ConnectOptions) => void
  onCancel: () => void
  onDismissError: () => void
}) {
  const content = notFoundContent(method, env.os)
  const helpBle: HelpAction = { key: 'help-ble', label: TRY_LABEL.ble, kind: 'ble' }
  const helpAny: HelpAction = { key: 'help-any', label: 'Ver todos los puertos', kind: 'serial', opts: { mode: 'any', baud } }
  const actions: HelpAction[] =
    method === 'bluetooth'
      ? [
          // En Mac la lista clásica vacía suele ser un BT04-A: Bluetooth LE es lo principal
          ...(env.os === 'mac' ? [helpBle, helpAny] : [helpAny, helpBle]),
          { key: 'help-retry', label: 'Buscar de nuevo', kind: 'bluetooth', opts: { mode: 'bluetooth' } },
        ]
      : method === 'ble'
        ? [
            { key: 'help-retry', label: 'Buscar de nuevo', kind: 'ble' },
            { key: 'help-bt', label: TRY_LABEL.bluetooth, kind: 'bluetooth', opts: { mode: 'bluetooth' } },
          ]
        : [
            { key: 'help-retry', label: 'Buscar de nuevo', kind: 'serial', opts: { mode: 'any', baud } },
            { key: 'help-bt', label: TRY_LABEL.bluetooth, kind: 'bluetooth', opts: { mode: 'bluetooth' } },
          ]
  const usable = actions.filter((a) => methodAvailability(env, a.kind).ok)

  return (
    <div className="space-y-4 p-4">
      <button
        type="button"
        onClick={onBack}
        className={`-ml-1 inline-flex h-7 items-center gap-1.5 rounded-md px-1.5 text-[12px] font-medium text-fg-2 hover:bg-surface-2 hover:text-fg ${focusRing}`}
      >
        <IconBack width={14} height={14} />
        Volver a los métodos
      </button>

      {error && <ErrorNotice error={error} selfUrl={selfUrl} onDismiss={onDismissError} remembered={remembered} />}

      <section className="rounded-md border border-warn/35 bg-warn/10 px-4 py-3">
        <h3 className="text-[14px] font-semibold text-fg">{content.title}</h3>
        <p className="mt-1 leading-relaxed text-fg-2">
          No se eligió ningún dispositivo. {content.intro}
        </p>
      </section>

      <section>
        <h3 className="text-[13px] font-semibold">Revisa</h3>
        <ul className="mt-2 divide-y divide-border rounded-md border border-border">
          {content.checks.map((c, i) => (
            <li key={i} className="flex gap-3 px-3 py-2.5 leading-relaxed text-fg-2">
              <span className="mt-px grid h-5 w-5 shrink-0 place-items-center rounded-[4px] border border-border font-mono text-[11px] text-fg-2">
                {i + 1}
              </span>
              <span className="min-w-0">{c}</span>
            </li>
          ))}
        </ul>
      </section>

      {usable.length > 0 && (
        <div>
          <div className="flex flex-wrap gap-2">
            {usable.map((a, i) => (
              <Button
                key={a.key}
                size="sm"
                variant={i === 0 ? 'primary' : 'secondary'}
                busy={busy === a.key}
                disabled={!!busy && busy !== a.key}
                onClick={() => onAction(a.key, a.kind, a.opts)}
              >
                {busy === a.key ? 'Conectando…' : a.label}
              </Button>
            ))}
          </div>
          {busy && usable.some((a) => a.key === busy) && <ConnectingLine text={progress} onCancel={onCancel} />}
        </div>
      )}

      <GuideSection env={env} />
      {method !== 'serial' && (
        <Disclosure title="¿Qué módulo tengo?">
          <ModuleIdentify />
        </Disclosure>
      )}
    </div>
  )
}
