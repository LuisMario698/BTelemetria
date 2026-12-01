import { useEffect, useRef } from 'react'
import uPlot from 'uplot'

interface Props {
  data: uPlot.AlignedData
  series: { label: string; color: string }[]
  height?: number
  xLabel?: string
}

/** Gráfica estática (para comparar sesiones). */
export function StaticChart({ data, series, height = 220 }: Props) {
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
    const plot = new uPlot(
      {
        width: el.clientWidth,
        height,
        scales: { x: { time: false } },
        axes: [{ ...axis, values: (_u, v) => v.map((x) => `${x}s`) }, { ...axis, size: 48 }],
        series: [
          { label: 't' },
          ...series.map((s) => ({ label: s.label, stroke: s.color, width: 1.5, points: { show: false }, spanGaps: true })),
        ],
      },
      data,
      el,
    )
    const ro = new ResizeObserver(() => plot.setSize({ width: el.clientWidth, height }))
    ro.observe(el)
    return () => {
      ro.disconnect()
      plot.destroy()
    }
  }, [data, series, height])
  return <div ref={wrap} className="w-full" />
}
