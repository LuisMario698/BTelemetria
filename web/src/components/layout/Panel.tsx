import { useId, type ReactNode } from 'react'

interface Props {
  title?: ReactNode
  /** Texto corto junto al título (unidad, conteo…) */
  meta?: ReactNode
  /** Controles pequeños a la derecha del encabezado */
  actions?: ReactNode
  /** Pie fijo de 48 px (botones) */
  footer?: ReactNode
  /** padded: con margen · flush: sin margen · scroll: con margen y scroll interno */
  body?: 'padded' | 'flush' | 'scroll'
  className?: string
  bodyClassName?: string
  footerClassName?: string
  children?: ReactNode
}

/**
 * Panel plano (DESIGN.md): fondo surface, borde de 1 px, radio 6 px, sin sombra.
 * Encabezado de 40 px con título 13/600 y línea inferior.
 */
export function Panel({
  title,
  meta,
  actions,
  footer,
  body = 'padded',
  className = '',
  bodyClassName = '',
  footerClassName = '',
  children,
}: Props) {
  const id = useId()
  const bodyCls =
    body === 'flush'
      ? 'relative min-h-0 flex-1'
      : body === 'scroll'
        ? 'scroll-thin relative min-h-0 flex-1 overflow-y-auto p-3'
        : 'relative min-h-0 flex-1 p-3'
  return (
    <section
      aria-labelledby={title ? id : undefined}
      className={`flex min-h-0 min-w-0 flex-col rounded-md border border-border bg-surface ${className}`}
    >
      {(title || actions) && (
        <header className="flex h-10 shrink-0 items-center gap-2 border-b border-border px-3">
          {title && (
            <h2 id={id} className="truncate text-[13px] leading-none font-semibold text-fg">
              {title}
            </h2>
          )}
          {meta && <div className="flex min-w-0 shrink items-center gap-2 truncate text-[12px] text-fg-2">{meta}</div>}
          {actions && <div className="ml-auto flex shrink-0 items-center gap-1.5">{actions}</div>}
        </header>
      )}
      <div className={`${bodyCls} ${bodyClassName}`}>{children}</div>
      {footer && (
        <footer className={`flex h-12 shrink-0 items-center gap-2 border-t border-border px-3 ${footerClassName}`}>{footer}</footer>
      )}
    </section>
  )
}
