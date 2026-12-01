import { SENSOR_NAMES } from '../protocol/frames'
import type { Sample } from '../telemetry/telemetryStore'
import type { SessionMeta } from './db'

export function samplesToCsv(samples: Sample[]): string {
  const header = [
    't_s',
    'car_ms',
    ...SENSOR_NAMES,
    'pos',
    'err',
    'corr',
    'pwmL',
    'pwmR',
    'vel',
    'contraste',
    'vbat_mV',
    'state',
  ]
  const rows = samples.map((s) =>
    [s.t.toFixed(4), s.ms, ...s.sensors, s.pos, s.err, s.corr, s.pwmL, s.pwmR, s.vel, s.contrast, s.vbat, s.state].join(','),
  )
  return [header.join(','), ...rows].join('\n')
}

export function downloadText(filename: string, text: string, mime = 'text/plain') {
  const blob = new Blob([text], { type: `${mime};charset=utf-8` })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function safeFileName(meta: SessionMeta, ext: string) {
  const date = new Date(meta.createdAt).toISOString().slice(0, 19).replace(/[T:]/g, '-')
  const name = meta.name.replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '_') || 'carrera'
  return `${name}_${date}.${ext}`
}
