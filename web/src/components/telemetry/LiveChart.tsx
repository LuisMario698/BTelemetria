import { useEffect, useRef } from 'react'
import uPlot from 'uplot'
import { telemetry, type SeriesKey } from '../../lib/telemetry/telemetryStore'

export interface ChartSeries {
  key: SeriesKey
  label: string
  color: string
  width?: number
}

interface Props {
  series: ChartSeries[]
  /** Segundos visibles */
  windowS?: number
  /** Rango fijo del eje Y */
  range?: [number, number]
  height?: number
}

/** Gráfica en tiempo real con uPlot, alimentada desde telemetryStore vía rAF. */
export function LiveChart({ series, windowS = 10, range, height = 170 }: Props) {
  const wrap = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const el = wrap.current
    if (!el) return
    const axis = {
      stroke: '#6b7a90',
      grid: { stroke: 'rgba(255,255,255,0.05)', width: 1 },
      ticks: { stroke: 'rgba(255,255,255,0.08)', width: 1 },
      font: '10px JetBrains Mono, monospace',
    }
    const opts: uPlot.Options = {
      width: el.clientWidth,
      height,
      padding: [8, 8, 0, 0],
      cursor: { drag: { x: false, y: false }, points: { size: 6 } },
      legend: { show: true, live: true },
      scales: {
        x: { time: false, range: () => [-windowS, 0] },
        y: range ? { range: () => range } : { auto: true },
      },
      axes: [
        { ...axis, values: (_u, vals) => vals.map((v) => `${v}s`) },
        { ...axis, size: 44 },
      ],
      series: [
        { label: 't' },
        ...series.map((s) => ({
          label: s.label,
          stroke: s.color,
          width: s.width ?? 1.6,
          fill: s.color + '14',
          points: { show: false },
          value: (_u: uPlot, v: number | null) => (v == null ? '—' : String(Math.round(v))),
        })),
      ],
    }
    const empty: uPlot.AlignedData = [[], ...series.map(() => [])]
    const plot = new uPlot(opts, empty, el)

    const ro = new ResizeObserver(() => plot.setSize({ width: el.clientWidth, height }))
    ro.observe(el)

    let raf = 0
    let last = 0
    let seen = -1
    const keys = series.map((s) => s.key)
    const loop = (t: number) => {
      raf = requestAnimationFrame(loop)
      if (t - last < 33 || telemetry.version === seen) return
      last = t
      seen = telemetry.version
      const [ts, ...cols] = telemetry.window(windowS, keys)
      const lastT = ts[ts.length - 1] ?? 0
      plot.setData([ts.map((v) => v - lastT), ...cols] as uPlot.AlignedData)
    }
    raf = requestAnimationFrame(loop)

    return () => {
      cancelAnimationFrame(raf)
      ro.disconnect()
      plot.destroy()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [windowS, height, JSON.stringify(series), JSON.stringify(range)])

  return <div ref={wrap} className="w-full" />
}
