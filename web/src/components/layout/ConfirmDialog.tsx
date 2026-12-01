import { AnimatePresence, motion } from 'framer-motion'
import { useEffect, useId, useRef, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Button } from './Button'

interface Props {
  open: boolean
  title: string
  children?: ReactNode
  confirmLabel: string
  danger?: boolean
  onConfirm: () => void
  onCancel: () => void
}

/** Diálogo de confirmación propio (en lugar de confirm() del navegador). */
export function ConfirmDialog({ open, title, children, confirmLabel, danger = false, onConfirm, onCancel }: Props) {
  return createPortal(
    <AnimatePresence>
      {open && (
        <Body key="dlg" title={title} confirmLabel={confirmLabel} danger={danger} onConfirm={onConfirm} onCancel={onCancel}>
          {children}
        </Body>
      )}
    </AnimatePresence>,
    document.body,
  )
}

function Body({ title, children, confirmLabel, danger, onConfirm, onCancel }: Omit<Props, 'open'>) {
  const id = useId()
  const cancelRef = useRef<HTMLButtonElement>(null)
  const boxRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null
    cancelRef.current?.focus()
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCancel()
      if (e.key === 'Tab') {
        const els = [...(boxRef.current?.querySelectorAll<HTMLElement>('button') ?? [])]
        if (!els.length) return
        const first = els[0]
        const last = els[els.length - 1]
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault()
          last.focus()
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault()
          first.focus()
        }
      }
    }
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
      prev?.focus?.()
    }
  }, [onCancel])

  return (
    <motion.div
      className="fixed inset-0 z-[80] grid place-items-center bg-black/60 p-4"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.15, ease: 'easeOut' }}
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) onCancel()
      }}
    >
      <motion.div
        ref={boxRef}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={id}
        className="w-full max-w-[400px] rounded-md border border-border-strong bg-surface"
        initial={{ y: 8 }}
        animate={{ y: 0 }}
        exit={{ y: 8 }}
        transition={{ duration: 0.18, ease: 'easeOut' }}
      >
        <div className="p-4">
          <h2 id={id} className="text-[16px] font-semibold text-fg">
            {title}
          </h2>
          {children && <div className="mt-1.5 text-[13px] leading-relaxed text-fg-2">{children}</div>}
        </div>
        <div className="flex justify-end gap-2 border-t border-border px-4 py-3">
          <Button ref={cancelRef} variant="secondary" onClick={onCancel}>
            Cancelar
          </Button>
          <Button variant={danger ? 'danger' : 'primary'} filled={danger} onClick={onConfirm}>
            {confirmLabel}
          </Button>
        </div>
      </motion.div>
    </motion.div>
  )
}
