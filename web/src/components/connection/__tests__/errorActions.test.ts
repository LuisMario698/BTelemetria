import { describe, expect, it } from 'vitest'
import { parseEnv, type EnvInput } from '../../../lib/env'
import { mapBleError, mapSerialOpenError } from '../../../lib/transport/errors'
import { TransportError } from '../../../lib/transport/Transport'
import { canCopyDiagnostic, errorActions, primaryKey, type RememberedLike } from '../errorActions'

const MAC_CHROME = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
const WIN_CHROME = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
const env = (userAgent: string, extra: Partial<EnvInput> = {}) =>
  parseEnv({ userAgent, secure: true, inIframe: false, hasSerial: true, hasWebBluetooth: true, ...extra })

const dom = (name: string, message: string) => new DOMException(message, name)
/** Lo que deja el Bluetooth clásico en Mac tras los 3 intentos */
const rfcommFailed = mapSerialOpenError(dom('NetworkError', 'Failed to open serial port.'), 'mac', 'bluetooth', 3)

describe('errorActions', () => {
  it('Bluetooth clásico falló en Mac: "Probar con Bluetooth LE" es la acción principal, y también el puerto del sistema', () => {
    const acts = errorActions({ error: rfcommFailed, kind: 'bluetooth' }, env(MAC_CHROME))
    expect(acts).toEqual([
      { method: 'ble', label: 'Probar con Bluetooth LE', primary: true },
      { method: 'serial', label: 'Probar con Puerto serie' },
    ])
  })

  it('en Windows BLE también se ofrece, pero no como principal', () => {
    const acts = errorActions({ error: rfcommFailed, kind: 'bluetooth' }, env(WIN_CHROME))
    expect(acts[0]).toMatchObject({ method: 'ble', primary: false })
  })

  it('sin Web Bluetooth no ofrece BLE', () => {
    const acts = errorActions({ error: rfcommFailed, kind: 'bluetooth' }, env(MAC_CHROME, { hasWebBluetooth: false }))
    expect(acts.map((a) => a.method)).toEqual(['serial'])
  })

  it('el puerto cu.* de Mac no abrió: Bluetooth LE es la acción principal (no "Reconectar" al puerto que falló)', () => {
    const e = mapSerialOpenError(dom('NetworkError', 'Failed to open serial port.'), 'mac', 'serial', 3, true)
    expect(errorActions({ error: e, kind: 'serial' }, env(MAC_CHROME))).toEqual([{ method: 'ble', label: 'Probar con Bluetooth LE', primary: true }])
  })

  it('un cable USB o un puerto ocupado en Mac no ofrecen Bluetooth LE', () => {
    const usb = mapSerialOpenError(dom('NetworkError', 'Failed to open serial port.'), 'mac', 'serial', 1, false)
    expect(errorActions({ error: usb, kind: 'serial' }, env(MAC_CHROME))).toEqual([])
    const busy = mapSerialOpenError(dom('NetworkError', 'Resource busy'), 'mac', 'serial', 3, true)
    expect(errorActions({ error: busy, kind: 'serial' }, env(MAC_CHROME))).toEqual([])
  })

  it('BLE sin servicio UART: ofrece Bluetooth clásico', () => {
    const e = new TransportError('X no tiene un servicio UART conocido.', 'no-service')
    expect(errorActions({ error: e, kind: 'ble' }, env(MAC_CHROME))).toEqual([{ method: 'bluetooth', label: 'Probar con Bluetooth clásico' }])
  })

  it('BLE no respondió: buscar de nuevo (principal) o Bluetooth clásico', () => {
    const e = mapBleError(dom('NetworkError', 'Connection failed for unknown reason.'), 'mac', 'connect')
    expect(errorActions({ error: e, kind: 'ble' }, env(MAC_CHROME)).map((a) => [a.method, !!a.primary])).toEqual([
      ['ble', true],
      ['bluetooth', false],
    ])
    // En Mac la pista recuerda olvidar el emparejamiento clásico
    expect(e.hint).toMatch(/olvídalo/)
  })

  it('cancelar no ofrece nada ni diagnóstico', () => {
    const e = new TransportError('No se eligió ningún dispositivo.', 'cancelled')
    expect(errorActions({ error: e, kind: 'bluetooth' }, env(MAC_CHROME))).toEqual([])
    expect(canCopyDiagnostic(e)).toBe(false)
    expect(canCopyDiagnostic(rfcommFailed)).toBe(true)
  })

  it('el error de RFCOMM en Mac explica el caso del módulo doble (BT04-A)', () => {
    expect(rfcommFailed.message).toBe('El módulo Bluetooth no respondió después de 3 intentos.')
    expect(rfcommFailed.steps?.some((s) => /BT04-A.*Bluetooth LE/.test(s))).toBe(true)
  })
})

describe('primaryKey (el único botón azul del diálogo)', () => {
  const mac = env(MAC_CHROME)
  /** El puerto RFCOMM que Chrome dejó autorizado aunque nunca abrió */
  const spp: RememberedLike = { id: 'serial-0', kind: 'bluetooth' }

  it('sin error y sin historial: el primer método disponible, no el puerto que nunca abrió', () => {
    expect(primaryKey({ env: mac, suggested: [], failed: false, remembered: [spp], lastLink: null })).toBe('bluetooth')
  })

  it('si la última vez funcionó Bluetooth LE, ese es el principal (no "Reconectar" al RFCOMM que falló)', () => {
    expect(primaryKey({ env: mac, suggested: [], failed: false, remembered: [spp], lastLink: { kind: 'ble', name: 'BT04-A' } })).toBe('ble')
  })

  it('el último dispositivo que sí conectó va primero', () => {
    const last: RememberedLike = { id: 'ble-x', kind: 'ble', last: true }
    expect(primaryKey({ env: mac, suggested: [], failed: false, remembered: [spp, last], lastLink: { kind: 'ble' } })).toBe('mem-ble-x')
    const sppOk: RememberedLike = { ...spp, last: true }
    expect(primaryKey({ env: mac, suggested: [], failed: false, remembered: [sppOk], lastLink: { kind: 'bluetooth' } })).toBe('mem-serial-0')
  })

  it('con la acción principal del aviso de error, nada más es primario', () => {
    const suggested = errorActions({ error: rfcommFailed, kind: 'bluetooth' }, mac)
    expect(primaryKey({ env: mac, suggested, failed: true, remembered: [{ ...spp, last: true }], lastLink: null })).toBeNull()
  })

  it('con un error a la vista, nunca un dispositivo autorizado (sería repetir lo que falló)', () => {
    const win = env(WIN_CHROME)
    const suggested = errorActions({ error: rfcommFailed, kind: 'bluetooth' }, win)
    expect(primaryKey({ env: win, suggested, failed: true, remembered: [{ ...spp, last: true }], lastLink: null })).toBe('bluetooth')
  })
})
