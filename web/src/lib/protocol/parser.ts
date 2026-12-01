import { xorChecksum } from './checksum'
import { CAR_STATES, SENSOR_COUNT, type Frame } from './frames'

export type ParseResult =
  | { ok: true; frame: Frame; raw: string }
  | { ok: false; raw: string; reason: string }

const MAX_BUFFER = 2048

/**
 * Convierte el flujo de texto que llega por Bluetooth en tramas tipadas.
 * Tolera tramas partidas en varios trozos, basura entre tramas y \r\n.
 */
export class FrameParser {
  private buffer = ''
  private readonly requireChecksum: boolean

  constructor(options: { requireChecksum?: boolean } = {}) {
    this.requireChecksum = options.requireChecksum ?? true
  }

  push(chunk: string): ParseResult[] {
    this.buffer += chunk
    const results: ParseResult[] = []
    let nl = this.buffer.indexOf('\n')
    while (nl !== -1) {
      const line = this.buffer.slice(0, nl).replace(/\r$/, '')
      this.buffer = this.buffer.slice(nl + 1)
      if (line.trim().length > 0) results.push(parseLine(line, this.requireChecksum))
      nl = this.buffer.indexOf('\n')
    }
    // Evita crecer sin límite si nunca llega un salto de línea
    if (this.buffer.length > MAX_BUFFER) {
      results.push({ ok: false, raw: this.buffer.slice(0, 80) + '…', reason: 'línea demasiado larga' })
      this.buffer = ''
    }
    return results
  }

  reset() {
    this.buffer = ''
  }
}

export function parseLine(line: string, requireChecksum = true): ParseResult {
  const start = line.lastIndexOf('$')
  if (start === -1) return { ok: false, raw: line, reason: 'sin $' }
  const raw = line.slice(start)
  const star = raw.indexOf('*')
  let body: string
  if (star === -1) {
    if (requireChecksum) return { ok: false, raw, reason: 'sin checksum' }
    body = raw.slice(1)
  } else {
    body = raw.slice(1, star)
    const given = parseInt(raw.slice(star + 1, star + 3), 16)
    if (Number.isNaN(given)) return { ok: false, raw, reason: 'checksum inválido' }
    if (given !== xorChecksum(body)) return { ok: false, raw, reason: 'checksum incorrecto' }
  }
  const parts = body.split(',')
  const frame = decode(parts)
  if (typeof frame === 'string') return { ok: false, raw, reason: frame }
  return { ok: true, frame, raw }
}

function nums(parts: string[]): number[] | null {
  const out = parts.map(Number)
  return out.some((n) => !Number.isFinite(n)) ? null : out
}

function decode(parts: string[]): Frame | string {
  const type = parts[0]
  const args = parts.slice(1)
  switch (type) {
    case 'T': {
      const expected = 1 + SENSOR_COUNT + 7
      if (args.length !== expected) return `$T esperaba ${expected} campos, llegaron ${args.length}`
      const n = nums(args)
      if (!n) return '$T con valores no numéricos'
      const sensors = n.slice(1, 1 + SENSOR_COUNT)
      const [pos, err, pid, pwmL, pwmR, vbat, st] = n.slice(1 + SENSOR_COUNT)
      return {
        type: 'T',
        ms: n[0],
        sensors,
        pos,
        err,
        pid,
        pwmL,
        pwmR,
        vbat,
        state: CAR_STATES[st] ?? 'IDLE',
      }
    }
    case 'P': {
      if (args.length !== 6) return `$P esperaba 6 campos, llegaron ${args.length}`
      const n = nums(args)
      if (!n) return '$P con valores no numéricos'
      const [kp, ki, kd, vbase, vmax, rate] = n
      return { type: 'P', kp, ki, kd, vbase, vmax, rate }
    }
    case 'C': {
      if (args.length !== SENSOR_COUNT * 2) return `$C esperaba ${SENSOR_COUNT * 2} campos`
      const n = nums(args)
      if (!n) return '$C con valores no numéricos'
      return { type: 'C', min: n.slice(0, SENSOR_COUNT), max: n.slice(SENSOR_COUNT) }
    }
    case 'A':
      return { type: 'A', cmd: args[0] ?? '', detail: args.slice(1).join(',') }
    case 'E':
      return { type: 'E', message: args.join(',') }
    case 'L':
      return { type: 'L', message: args.join(',') }
    case 'O': {
      const token = Number(args[0])
      if (!Number.isFinite(token)) return '$O sin token'
      return { type: 'O', token }
    }
    default:
      return `tipo desconocido "${type}"`
  }
}
