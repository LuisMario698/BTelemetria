import { AnimatePresence, motion } from 'framer-motion'
import { useEffect, useRef, useState } from 'react'
import { connect, disconnect } from '../../lib/link'
import type { TransportKind } from '../../lib/transport/Transport'
import { isWebSerialSupported } from '../../lib/transport/WebSerialTransport'
import { useAppStore } from '../../store/useAppStore'
import { Button } from '../layout/Button'
import { IconBluetooth, IconCpu, IconPlug, IconUsb } from '../layout/Icons'

const OPTIONS: { kind: TransportKind; title: string; desc: string; icon: typeof IconBluetooth }[] = [
  {
    kind: 'bluetooth',
    title: 'Bluetooth (HC-05)',
    desc: 'Directo por RFCOMM/SPP. Empareja el HC-05 en Windows primero (PIN 1234).',
    icon: IconBluetooth,
  },
  {
    kind: 'serial',
    title: 'Puerto COM / USB',
    desc: 'El COM virtual del HC-05 emparejado o el cable USB del Nano.',
    icon: IconUsb,
  },
  {
    kind: 'simulator',
    title: 'Simulador',
    desc: 'Carrito virtual en una pista, para probar sin hardware.',
    icon: IconCpu,
  },
]

export function ConnectButton() {
  const status = useAppStore((s) => s.status)
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const supported = isWebSerialSupported()

  useEffect(() => {
    if (!open) return
    const close = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false)
    }
    window.addEventListener('pointerdown', close)
    return () => window.removeEventListener('pointerdown', close)
  }, [open])

  if (status === 'connected') {
    return (
      <Button variant="outline" onClick={() => void disconnect()} icon={<IconPlug />}>
        Desconectar
      </Button>
    )
  }

  return (
    <div ref={ref} className="relative">
      <Button
        variant="primary"
        onClick={() => setOpen((o) => !o)}
        disabled={status === 'connecting'}
        icon={<IconBluetooth />}
        aria-expanded={open}
      >
        {status === 'connecting' ? 'Conectando…' : 'Conectar'}
      </Button>
      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, y: -6, rotateX: -12 }}
            animate={{ opacity: 1, y: 0, rotateX: 0 }}
            exit={{ opacity: 0, y: -6, rotateX: -12 }}
            transition={{ duration: 0.16 }}
            style={{ transformOrigin: 'top right', transformPerspective: 800 }}
            className="glass absolute right-0 z-50 mt-2 w-80 rounded-xl p-1.5"
          >
            {OPTIONS.map((o) => {
              const disabled = o.kind !== 'simulator' && !supported
              return (
                <button
                  key={o.kind}
                  type="button"
                  disabled={disabled}
                  onClick={() => {
                    setOpen(false)
                    void connect(o.kind)
                  }}
                  className="flex w-full items-start gap-3 rounded-lg p-2.5 text-left transition hover:bg-white/[0.06] disabled:opacity-40"
                >
                  <span className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-tele/10 text-tele">
                    <o.icon />
                  </span>
                  <span>
                    <span className="block text-sm font-semibold">{o.title}</span>
                    <span className="block text-xs leading-snug text-ink-400">{o.desc}</span>
                  </span>
                </button>
              )
            })}
            {!supported && (
              <p className="px-2.5 pt-1 pb-2 text-xs text-warn">
                Tu navegador no tiene Web Serial. Abre esta página en Chrome o Edge de escritorio.
              </p>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}
