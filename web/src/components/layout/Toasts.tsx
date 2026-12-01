import { AnimatePresence, motion } from 'framer-motion'
import { useAppStore } from '../../store/useAppStore'
import { IconX } from './Icons'

export function Toasts() {
  const toasts = useAppStore((s) => s.toasts)
  const dismiss = useAppStore((s) => s.dismissToast)
  return (
    <div className="pointer-events-none fixed right-4 bottom-4 z-50 flex w-80 flex-col gap-2" aria-live="polite">
      <AnimatePresence initial={false}>
        {toasts.map((t) => (
          <motion.div
            key={t.id}
            layout
            initial={{ opacity: 0, x: 40, rotateY: -20 }}
            animate={{ opacity: 1, x: 0, rotateY: 0 }}
            exit={{ opacity: 0, x: 40 }}
            style={{ transformPerspective: 700 }}
            className={`glass pointer-events-auto flex items-start gap-2.5 rounded-xl border-l-2 px-3 py-2.5 text-[13px] ${
              t.kind === 'error' ? 'border-l-bad' : t.kind === 'success' ? 'border-l-ok' : 'border-l-tele'
            }`}
          >
            <span className="flex-1 leading-snug">{t.text}</span>
            <button type="button" onClick={() => dismiss(t.id)} className="text-ink-400 hover:text-ink-100" aria-label="Cerrar">
              <IconX width={14} height={14} />
            </button>
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  )
}
