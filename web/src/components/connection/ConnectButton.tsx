import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import { useCallback, useRef, useState } from 'react'
import { disconnect, dismissNoData, useLinkHealth } from '../../lib/link'
import type { NoDataDiagnosis } from '../../lib/transport/health'
import { useAppStore } from '../../store/useAppStore'
import { Button } from '../layout/Button'
import { ConnectDialog } from './ConnectDialog'
import { CopyDiagnosticButton } from './CopyDiagnosticButton'
import { IconAlert, IconBluetooth, IconClose, IconUnplug } from './icons'

/**
 * Botón de la barra superior: abre el diálogo de conexión o desconecta.
 * Mientras el tablero muestra la franja "Conectar el carrito" (la acción
 * primaria), este botón es secundario para no duplicar el llamado.
 */
export function ConnectButton() {
  const status = useAppStore((s) => s.status)
  const calloutVisible = useAppStore((s) => s.view === 'dashboard' && !s.replay && s.status !== 'connected')
  const noData = useLinkHealth((s) => s.noData)
  const [open, setOpen] = useState(false)
  const wrapRef = useRef<HTMLSpanElement>(null)

  // Al cerrar el diálogo, el foco regresa al botón que lo abrió
  const close = useCallback(() => {
    setOpen(false)
    requestAnimationFrame(() => wrapRef.current?.querySelector('button')?.focus())
  }, [])

  return (
    <span ref={wrapRef} className="relative inline-flex">
      {/* Cada rama con su key: al desconectar se monta otro botón y el foco no
          queda en "Conectar" (si no, Espacio, el reflejo de paro, abriría el diálogo) */}
      {status === 'connected' ? (
        <Button key="disconnect" variant="secondary" onClick={() => void disconnect()} icon={<IconUnplug />}>
          Desconectar
        </Button>
      ) : (
        <Button
          key="connect"
          variant={calloutVisible ? 'secondary' : 'primary'}
          onClick={() => setOpen(true)}
          disabled={status === 'connecting' && !open}
          icon={<IconBluetooth />}
          aria-haspopup="dialog"
          aria-expanded={open}
        >
          {status === 'connecting' ? 'Conectando…' : 'Conectar'}
        </Button>
      )}
      <AnimatePresence>{status === 'connected' && noData && <NoDataAlert key="nodata" diagnosis={noData} />}</AnimatePresence>
      <ConnectDialog open={open} onClose={close} />
    </span>
  )
}

/** Aviso bajo el botón: conectado, pero sin tramas válidas */
function NoDataAlert({ diagnosis }: { diagnosis: NoDataDiagnosis }) {
  const reduce = useReducedMotion()
  return (
    <motion.div
      role="alert"
      initial={{ opacity: 0, y: reduce ? 0 : -4 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.18, ease: 'easeOut' }}
      className="absolute top-full right-0 z-50 mt-2 w-[min(380px,calc(100vw-32px))] rounded-md border border-warn/40 bg-surface p-3 font-sans text-[12px] text-fg-2"
    >
      <div className="flex items-start gap-2">
        <IconAlert className="mt-0.5 shrink-0 text-warn" />
        <div className="min-w-0 flex-1">
          <div className="text-[13px] font-semibold text-fg">{diagnosis.title}</div>
          <p className="mt-0.5">Causas probables, de la más común a la menos:</p>
        </div>
        <button
          type="button"
          onClick={dismissNoData}
          aria-label="Ocultar aviso"
          className="-mt-1 -mr-1 grid h-6 w-6 shrink-0 place-items-center rounded-md text-fg-3 hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        >
          <IconClose width={14} height={14} />
        </button>
      </div>
      <ol className="mt-2 space-y-1.5 pl-6">
        {diagnosis.causes.map((c, i) => (
          <li key={i} className="list-decimal leading-relaxed marker:font-mono marker:text-fg-3">
            {c}
          </li>
        ))}
      </ol>
      <div className="mt-3 flex flex-wrap justify-end gap-2">
        <CopyDiagnosticButton className="mr-auto" />
        <Button size="sm" variant="ghost" onClick={dismissNoData}>
          Ocultar
        </Button>
        <Button size="sm" variant="secondary" onClick={() => void disconnect()}>
          Desconectar
        </Button>
      </div>
    </motion.div>
  )
}
