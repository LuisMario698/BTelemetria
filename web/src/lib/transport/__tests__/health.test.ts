import { describe, expect, it } from 'vitest'
import { diagnoseNoData } from '../health'

describe('diagnoseNoData', () => {
  it('con tramas válidas no hay aviso', () => {
    expect(diagnoseNoData({ bytes: 500, valid: 3, invalid: 1 }, 'bluetooth', 'mac')).toBeNull()
  })

  it('el simulador nunca avisa', () => {
    expect(diagnoseNoData({ bytes: 0, valid: 0, invalid: 0 }, 'simulator', 'mac')).toBeNull()
  })

  it('bytes sin tramas = velocidad distinta, con el baud elegido', () => {
    const d = diagnoseNoData({ bytes: 900, valid: 0, invalid: 4 }, 'serial', 'windows', 115200)
    expect(d?.kind).toBe('garbage')
    expect(d?.causes[0]).toContain('115200')
    expect(d?.causes[0]).toContain('9600')
  })

  it('bytes sin tramas con el baud del firmware: no dice que no coincide', () => {
    const d = diagnoseNoData({ bytes: 900, valid: 0, invalid: 4 }, 'serial', 'mac', 9600)
    expect(d?.causes[0]).toContain('Si cambiaste SERIAL_BAUD')
    expect(d?.causes.join(' ')).toContain('AT+UART')
  })

  it('HC-05 en silencio: primero el firmware; nada de "apagado" (el enlace RFCOMM ya abrió)', () => {
    const d = diagnoseNoData({ bytes: 0, valid: 0, invalid: 0 }, 'bluetooth', 'mac')
    expect(d?.kind).toBe('silent')
    expect(d?.causes[0]).toContain('firmware')
    expect(d?.causes.join(' ')).not.toContain('apagado')
    expect(d?.causes.join(' ')).not.toContain('parpadea rápido')
  })

  it('BLE en silencio: tampoco sugiere que el carrito esté apagado', () => {
    const d = diagnoseNoData({ bytes: 0, valid: 0, invalid: 0 }, 'ble', 'windows')
    expect(d?.causes[0]).toContain('firmware')
    expect(d?.causes.join(' ')).not.toContain('apagado')
  })

  it('puerto del sistema en silencio: sí puede estar apagado (abre sin enlace)', () => {
    const d = diagnoseNoData({ bytes: 0, valid: 0, invalid: 0 }, 'serial', 'mac')
    expect(d?.causes.join(' ')).toContain('apagado')
    expect(d?.causes.join(' ')).toContain('cu.HC-05-DevB')
  })

  it('puerto en Windows sin datos: sugiere el COM saliente', () => {
    const d = diagnoseNoData({ bytes: 0, valid: 0, invalid: 0 }, 'serial', 'windows')
    expect(d?.causes[0]).toContain('saliente')
  })
})
