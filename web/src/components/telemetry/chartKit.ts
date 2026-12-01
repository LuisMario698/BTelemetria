import type uPlot from 'uplot'
import { CHART_INK } from './palette'

/** Formato con signo menos tipográfico y redondeo. */
export function fmtNum(v: number | null | undefined, decimals = 0): string {
  if (v == null || !Number.isFinite(v)) return ''
  const r = decimals ? v.toFixed(decimals) : String(Math.round(v))
  return r.startsWith('-') ? `−${r.slice(1)}` : r
}

/** Paso "bonito" (1, 2, 2.5, 5 × 10^n) para unas `target` divisiones. */
function niceStep(span: number, target: number) {
  const raw = span / target
  const pow = 10 ** Math.floor(Math.log10(raw))
  const n = raw / pow
  const m = n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10
  return m * pow
}

export function niceSplits(min: number, max: number, target = 4): number[] {
  if (!(max > min)) return [min]
  const step = niceStep(max - min, target)
  const out: number[] = []
  for (let v = Math.ceil(min / step) * step; v <= max + 1e-9; v += step) out.push(Math.round(v * 1000) / 1000)
  return out
}

const baseAxis: uPlot.Axis = {
  stroke: CHART_INK.axis,
  font: CHART_INK.font,
  ticks: { show: false },
}

/** Eje X de tiempo en segundos (formato "−8 s", "ahora" en 0 si `nowLabel`). */
export function xAxis(opts: { splits?: (u: uPlot, i: number, min: number, max: number) => number[]; nowLabel?: boolean }): uPlot.Axis {
  return {
    ...baseAxis,
    grid: { show: false },
    ticks: { show: true, stroke: CHART_INK.grid, width: 1, size: 4 },
    size: 24,
    gap: 3,
    splits: opts.splits,
    values: (_u, vals) =>
      vals.map((v) => (v == null ? '' : opts.nowLabel && Math.abs(v) < 1e-6 ? 'ahora' : `${fmtNum(v, Number.isInteger(v) ? 0 : 1)} s`)),
  }
}

/** Eje Y con cuadrícula horizontal tenue. */
export function yAxis(opts: { splits?: (u: uPlot, i: number, min: number, max: number) => number[]; size?: number }): uPlot.Axis {
  return {
    ...baseAxis,
    grid: { show: true, stroke: CHART_INK.grid, width: 1 },
    size: opts.size ?? 46,
    gap: 6,
    splits: opts.splits,
    values: (_u, vals) => vals.map((v) => (v == null ? '' : fmtNum(v, Number.isInteger(v) ? 0 : 1))),
  }
}

/** Línea del cero en border-strong, debajo de las series. */
export function zeroLineHook(u: uPlot) {
  const y = u.valToPos(0, 'y', true)
  const { left, top, width, height } = u.bbox
  if (!(y >= top && y <= top + height)) return
  const ctx = u.ctx
  ctx.save()
  ctx.strokeStyle = CHART_INK.zero
  ctx.lineWidth = Math.max(1, Math.round(devicePixelRatio))
  ctx.beginPath()
  const yy = Math.round(y) + 0.5
  ctx.moveTo(left, yy)
  ctx.lineTo(left + width, yy)
  ctx.stroke()
  ctx.restore()
}

export interface TipSeries {
  label: string
  color: string
  dash?: number[]
  decimals?: number
}

/**
 * Tooltip del cursor (tiempo + valor de cada serie). Se crea dentro de u.over
 * y se actualiza con textContent (las etiquetas pueden venir de datos).
 */
export function createTooltip(u: uPlot, series: TipSeries[], fmtX: (x: number) => string) {
  const box = document.createElement('div')
  box.className =
    'pointer-events-none absolute top-1.5 z-10 hidden min-w-[120px] rounded-md border border-border-strong bg-surface-2 px-2 py-1.5 font-sans text-[12px] leading-[18px] text-fg'
  const head = document.createElement('div')
  head.className = 'font-mono text-[11px] text-fg-2'
  box.appendChild(head)
  const vals: HTMLSpanElement[] = []
  for (const s of series) {
    const row = document.createElement('div')
    row.className = 'flex items-center gap-2'
    const key = document.createElement('span')
    key.className = 'inline-block w-3 shrink-0'
    key.style.borderTop = `2px ${s.dash ? 'dashed' : 'solid'} ${s.color}`
    const name = document.createElement('span')
    name.className = 'flex-1 truncate text-fg-2'
    name.textContent = s.label
    const val = document.createElement('span')
    val.className = 'font-mono font-medium tabular-nums text-fg'
    row.append(key, name, val)
    box.appendChild(row)
    vals.push(val)
  }
  u.over.appendChild(box)

  return {
    update(idx: number | null | undefined) {
      const left = u.cursor.left ?? -1
      if (idx == null || left < 0) {
        box.classList.add('hidden')
        return
      }
      const x = u.data[0][idx]
      head.textContent = x == null ? '' : fmtX(x)
      series.forEach((s, i) => {
        const v = u.data[i + 1]?.[idx]
        vals[i].textContent = v == null ? 'sin dato' : fmtNum(v as number, s.decimals ?? 0)
      })
      box.classList.remove('hidden')
      const w = box.offsetWidth
      const W = u.over.clientWidth
      const pos = left + 12 + w > W ? left - 12 - w : left + 12
      box.style.left = `${Math.max(0, pos)}px`
    },
  }
}
