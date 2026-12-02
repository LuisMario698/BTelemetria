import type { ButtonHTMLAttributes, ReactNode, Ref } from 'react'

/** Variantes de DESIGN.md */
export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger'

const styles: Record<ButtonVariant, string> = {
  primary:
    'border-accent bg-accent text-on-accent hover:border-accent-hover hover:bg-accent-hover disabled:border-border disabled:bg-surface-2 disabled:text-fg-3',
  secondary:
    'border-border bg-surface-2 text-fg hover:border-border-strong hover:bg-surface-3 disabled:text-fg-3 disabled:hover:border-border disabled:hover:bg-surface-2',
  ghost: 'border-transparent text-fg-2 hover:bg-surface-2 hover:text-fg disabled:text-fg-3 disabled:hover:bg-transparent',
  danger:
    'border-bad/70 text-bad hover:bg-bad/10 disabled:border-border disabled:text-fg-3 disabled:hover:bg-transparent',
}

/** Rojo relleno: solo para el paro de emergencia */
const dangerFilled =
  'border-bad bg-bad text-on-accent hover:border-bad-hover hover:bg-bad-hover disabled:border-border disabled:bg-surface-2 disabled:text-fg-3'

interface Props extends ButtonHTMLAttributes<HTMLButtonElement> {
  ref?: Ref<HTMLButtonElement>
  variant?: ButtonVariant
  size?: 'sm' | 'md'
  icon?: ReactNode
  /** Rellena la variante danger (paro de emergencia) */
  filled?: boolean
  /** Botón cuadrado solo con ícono: requiere aria-label */
  iconOnly?: boolean
  /**
   * Acción en curso: conserva su color y el foco (no se ve como deshabilitado),
   * anuncia aria-busy y no responde al clic
   */
  busy?: boolean
}

export function Button({
  variant = 'secondary',
  size = 'md',
  icon,
  filled = false,
  iconOnly = false,
  busy = false,
  className = '',
  children,
  onClick,
  ...rest
}: Props) {
  const sm = size === 'sm'
  const sz = iconOnly ? (sm ? 'h-7 w-7' : 'h-8 w-8') : sm ? 'h-7 px-2.5 text-[12px]' : 'h-8 px-3 text-[13px]'
  const look = variant === 'danger' && filled ? dangerFilled : styles[variant]
  return (
    <button
      type="button"
      className={`inline-flex shrink-0 items-center justify-center gap-1.5 rounded-md border font-medium whitespace-nowrap transition-colors duration-150 ease-out select-none disabled:cursor-not-allowed ${busy ? 'cursor-progress' : ''} ${sz} ${look} ${className}`}
      aria-busy={busy || undefined}
      aria-disabled={busy || undefined}
      onClick={busy ? undefined : onClick}
      {...rest}
    >
      {icon}
      {children}
    </button>
  )
}
