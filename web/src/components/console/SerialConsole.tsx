import { useEffect, useRef, useState } from 'react'
import { consoleLog, type ConsoleLine } from '../../lib/consoleLog'
import { send } from '../../lib/link'
import { cmd } from '../../lib/protocol/commands'
import { useAppStore } from '../../store/useAppStore'
import { Button } from '../layout/Button'
import { IconSend, IconTrash } from '../layout/Icons'
import { TiltCard } from '../layout/TiltCard'

const QUICK = ['GET', 'PING,1', 'SAVE', 'LOAD', 'DEF', 'START', 'START,3000', 'STOP', 'RATE,8', 'RATE,20', 'SET,kp,0.08']

const DIR_STYLE: Record<ConsoleLine['dir'], string> = {
  in: 'text-ink-100',
  out: 'text-tele',
  err: 'text-bad',
  info: 'text-gold',
}
const DIR_ARROW: Record<ConsoleLine['dir'], string> = { in: '←', out: '→', err: '✕', info: '•' }

export function SerialConsole() {
  const connected = useAppStore((s) => s.status === 'connected')
  const [lines, setLines] = useState<ConsoleLine[]>([])
  const [hideTelemetry, setHideTelemetry] = useState(true)
  const [paused, setPaused] = useState(false)
  const [input, setInput] = useState('')
  const history = useRef<string[]>([])
  const histIdx = useRef(-1)
  const scroller = useRef<HTMLDivElement>(null)
  const stick = useRef(true)

  useEffect(() => {
    let raf = 0
    let seen = -1
    let last = 0
    const loop = (t: number) => {
      raf = requestAnimationFrame(loop)
      if (paused || t - last < 100 || consoleLog.version === seen) return
      last = t
      seen = consoleLog.version
      setLines(consoleLog.lines.slice())
    }
    raf = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(raf)
  }, [paused])

  const visible = hideTelemetry ? lines.filter((l) => !l.telemetry) : lines.slice(-300)

  useEffect(() => {
    const el = scroller.current
    if (el && stick.current) el.scrollTop = el.scrollHeight
  }, [visible.length, lines])

  const submit = () => {
    const text = input.trim()
    if (!text) return
    history.current = [text, ...history.current.filter((h) => h !== text)].slice(0, 30)
    histIdx.current = -1
    void send(cmd.raw(text))
    setInput('')
  }

  return (
    <div className="h-full min-h-0 p-3">
      <TiltCard
        title="Consola serial"
        subtitle="Tramas crudas del enlace Bluetooth · los comandos se envían con checksum automático"
        tilt={0}
        className="h-full"
        bodyClassName="flex flex-col gap-3"
        actions={
          <>
            <label className="flex cursor-pointer items-center gap-1.5 text-[11px] text-ink-300 select-none">
              <input type="checkbox" className="accent-tele" checked={hideTelemetry} onChange={(e) => setHideTelemetry(e.target.checked)} />
              Ocultar $T
            </label>
            <label className="flex cursor-pointer items-center gap-1.5 text-[11px] text-ink-300 select-none">
              <input type="checkbox" className="accent-tele" checked={paused} onChange={(e) => setPaused(e.target.checked)} />
              Pausar
            </label>
            <Button size="sm" variant="ghost" onClick={() => consoleLog.clear()} icon={<IconTrash width={13} />}>
              Limpiar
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
          className="scroll-thin num min-h-0 flex-1 overflow-y-auto rounded-xl bg-black/50 p-3 text-[12px] leading-relaxed"
        >
          {visible.length === 0 && <div className="text-ink-600">Sin mensajes todavía…</div>}
          {visible.map((l) => (
            <div key={l.id} className={`flex gap-3 whitespace-pre-wrap ${DIR_STYLE[l.dir]}`}>
              <span className="shrink-0 text-ink-600">{new Date(l.time).toLocaleTimeString('es-MX', { hour12: false })}</span>
              <span className="shrink-0 text-ink-400">{DIR_ARROW[l.dir]}</span>
              <span className="break-all">{l.text}</span>
            </div>
          ))}
        </div>
        <div className="flex flex-wrap gap-1.5">
          {QUICK.map((q) => (
            <button
              key={q}
              type="button"
              disabled={!connected}
              onClick={() => void send(cmd.raw(q))}
              className="num rounded-md border border-white/10 bg-white/[0.03] px-2 py-1 text-[11px] text-ink-300 transition hover:border-tele/40 hover:text-tele disabled:opacity-40"
            >
              ${q}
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
                histIdx.current = Math.max(-1, Math.min(h.length - 1, histIdx.current + (e.key === 'ArrowUp' ? 1 : -1)))
                setInput(histIdx.current >= 0 ? h[histIdx.current] : '')
              }
            }}
            placeholder="SET,kp,0.09   ·   ↑ historial"
            disabled={!connected}
            className="num h-10 flex-1 rounded-lg border border-white/10 bg-black/40 px-3 text-sm outline-none focus:border-tele/60 disabled:opacity-40"
            aria-label="Comando"
          />
          <Button type="submit" variant="primary" disabled={!connected || !input.trim()} icon={<IconSend width={14} />}>
            Enviar
          </Button>
        </form>
      </TiltCard>
    </div>
  )
}
