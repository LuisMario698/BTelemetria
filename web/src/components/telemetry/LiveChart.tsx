import { useEffect, useRef, useState } from 'react'
import uPlot from 'uplot'
import { useLiveMode } from '../../hooks/useLive'
import { display, subscribeDisplay } from '../../hooks/useTelemetry'
import { telemetry, type SeriesKey } from '../../lib/telemetry/telemetryStore'
import { Badge } from '../layout/Controls'
import { Panel } from '../layout/Panel'
import { createTooltip, fmtNum, niceSplits, xAxis, yAxis, zeroLineHook } from './chartKit'
import { CHART_INK } from './palette'

export interface ChartSeries {
  key: SeriesKey
  label: string
  color: string
  width?: number
  /** Línea punteada (referencias, no series categóricas) */
  dash?: number[]
}

interface Props {
  title: string
  unit: string
  series: ChartSeries[]
  /** Segundos visibles */
  windowS?: number
  /** Rango mínimo del eje Y; se amplía si los datos se salen */
  range: [number, number]
  /** Marcas del eje Y dentro del rango mínimo */
  splits?: number[]
  /** Sombrea los tramos con la línea perdida (estado LOST/HALT) */
  lostBands?: boolean
  className?: string
}

/**
 * Gráfica en tiempo real (uPlot) dentro de un panel. Se alimenta del
 * telemetryStore con requestAnimationFrame; la leyenda y el tooltip se
 * actualizan directo en el DOM para no re-renderizar React a 30 fps.
 */
