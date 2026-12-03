import { useEffect, useRef, useState } from 'react'
import { clearConsole, useConsoleLines } from '../../hooks/useConsoleLines'
import type { ConsoleLine } from '../../lib/consoleLog'
import { send } from '../../lib/link'
import { cmd } from '../../lib/protocol/commands'
import { useAppStore } from '../../store/useAppStore'
import { CopyDiagnosticButton } from '../connection/CopyDiagnosticButton'
import { Button } from '../layout/Button'
import { Switch } from '../layout/Controls'
import { IconSend, IconTrash } from '../layout/Icons'
import { Panel } from '../layout/Panel'

const QUICK = ['GET', 'PING,1', 'SAVE', 'LOAD', 'DEF', 'START', 'START,3000', 'STOP', 'RATE,8', 'RATE,20', 'SET,kp,0.08']

const DIR_STYLE: Record<ConsoleLine['dir'], string> = {
  in: 'text-fg',
  out: 'text-accent',
  err: 'text-bad',
  info: 'text-fg-2',
}
const DIR_TAG: Record<ConsoleLine['dir'], string> = { in: 'RX', out: 'TX', err: 'ERR', info: 'INFO' }
const DIR_NAME: Record<ConsoleLine['dir'], string> = { in: 'recibido', out: 'enviado', err: 'error', info: 'aviso' }

const timeFmt = new Intl.DateTimeFormat('es-MX', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false })

export function SerialConsole() {
  const connected = useAppStore((s) => s.status === 'connected')
  const [hideTelemetry, setHideTelemetry] = useState(true)
  const [paused, setPaused] = useState(false)
  const [input, setInput] = useState('')
  const lines = useConsoleLines(hideTelemetry, paused)
  const history = useRef<string[]>([])
  const histIdx = useRef(-1)
  /** Lo que se estaba escribiendo antes de recorrer el historial */
  const draft = useRef('')
  const scroller = useRef<HTMLDivElement>(null)
  const stick = useRef(true)

  useEffect(() => {
    const el = scroller.current
    if (el && stick.current) el.scrollTop = el.scrollHeight
  }, [lines])

  const submit = () => {
    const text = input.trim().replace(/^\$/, '')
    if (!text) return
    history.current = [text, ...history.current.filter((h) => h !== text)].slice(0, 30)
    histIdx.current = -1
    draft.current = ''
    void send(cmd.raw(text))
    setInput('')
  }

  return (
    <div className="h-full min-h-[480px] p-3">
      <Panel
        title="Consola serial"
        meta={<span className="text-[11px] text-fg-3">el checksum se agrega solo</span>}
        className="h-full"
        bodyClassName="flex flex-col gap-3"
        actions={
          <>
            <Switch checked={hideTelemetry} onChange={setHideTelemetry} label="Ocultar telemetría" title="Oculta las tramas $T" />
            <Switch checked={paused} onChange={setPaused} label="Pausar" />
            <CopyDiagnosticButton compact />
            {/* En pantallas angostas solo el ícono: así cabe junto a "Diagnóstico" */}
            <Button size="sm" variant="ghost" onClick={clearConsole} icon={<IconTrash width={14} height={14} />} aria-label="Limpiar" title="Limpiar">
              <span className="max-sm:hidden">Limpiar</span>
            </Button>
          </>
        }
      >
        <div
          ref={scroller}
          onScroll={(e) => {
            const el = e.currentTarget
            stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 30
          }}
          className="scroll-thin num min-h-0 flex-1 overflow-y-auto rounded-[4px] border border-border bg-bg px-3 pt-2 pb-3 text-[12px] leading-[20px]"
          role="log"
          aria-label="Mensajes del enlace"
          tabIndex={0}
        >
          {lines.length === 0 && (
            <div className="grid h-full place-items-center text-center font-sans text-[13px] text-fg-2">
              {connected ? 'Sin mensajes todavía.' : 'Sin mensajes. Conecta el carrito para ver lo que envía y recibe.'}
            </div>
          )}
          {lines.map((l) => (
            <div key={l.id} className={`flex gap-3 whitespace-pre-wrap ${DIR_STYLE[l.dir]}`}>
              <span className="shrink-0 text-fg-3">{timeFmt.format(l.time)}</span>
              <span className="w-[4ch] shrink-0 text-[11px] text-fg-3" title={DIR_NAME[l.dir]}>
                {DIR_TAG[l.dir]}
              </span>
              <span className="min-w-0 break-all">{l.text}</span>
            </div>
          ))}
        </div>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Comandos rápidos">
          {QUICK.map((q) => (
            <button
              key={q}
              type="button"
              disabled={!connected}
              onClick={() => void send(cmd.raw(q))}
              className="num h-7 rounded-[4px] border border-border bg-surface-2 px-2 text-[12px] text-fg-2 transition-colors hover:border-border-strong hover:text-fg disabled:cursor-not-allowed disabled:text-fg-3 disabled:hover:border-border"
            >
              {q}
            </button>
          ))}
        </div>
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            submit()
          }}
        >
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
                e.preventDefault()
                const h = history.current
                const prev = histIdx.current
                const next = Math.max(-1, Math.min(h.length - 1, prev + (e.key === 'ArrowUp' ? 1 : -1)))
                if (next === prev) return
                if (prev === -1) draft.current = input
                histIdx.current = next
                setInput(next >= 0 ? h[next] : draft.current)
              }
            }}
            placeholder={connected ? 'SET,kp,0.09  (↑ ↓ historial)' : 'Conecta el carrito para enviar comandos'}
            disabled={!connected}
            autoComplete="off"
            spellCheck={false}
            className="num h-8 min-w-0 flex-1 rounded-md border border-border bg-surface-2 px-3 text-[13px] text-fg transition-colors placeholder:text-fg-3 hover:border-border-strong disabled:cursor-not-allowed disabled:hover:border-border"
            aria-label="Comando (sin $ ni checksum)"
          />
          <Button type="submit" variant="primary" disabled={!connected || !input.trim()} icon={<IconSend width={14} height={14} />}>
            Enviar
          </Button>
        </form>
      </Panel>
    </div>
  )
}
