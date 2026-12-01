import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Button } from './Button'
import { IconMore } from './Icons'

export interface MenuItem {
  label: string
  icon?: ReactNode
  onSelect: () => void
  disabled?: boolean
  danger?: boolean
}

/** Botón "⋯" con un menú de acciones secundarias */
export function Menu({ items, label, size = 'sm' }: { items: MenuItem[]; label: string; size?: 'sm' | 'md' }) {
  const [open, setOpen] = useState(false)
  const btn = useRef<HTMLSpanElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null)

  const close = (focusBack = true) => {
    setOpen(false)
    setPos(null)
    // Regresa el foco al botón solo si la acción no lo movió a otro control
    if (focusBack)
      requestAnimationFrame(() => {
        const a = document.activeElement
        if (!a || a === document.body || list.current?.contains(a)) btn.current?.querySelector('button')?.focus()
      })
  }

  useLayoutEffect(() => {
    if (!open || !btn.current || !list.current) return
    const a = btn.current.getBoundingClientRect()
    const l = list.current.getBoundingClientRect()
    let top = a.bottom + 4
    if (top + l.height > window.innerHeight - 8) top = a.top - l.height - 4
    const left = Math.min(Math.max(8, a.right - l.width), window.innerWidth - l.width - 8)
    setPos({ left, top })
    list.current.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus()
  }, [open])

  useEffect(() => {
    if (!open) return
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node
      if (!list.current?.contains(t) && !btn.current?.contains(t)) close(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close()
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault()
        const all = [...(list.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? [])]
        const i = all.indexOf(document.activeElement as HTMLButtonElement)
        const next = all[(i + (e.key === 'ArrowDown' ? 1 : -1) + all.length) % all.length]
        next?.focus()
      }
    }
    const onScroll = () => close(false)
    window.addEventListener('pointerdown', onDown)
    window.addEventListener('keydown', onKey)
    window.addEventListener('scroll', onScroll, true)
    return () => {
      window.removeEventListener('pointerdown', onDown)
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('scroll', onScroll, true)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  return (
    <span ref={btn} className="inline-flex">
      <Button
        variant="ghost"
        size={size}
        iconOnly
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => (open ? close() : setOpen(true))}
        icon={<IconMore />}
      />
      {open &&
        createPortal(
          <div
            ref={list}
            role="menu"
            aria-label={label}
            className="fixed z-[60] min-w-[200px] rounded-md border border-border-strong bg-surface-2 p-1"
            style={pos ? { left: pos.left, top: pos.top } : { left: -9999, top: -9999 }}
          >
            {items.map((it) => (
              <button
                key={it.label}
                type="button"
                role="menuitem"
                disabled={it.disabled}
                onClick={() => {
                  close()
                  it.onSelect()
                }}
                className={`flex h-8 w-full items-center gap-2 rounded-[4px] px-2 text-left text-[13px] whitespace-nowrap hover:bg-surface-3 focus-visible:bg-surface-3 focus-visible:outline-none disabled:cursor-not-allowed disabled:text-fg-3 disabled:hover:bg-transparent ${
                  it.danger ? 'text-bad-text' : 'text-fg'
                }`}
              >
                <span className="text-fg-3">{it.icon}</span>
                {it.label}
              </button>
            ))}
          </div>,
          document.body,
        )}
    </span>
  )
}
