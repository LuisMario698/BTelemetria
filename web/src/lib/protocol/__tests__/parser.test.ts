import { describe, expect, it } from 'vitest'
import { checksumHex, wrapFrame } from '../checksum'
import { cmd } from '../commands'
import { FrameParser, parseLine } from '../parser'

// ms, 8 sensores crudos, pos, err, corr, pwmL, pwmR, vel, contraste, vbat, estado
const T_BODY = 'T,12345,110,112,130,640,880,300,115,109,3650,150,22,136,92,114,770,0,2'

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
    expect(r.frame).toMatchObject({
      ms: 12345,
      sensors: [110, 112, 130, 640, 880, 300, 115, 109],
      pos: 3650,
      err: 150,
      corr: 22,
      pwmL: 136,
      pwmR: 92,
      vel: 114,
      contrast: 770,
      vbat: 0,
      state: 'RUN',
    })
  })

  it('rechaza checksum incorrecto', () => {
    const r = parseLine(`$${T_BODY}*00`)
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.reason).toMatch(/checksum/)
  })

  it('rechaza número de campos incorrecto', () => {
    expect(parseLine(wrapFrame('T,1,2,3').trim()).ok).toBe(false)
  })

  it('decodifica ajustes clave=valor', () => {
    const r = parseLine(wrapFrame('P,kp=0.08,kd=3.8,vrecta=114,fuerza=0.55').trim())
    expect(r.ok && r.frame).toEqual({ type: 'P', values: { kp: 0.08, kd: 3.8, vrecta: 114, fuerza: 0.55 } })
  })

  it('rechaza ajustes mal formados', () => {
    expect(parseLine(wrapFrame('P,kp').trim()).ok).toBe(false)
    expect(parseLine(wrapFrame('P,kp=abc').trim()).ok).toBe(false)
  })

  it('ignora basura antes del $', () => {
    const r = parseLine('\u0000ÿxx' + wrapFrame('O,42').trim())
    expect(r.ok && r.frame).toEqual({ type: 'O', token: 42 })
  })

  it('decodifica vueltas', () => {
    expect(parseLine(wrapFrame('L,LAP,12850').trim())).toMatchObject({ ok: true, frame: { type: 'L', message: 'LAP,12850' } })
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
    expect(cmd.set('vrecta', 114)).toBe(wrapFrame('SET,vrecta,114'))
  })
  it('START con y sin espera', () => {
    expect(cmd.start()).toBe(wrapFrame('START'))
    expect(cmd.start(3000)).toBe(wrapFrame('START,3000'))
  })
  it('agrega checksum al texto libre', () => {
    expect(cmd.raw('$get')).toBe(wrapFrame('get'))
    expect(cmd.raw('GET*56')).toBe('$GET*56\n')
  })
})
