/**
 * Marca de BTelemetría (DESIGN.md): la regleta de 8 sensores dentro de un
 * cuadrado redondeado; las dos barras centrales, más altas, en accent.
 * Barras de 1 px en coordenadas enteras para que se vean nítidas a 1x y 2x.
 */
export function LogoMark({ size = 22 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 22 22" fill="none" aria-hidden="true" focusable="false" className="shrink-0">
      <rect x="0.75" y="0.75" width="20.5" height="20.5" rx="5" stroke="var(--color-fg-3)" strokeWidth="1.5" />
      <g fill="var(--color-fg-3)">
        <rect x="4" y="11" width="1" height="6" />
        <rect x="6" y="11" width="1" height="6" />
        <rect x="8" y="11" width="1" height="6" />
        <rect x="14" y="11" width="1" height="6" />
        <rect x="16" y="11" width="1" height="6" />
        <rect x="18" y="11" width="1" height="6" />
      </g>
      <g fill="var(--color-accent)">
        <rect x="10" y="5" width="1" height="12" />
        <rect x="12" y="5" width="1" height="12" />
      </g>
    </svg>
  )
}

/** Marca + nombre + modelo del carrito */
export function Logo() {
  return (
    <div className="flex items-center gap-2.5">
      <LogoMark />
      <div className="leading-[1.15]">
        <div className="text-[15px] font-semibold text-fg">BTelemetría</div>
        <div className="font-mono text-[11px] text-fg-3 max-sm:hidden">IM-HEM-101V6 · #128</div>
      </div>
    </div>
  )
}