export function LiveChart({ title, unit, series, windowS = 10, range, splits, lostBands = false, className = '' }: Props) {
  const wrap = useRef<HTMLDivElement>(null)
  const valueRefs = useRef<(HTMLSpanElement | null)[]>([])
  const mode = useLiveMode()
  const [hasData, setHasData] = useState(() => telemetry.series.t.length > 0)
  const [hasLost, setHasLost] = useState(false)
  const single = series.length === 1

  useEffect(() => {
    const el = wrap.current
    if (!el) return
    const [r0, r1] = range
    // Sin marca en el extremo izquierdo: ahí está el último rótulo del eje Y
    const xs = (): number[] => {
      const step = windowS <= 10 ? 2 : 5
      const out: number[] = []
      for (let v = -windowS + step; v <= 0; v += step) out.push(v)
      return out
    }

    // Sin cursor, la leyenda muestra la misma muestra que el resto de las
    // lecturas (reloj de pantalla compartido); con cursor, el punto señalado
    const paintLegend = (u: uPlot) => {
      const idx = u.cursor.idx
      const now = display.sample
      series.forEach((s, i) => {
        const span = valueRefs.current[i]
        if (!span) return
        const v = idx != null ? (u.data[i + 1]?.[idx] as number | null | undefined) : u.data[0].length ? now?.[s.key] : null
        span.textContent = fmtNum(v)
      })
    }

    let tip: ReturnType<typeof createTooltip> | null = null

    // Tramos con la línea perdida, en tiempo del host (Sample.t)
    const bands: { start: number; end: number | null }[] = []
    let lastAbsT = 0
    let prevT = -Infinity
    const unsub = lostBands
      ? telemetry.subscribe((smp) => {
          if (smp.t < prevT) bands.length = 0 // reinicio (conexión nueva o salto del replay)
          prevT = smp.t
          const lost = smp.state === 'LOST' || smp.state === 'HALT'
          const open = bands.length > 0 && bands[bands.length - 1].end === null
          if (lost && !open) bands.push({ start: smp.t, end: null })
          else if (!lost && open) bands[bands.length - 1].end = smp.t
          while (bands.length && bands[0].end !== null && bands[0].end! < smp.t - windowS) bands.shift()
        })
      : null
    const drawBands = (u: uPlot) => {
      if (!bands.length) return
      const { top, height, left, width } = u.bbox
      const ctx = u.ctx
      ctx.save()
      ctx.fillStyle = 'rgba(214, 160, 58, 0.14)'
      for (const b of bands) {
        const x0 = Math.max(left, u.valToPos(b.start - lastAbsT, 'x', true))
        const x1 = Math.min(left + width, u.valToPos((b.end ?? lastAbsT) - lastAbsT, 'x', true))
        if (x1 > x0) ctx.fillRect(x0, top, Math.max(1, x1 - x0), height)
      }
      ctx.restore()
    }

    const opts: uPlot.Options = {
      width: el.clientWidth,
      height: el.clientHeight,
      // A la derecha cabe "ahora" centrado en el borde de la gráfica
      padding: [8, 22, 0, 0],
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
        x: { time: false, range: () => [-windowS, 0] },
        y: {
          range: (_u, dmin, dmax) => [
            Math.min(r0, dmin ?? r0),
            Math.max(r1, dmax ?? r1),
          ],
        },
      },
      axes: [
        xAxis({ splits: xs, nowLabel: true }),
        yAxis({
          splits: (_u, _i, min, max) => (splits && min >= r0 && max <= r1 ? splits : niceSplits(min, max, 4)),
        }),
      ],
      series: [
        {},
        ...series.map((s) => ({
          label: s.label,
          stroke: s.color,
          width: s.width ?? 1.75,
          dash: s.dash,
          points: { show: false },
        })),
      ],
      hooks: {
        drawAxes: [drawBands, zeroLineHook],
        setCursor: [
          (u) => {
            paintLegend(u)
            tip?.update(u.cursor.idx)
          },
        ],
      },
    }

    const empty: uPlot.AlignedData = [[], ...series.map(() => [])]
    const plot = new uPlot(opts, empty, el)
    tip = createTooltip(
      plot,
      series.map((s) => ({ label: s.label, color: s.color, dash: s.dash })),
      (x) => (Math.abs(x) < 0.05 ? 'ahora' : `${fmtNum(x, 1)} s`),
    )

    const ro = new ResizeObserver(() => {
      if (el.clientWidth > 0 && el.clientHeight > 0) plot.setSize({ width: el.clientWidth, height: el.clientHeight })
    })
    ro.observe(el)

    let paintedV = -1
    const paintNow = () => {
      if (plot.cursor.idx != null || display.version === paintedV) return
      paintedV = display.version
      paintLegend(plot)
    }
    const unsubDisplay = subscribeDisplay(paintNow)

    let raf = 0
    let last = 0
    let seen = -1
    let had = telemetry.series.t.length > 0
    let hadLost = false
    const keys = series.map((s) => s.key)
    const loop = (t: number) => {
      raf = requestAnimationFrame(loop)
      if (telemetry.version === seen || t - last < 33) return
      last = t
      seen = telemetry.version
      const [ts, ...cols] = telemetry.window(windowS, keys)
      const lastT = ts[ts.length - 1] ?? 0
      lastAbsT = lastT
      if (!ts.length) bands.length = 0
      plot.setData([ts.map((v) => v - lastT), ...cols] as uPlot.AlignedData)
      paintNow()
      // "Sin datos" según lo que está dibujado, no según la última trama
      const has = ts.length > 0
      if (has !== had) {
        had = has
        setHasData(has)
      }
      const lostNow = bands.length > 0
      if (lostNow !== hadLost) {
        hadLost = lostNow
        setHasLost(lostNow)
      }
    }
    raf = requestAnimationFrame(loop)

    return () => {
      cancelAnimationFrame(raf)
      unsubDisplay()
      unsub?.()
      ro.disconnect()
      plot.destroy()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [windowS, lostBands, JSON.stringify(series), JSON.stringify(range), JSON.stringify(splits)])

  const frozen = mode === 'off' && hasData

  return (
    <Panel
      title={title}
      meta={<span className="text-[11px] text-fg-3">{unit}</span>}
      actions={
        <>
          {lostBands && hasLost && (
            <span className="flex items-center gap-1.5 text-[12px] text-fg-2">
              <span aria-hidden className="inline-block h-2.5 w-3 rounded-[2px] bg-warn/30" />
              Línea perdida
            </span>
          )}
          {frozen ? (
            <Badge>Última conexión</Badge>
          ) : single ? (
            <span className="num min-w-[6ch] text-right text-[13px] text-fg" aria-label={`${series[0].label} actual`}>
              <span ref={(r) => void (valueRefs.current[0] = r)} />
            </span>
          ) : null}
        </>
      }
      body="flush"
      className={className}
      bodyClassName="flex flex-col"
    >
      {!single && (
        <ul className="flex h-7 shrink-0 items-center gap-x-4 overflow-hidden px-3 pt-1 text-[12px] max-xl:gap-x-3" aria-label="Leyenda">
          {series.map((s, i) => (
            <li key={s.key} className="flex items-center gap-1.5 whitespace-nowrap">
              <span
                aria-hidden
                className="inline-block w-3"
                style={{ borderTop: `2px ${s.dash ? 'dashed' : 'solid'} ${s.color}` }}
              />
              <span className="text-fg-2">{s.label}</span>
              <span className={`num text-right text-fg ${hasData ? 'min-w-[4ch]' : ''}`} ref={(r) => void (valueRefs.current[i] = r)} />
            </li>
          ))}
        </ul>
      )}
      <div className="relative min-h-0 flex-1">
        <div
          ref={wrap}
          className={`absolute inset-x-1 top-0 bottom-1 transition-opacity duration-200 ${frozen ? 'opacity-50' : ''}`}
          role="img"
          aria-label={`${title}, últimos ${windowS} segundos`}
        />
        {!hasData && (
          <div className="pointer-events-none absolute inset-0 grid place-items-center pl-12 text-[12px] text-fg-3">Sin datos</div>
        )}
      </div>
    </Panel>
  )
}
