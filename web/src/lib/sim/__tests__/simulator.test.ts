import { describe, expect, it } from 'vitest'
import type { TelemetryFrame } from '../../protocol/frames'
import { FrameParser } from '../../protocol/parser'
import { SimulatorTransport } from '../../transport/SimulatorTransport'

function run(setup: (sim: SimulatorTransport) => void, ms: number) {
  const parser = new FrameParser()
  const frames: TelemetryFrame[] = []
  const laps: number[] = []
  const params: Record<string, number> = {}
  const sim = new SimulatorTransport({
    onData: (chunk) => {
      for (const r of parser.push(chunk)) {
        if (!r.ok) throw new Error(`trama inválida: ${r.raw} (${r.reason})`)
        if (r.frame.type === 'T') frames.push(r.frame)
        if (r.frame.type === 'P') Object.assign(params, r.frame.values)
        if (r.frame.type === 'L' && r.frame.message.startsWith('LAP')) laps.push(Number(r.frame.message.split(',')[1]))
      }
    },
    onClose: () => {},
  })
  setup(sim)
  sim.advance(ms)
  return { frames, laps, params }
}

describe('simulador con la lógica v21', () => {
  it('reporta todos los ajustes', () => {
    const { params } = run((s) => s.command('$GET'), 10)
    expect(params).toMatchObject({ kp: 0.08, kd: 3.8, vrecta: 114, vcurva: 58, frena: 1150, contraste: 150, rmax: 50 })
  })

  it('con los ajustes v21 da vueltas sin perder la línea', () => {
    const { frames, laps } = run((s) => s.command('$START'), 45_000)
    const states = new Set(frames.map((f) => f.state))
    expect(states.has('RUN')).toBe(true)
    expect(states.has('HALT')).toBe(false)
    expect(laps.length).toBeGreaterThanOrEqual(2)
    // vueltas parecidas entre sí
    const [a, b] = laps.slice(-2)
    expect(Math.abs(a - b) / a).toBeLessThan(0.15)
  })

  it('cambiar un ajuste se refleja en la telemetría', () => {
    const { frames } = run((s) => {
      s.command('$SET,vrecta,60')
      s.command('$SET,vcurva,60')
      s.command('$START')
    }, 5_000)
    const vel = frames.filter((f) => f.state === 'RUN').map((f) => f.vel)
    expect(Math.max(...vel)).toBeLessThanOrEqual(60)
  })
})
