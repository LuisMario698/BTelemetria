import type { ButtonHTMLAttributes, ReactNode } from 'react'

type Variant = 'primary' | 'danger' | 'ghost' | 'outline' | 'success'

const styles: Record<Variant, string> = {
  primary:
    'bg-tele text-ink-950 hover:bg-tele-soft shadow-[0_0_24px_-6px_rgba(34,211,238,0.7)] disabled:shadow-none',
  danger: 'bg-pcb text-white hover:bg-pcb-soft shadow-[0_0_24px_-6px_rgba(229,57,53,0.8)] disabled:shadow-none',
  success: 'bg-ok text-ink-950 hover:brightness-110 shadow-[0_0_24px_-8px_rgba(52,211,153,0.8)]',
  outline: 'border border-white/12 bg-white/[0.03] text-ink-100 hover:bg-white/[0.08] hover:border-white/20',
  ghost: 'text-ink-300 hover:bg-white/[0.06] hover:text-ink-100',
}

interface Props extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant
  size?: 'sm' | 'md' | 'lg'
  icon?: ReactNode
}

export function Button({ variant = 'outline', size = 'md', icon, className = '', children, ...rest }: Props) {
  const sz = size === 'sm' ? 'h-7 px-2.5 text-xs' : size === 'lg' ? 'h-11 px-5 text-sm' : 'h-9 px-3.5 text-[13px]'
  return (
    <button
      type="button"
      className={`inline-flex items-center justify-center gap-1.5 rounded-lg font-semibold transition-all duration-150 active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-40 ${sz} ${styles[variant]} ${className}`}
      {...rest}
    >
      {icon}
      {children}
    </button>
  )
}
