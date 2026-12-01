import { motion, useMotionTemplate, useMotionValue, useReducedMotion, useSpring, useTransform } from 'framer-motion'
import type { ReactNode } from 'react'

interface Props {
  title?: ReactNode
  subtitle?: ReactNode
  actions?: ReactNode
  className?: string
  bodyClassName?: string
  children: ReactNode
  /** Inclinación máxima en grados */
  tilt?: number
  accent?: 'tele' | 'pcb' | 'none'
}

/** Tarjeta de vidrio que se inclina en 3D siguiendo el mouse, con un reflejo. */
export function TiltCard({
  title,
  subtitle,
  actions,
  className = '',
  bodyClassName = '',
  children,
  tilt = 5,
  accent = 'none',
}: Props) {
  const reduce = useReducedMotion() || tilt === 0
  const mx = useMotionValue(0.5)
  const my = useMotionValue(0.5)
  const spring = { stiffness: 220, damping: 22, mass: 0.6 }
  const rotateX = useSpring(useTransform(my, [0, 1], [tilt, -tilt]), spring)
  const rotateY = useSpring(useTransform(mx, [0, 1], [-tilt, tilt]), spring)
  const glareX = useTransform(mx, (v) => `${v * 100}%`)
  const glareY = useTransform(my, (v) => `${v * 100}%`)
  const glare = useMotionTemplate`radial-gradient(420px circle at ${glareX} ${glareY}, rgba(255,255,255,0.07), transparent 45%)`

  const accentLine =
    accent === 'tele'
      ? 'before:bg-gradient-to-r before:from-transparent before:via-tele/70 before:to-transparent'
      : accent === 'pcb'
        ? 'before:bg-gradient-to-r before:from-transparent before:via-pcb/80 before:to-transparent'
        : 'before:bg-transparent'

  return (
    <div style={{ perspective: 1100 }} className={className}>
      <motion.section
        onPointerMove={(e) => {
          if (reduce) return
          const r = e.currentTarget.getBoundingClientRect()
          mx.set((e.clientX - r.left) / r.width)
          my.set((e.clientY - r.top) / r.height)
        }}
        onPointerLeave={() => {
          mx.set(0.5)
          my.set(0.5)
        }}
        style={reduce ? undefined : { rotateX, rotateY, transformStyle: 'preserve-3d' }}
        className={`glass relative flex h-full flex-col overflow-hidden rounded-2xl before:absolute before:inset-x-6 before:top-0 before:h-px ${accentLine}`}
      >
        <motion.div aria-hidden className="pointer-events-none absolute inset-0" style={{ background: glare }} />
        {(title || actions) && (
          <header className="relative flex items-center justify-between gap-3 px-4 pt-3 pb-2">
            <div className="min-w-0">
              <h2 className="truncate text-[13px] font-semibold tracking-wide text-ink-100">{title}</h2>
              {subtitle && <p className="truncate text-[11px] text-ink-400">{subtitle}</p>}
            </div>
            {actions && <div className="flex shrink-0 items-center gap-1.5">{actions}</div>}
          </header>
        )}
        <div className={`relative min-h-0 flex-1 px-4 pb-4 ${bodyClassName}`} style={reduce ? undefined : { transform: 'translateZ(24px)' }}>
          {children}
        </div>
      </motion.section>
    </div>
  )
}
