import type { ReactNode } from 'react'
import { Tip } from './Tooltip'

export type Tone = 'ok' | 'warn' | 'bad' | 'neutral' | 'accent'

const BADGE: Record<Tone, string> = {
  ok: 'bg-ok/12 text-ok',
  warn: 'bg-warn/12 text-warn',
  bad: 'bg-bad/12 text-bad-text',
  accent: 'bg-accent/12 text-accent',
  neutral: 'bg-surface-2 text-fg-2',
}

const DOT: Record<Tone, string> = {
  ok: 'bg-ok',
  warn: 'bg-warn',
  bad: 'bg-bad',
  accent: 'bg-accent',
  neutral: 'bg-fg-3',
}

/** Insignia rectangular (radio 4 px, fondo al 12 % del color de estado). */
export function Badge({ tone = 'neutral', dot = false, icon, children, className = '' }: {
  tone?: Tone
  dot?: boolean
  icon?: ReactNode
  children: ReactNode
  className?: string
}) {
  return (
    <span
      className={`inline-flex h-[22px] shrink-0 items-center gap-1.5 rounded-[4px] px-2 text-[12px] leading-none font-medium whitespace-nowrap ${BADGE[tone]} ${className}`}
    >
      {dot && <span className={`h-2 w-2 shrink-0 rounded-full ${DOT[tone]}`} aria-hidden />}
      {icon}
      {children}
    </span>
  )
}

/** Punto de estado de 8 px */
export function StatusDot({ tone }: { tone: Tone }) {
  return <span className={`inline-block h-2 w-2 shrink-0 rounded-full ${DOT[tone]}`} aria-hidden />
}

/** Tecla de atajo */
export function Kbd({ children }: { children: ReactNode }) {
  return (
    <kbd className="inline-flex h-[18px] items-center rounded-[4px] border border-border-strong px-1 font-mono text-[11px] leading-none text-fg-2">
      {children}
    </kbd>
  )
}

export interface SegmentOption<T extends string> {
  value: T
  label: ReactNode
  /** Descripción en tooltip */
  hint?: string
}

/** Control segmentado. `value` null = ninguno activo. */
export function Segmented<T extends string>({
  options,
  value,
  onChange,
  disabled = false,
  label,
  size = 'sm',
  className = '',
}: {
  options: SegmentOption<T>[]
  value: T | null
  onChange: (v: T) => void
  disabled?: boolean
  label: string
  size?: 'xs' | 'sm'
  className?: string
}) {
  const h = size === 'xs' ? 'h-6 px-2 text-[12px]' : 'h-7 px-2.5 text-[12px]'
  return (
    <div role="group" aria-label={label} className={`inline-flex rounded-md border border-border bg-bg p-0.5 ${className}`}>
      {options.map((o) => {
        const active = o.value === value
        const btn = (
          <button
            key={o.value}
            type="button"
            disabled={disabled}
            aria-pressed={active}
            onClick={() => onChange(o.value)}
            className={`${h} flex-1 rounded-[4px] font-medium whitespace-nowrap transition-colors duration-150 disabled:cursor-not-allowed ${
              active
                ? 'bg-surface-2 text-fg shadow-[inset_0_0_0_1px_var(--color-border-strong)]'
                : 'text-fg-2 hover:text-fg disabled:text-fg-3 disabled:hover:text-fg-3'
            }`}
          >
            {o.label}
          </button>
        )
        return o.hint ? (
          <Tip key={o.value} content={o.hint} className="flex-1">
            {btn}
          </Tip>
        ) : (
          btn
        )
      })}
    </div>
  )
}

/** Interruptor accesible (role="switch") */
export function Switch({
  checked,
  onChange,
  label,
  disabled = false,
  title,
}: {
  checked: boolean
  onChange: (v: boolean) => void
  label: string
  disabled?: boolean
  title?: string
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      title={title}
      onClick={() => onChange(!checked)}
      className="group inline-flex h-7 items-center gap-2 rounded-md px-1 text-[12px] text-fg-2 select-none hover:text-fg disabled:cursor-not-allowed disabled:text-fg-3"
    >
      <span
        aria-hidden
        className={`relative h-4 w-7 shrink-0 rounded-full border transition-colors duration-150 ${
          checked ? 'border-accent bg-accent' : 'border-border-strong bg-surface-2'
        }`}
      >
        <span
          className={`absolute top-1/2 h-2.5 w-2.5 -translate-y-1/2 rounded-full transition-[left] duration-150 ease-out ${
            checked ? 'left-[14px] bg-on-accent' : 'left-[2px] bg-fg-2'
          }`}
        />
      </span>
      {label}
    </button>
  )
}
