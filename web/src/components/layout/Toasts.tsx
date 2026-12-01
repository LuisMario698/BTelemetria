import { AnimatePresence, motion } from 'framer-motion'
import { useAppStore } from '../../store/useAppStore'
import { IconAlert, IconCheck, IconInfo, IconX } from './Icons'

/** Avisos opacos abajo a la izquierda (no tapan Control ni Ajustes); como mucho tres. */
export function Toasts() {
  const toasts = useAppStore((s) => s.toasts)
  const dismiss = useAppStore((s) => s.dismissToast)
  return (
    <div className="pointer-events-none fixed bottom-3 left-3 z-50 flex w-[360px] max-w-[calc(100vw-24px)] flex-col gap-2" aria-live="polite">
      <AnimatePresence initial={false}>
        {toasts.map((t) => (
          <motion.div
            key={t.id}
            layout
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18, ease: 'easeOut' }}
            role={t.kind === 'error' ? 'alert' : 'status'}
            className="pointer-events-auto flex items-start gap-2.5 rounded-md border border-border-strong bg-surface-2 py-2.5 pr-2 pl-3 text-[13px] text-fg"
          >
            <span className={`mt-0.5 shrink-0 ${t.kind === 'error' ? 'text-bad' : t.kind === 'success' ? 'text-ok' : 'text-fg-2'}`}>
              {t.kind === 'error' ? <IconAlert /> : t.kind === 'success' ? <IconCheck /> : <IconInfo />}
            </span>
            <span className="flex-1 leading-snug">{t.text}</span>
            <button
              type="button"
              onClick={() => dismiss(t.id)}
              className="grid h-6 w-6 shrink-0 place-items-center rounded-[4px] text-fg-3 hover:bg-surface hover:text-fg"
              aria-label="Cerrar aviso"
            >
              <IconX width={14} height={14} />
            </button>
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  )
}
