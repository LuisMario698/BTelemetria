import { useEffect, useRef } from 'react'
import uPlot from 'uplot'
import { createTooltip, fmtNum, niceSplits, xAxis, yAxis, zeroLineHook } from './chartKit'
import { CHART_INK } from './palette'

interface Props {
  title: string
  unit: string
  data: uPlot.AlignedData
  series: { label: string; color: string; tag?: string }[]
  /** Rango mínimo del eje Y */
  range?: [number, number]
  /** Marcas del eje Y cuando los datos caben en `range` */
  splits?: number[]
  /** Leyenda propia (false si el contenedor ya muestra una común) */
  legend?: boolean
  className?: string
}

/** Gráfica estática (comparar sesiones). Ocupa la altura de su contenedor. */
export function StaticChart({ title, unit, data, series, range, splits, legend = true, className = '' }: Props) {
  const wrap = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const el = wrap.current
    if (!el) return
    let tip: ReturnType<typeof createTooltip> | null = null
    const plot = new uPlot(
      {
        width: el.clientWidth,
        height: el.clientHeight,
        padding: [8, 18, 0, 0],
        legend: { show: false },
        cursor: {
          y: false,
          drag: { x: false, y: false, setScale: false },
          points: {
            size: 8,
            width: 2,
            stroke: () => CHART_INK.surface,
            fill: (_u: uPlot, si: number) => series[si - 1]?.color ?? CHART_INK.axis,
          },
        },
        scales: {
          x: { time: false },
          y: range ? { range: (_u, dmin, dmax) => [Math.min(range[0], dmin ?? range[0]), Math.max(range[1], dmax ?? range[1])] } : {},
        },
        axes: [
          // Sin marca en el extremo izquierdo: ahí está el último rótulo del eje Y
          xAxis({ splits: (_u, _i, min, max) => niceSplits(min, max, 6).filter((v) => v > min + (max - min) * 0.03) }),
          yAxis({
            splits: (_u, _i, min, max) =>
              splits && range && min >= range[0] && max <= range[1] ? splits : niceSplits(min, max, 4),
          }),
        ],
        series: [
          {},
          ...series.map((s) => ({ label: s.label, stroke: s.color, width: 1.5, points: { show: false }, spanGaps: true })),
        ],
        hooks: {
          drawAxes: [zeroLineHook],
          setCursor: [(u) => tip?.update(u.cursor.idx)],
        },
      },
      data,
      el,
    )
    tip = createTooltip(
      plot,
      series.map((s) => ({ label: s.tag ? `${s.tag} · ${s.label}` : s.label, color: s.color })),
      (x) => `${fmtNum(x, 2)} s`,
    )
    const ro = new ResizeObserver(() => {
      if (el.clientWidth > 0 && el.clientHeight > 0) plot.setSize({ width: el.clientWidth, height: el.clientHeight })
    })
    ro.observe(el)
    return () => {
      ro.disconnect()
      plot.destroy()
    }
  }, [data, series, range, splits])

  return (
    <figure className={`flex min-h-0 flex-col ${className}`}>
      <figcaption className="flex h-7 shrink-0 items-center gap-2 text-[12px]">
        <span className="font-semibold text-fg">{title}</span>
        <span className="text-[11px] text-fg-3">{unit}</span>
        {legend && <ChartLegend series={series} className="ml-auto" />}
      </figcaption>
      <div className="relative min-h-0 flex-1">
        <div ref={wrap} className="absolute inset-0" role="img" aria-label={`${title} (${unit})`} />
      </div>
    </figure>
  )
}

/** Leyenda de series (clave de línea + etiqueta A/B + nombre). */
export function ChartLegend({ series, className = '' }: { series: Props['series']; className?: string }) {
  return (
    <ul className={`flex min-w-0 items-center gap-4 text-[12px] ${className}`} aria-label="Leyenda">
      {series.map((s) => (
        <li key={s.label + s.color} className="flex min-w-0 items-center gap-1.5">
          <span aria-hidden className="inline-block w-3 shrink-0" style={{ borderTop: `2px solid ${s.color}` }} />
          {s.tag && <span className="font-mono text-[11px] text-fg">{s.tag}</span>}
          <span className="max-w-[220px] truncate text-fg-2" title={s.label}>
            {s.label}
          </span>
        </li>
      ))}
    </ul>
  )
}
