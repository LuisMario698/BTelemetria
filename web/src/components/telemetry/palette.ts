/**
 * Colores de series (paleta de referencia del skill dataviz, pasos oscuros),
 * validados con validate_palette.js --mode dark --surface #15181d.
 * Cada entidad conserva su color en todo el tablero. Nunca se usan los
 * colores de estado (ok/warn/bad) para series.
 */
export const SERIES_COLOR = {
  /** Slot 1, azul: error de línea / posición */
  error: '#338ced',
  /** Slot 2, naranja: rueda izquierda */
  left: '#e76624',
  /** Slot 3, aqua: rueda derecha */
  right: '#00a888',
  /** Slot 7, violeta: corrección PD (el amarillo del slot 4 se confunde con el naranja de la rueda izquierda) */
  corr: '#9887ef',
  /** Referencia (no categórica): velocidad base, punteada */
  ref: '#a3aab5',
} as const

/** Comparación de sesiones: A azul, B naranja */
export const COMPARE_COLORS = ['#338ced', '#e76624'] as const

/** Tinta de las gráficas (tokens de DESIGN.md) */
export const CHART_INK = {
  axis: '#6d7581',
  grid: '#262b33',
  zero: '#353c47',
  surface: '#15181d',
  font: '11px "IBM Plex Mono", ui-monospace, monospace',
} as const
