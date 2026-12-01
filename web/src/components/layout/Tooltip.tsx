import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { IconInfo } from './Icons'

interface TipProps {
  content: ReactNode
  children: ReactNode
  className?: string
  /** Lado preferido; se voltea si no cabe */
  side?: 'top' | 'bottom'
}

/**
 * Tooltip opaco que aparece al pasar el mouse o al enfocar con teclado.
 * Se dibuja en un portal (no lo recorta el scroll de los paneles).
 */
export function Tip({ content, children, className = '', side = 'top' }: TipProps) {
  const id = useId()
  const anchor = useRef<HTMLSpanElement>(null)
  const tip = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const show = useCallback(() => {
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => setOpen(true), 250)
  }, [])
  const hide = useCallback(() => {
    if (timer.current) clearTimeout(timer.current)
    setOpen(false)
    setPos(null)
  }, [])

  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current)
  }, [])

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && hide()
    window.addEventListener('keydown', onKey)
    window.addEventListener('scroll', hide, true)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('scroll', hide, true)
    }
  }, [open, hide])

  useLayoutEffect(() => {
    if (!open || !anchor.current || !tip.current) return
    const a = anchor.current.getBoundingClientRect()
    const t = tip.current.getBoundingClientRect()
    const m = 8
    let top = side === 'top' ? a.top - t.height - 6 : a.bottom + 6
    if (side === 'top' && top < m) top = a.bottom + 6
    if (side === 'bottom' && top + t.height > window.innerHeight - m) top = a.top - t.height - 6
    const left = Math.min(Math.max(m, a.left + a.width / 2 - t.width / 2), window.innerWidth - t.width - m)
    setPos({ left, top })
  }, [open, side])

  return (
    <span
      ref={anchor}
      className={`inline-flex ${className}`}
      onMouseEnter={show}
      onMouseLeave={hide}
      onFocus={show}
      onBlur={hide}
      aria-describedby={open ? id : undefined}
    >
      {children}
      {open &&
        createPortal(
          <div
            ref={tip}
            id={id}
            role="tooltip"
            className="pointer-events-none fixed z-[70] max-w-[280px] rounded-md border border-border-strong bg-surface-2 px-2.5 py-1.5 text-[12px] leading-snug text-fg-2"
            style={pos ? { left: pos.left, top: pos.top } : { left: -9999, top: -9999 }}
          >
            {content}
          </div>,
          document.body,
        )}
    </span>
  )
}

/** Botón "i" con la ayuda de un control */
export function InfoTip({ text, label, description }: { text: ReactNode; label: string; description?: string }) {
  const desc = description ?? (typeof text === 'string' ? text : undefined)
  return (
    <Tip content={text}>
      <button
        type="button"
        aria-label={desc ? `Ayuda de ${label}: ${desc}` : `Ayuda de ${label}`}
        className="grid h-5 w-5 place-items-center rounded-[4px] text-fg-3 transition-colors hover:text-fg-2"
      >
        <IconInfo width={14} height={14} />
      </button>
    </Tip>
  )
}
