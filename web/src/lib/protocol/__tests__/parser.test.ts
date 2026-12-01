import { describe, expect, it } from 'vitest'
import { checksumHex, wrapFrame } from '../checksum'
import { cmd } from '../commands'
import { FrameParser, parseLine } from '../parser'

const T_BODY = 'T,12345,0,0,120,980,1000,300,0,0,3600,100,8,60,40,7400,3'

describe('checksum', () => {
  it('calcula XOR estilo NMEA', () => {
    // XOR de "GET" = 0x47 ^ 0x45 ^ 0x54 = 0x56
    expect(checksumHex('GET')).toBe('56')
    expect(wrapFrame('GET')).toBe('$GET*56\n')
  })
})

describe('parseLine', () => {
  it('decodifica telemetría válida', () => {
    const r = parseLine(wrapFrame(T_BODY).trim())
    expect(r.ok).toBe(true)
    if (!r.ok || r.frame.type !== 'T') throw new Error('esperaba T')
    expect(r.frame.ms).toBe(12345)
    expect(r.frame.sensors).toEqual([0, 0, 120, 980, 1000, 300, 0, 0])
    expect(r.frame.pos).toBe(3600)
    expect(r.frame.pwmR).toBe(40)
    expect(r.frame.vbat).toBe(7400)
    expect(r.frame.state).toBe('RUN')
  })

  it('rechaza checksum incorrecto', () => {
    const r = parseLine(`$${T_BODY}*00`)
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.reason).toMatch(/checksum/)
  })

  it('rechaza número de campos incorrecto', () => {
    const r = parseLine(wrapFrame('T,1,2,3').trim())
    expect(r.ok).toBe(false)
  })

  it('decodifica parámetros con decimales', () => {
    const r = parseLine(wrapFrame('P,0.0800,0.0001,1.5000,120,230,50').trim())
    expect(r.ok && r.frame).toEqual({ type: 'P', kp: 0.08, ki: 0.0001, kd: 1.5, vbase: 120, vmax: 230, rate: 50 })
  })

  it('ignora basura antes del $', () => {
    const r = parseLine('\u0000ÿxx' + wrapFrame('O,42').trim())
    expect(r.ok && r.frame).toEqual({ type: 'O', token: 42 })
  })

  it('acepta tramas sin checksum si se permite', () => {
    expect(parseLine('$L,hola mundo', false)).toMatchObject({ ok: true, frame: { type: 'L', message: 'hola mundo' } })
    expect(parseLine('$L,hola mundo', true).ok).toBe(false)
  })
})

describe('FrameParser', () => {
  it('reconstruye tramas partidas en varios trozos', () => {
    const p = new FrameParser()
    const full = wrapFrame(T_BODY) + wrapFrame('A,SET,kp') + '\r\n'
    const out = []
    for (let i = 0; i < full.length; i += 7) out.push(...p.push(full.slice(i, i + 7)))
    expect(out.map((r) => r.ok)).toEqual([true, true])
    expect(out[1].ok && out[1].frame).toEqual({ type: 'A', cmd: 'SET', detail: 'kp' })
  })

  it('maneja \\r\\n y líneas vacías', () => {
    const p = new FrameParser()
    const out = p.push(wrapFrame('L,uno').replace('\n', '\r\n') + '\r\n\r\n')
    expect(out).toHaveLength(1)
    expect(out[0].ok).toBe(true)
  })

  it('descarta buffer gigante sin salto de línea', () => {
    const p = new FrameParser()
    const out = p.push('x'.repeat(5000))
    expect(out).toHaveLength(1)
    expect(out[0].ok).toBe(false)
  })
})

describe('comandos', () => {
  it('formatea SET con números limpios', () => {
    expect(cmd.set('kp', 0.08)).toBe(wrapFrame('SET,kp,0.08'))
    expect(cmd.set('vbase', 120)).toBe(wrapFrame('SET,vbase,120'))
  })
  it('agrega checksum al texto libre', () => {
    expect(cmd.raw('$get')).toBe(wrapFrame('get'))
    expect(cmd.raw('GET*56')).toBe('$GET*56\n')
  })
})
