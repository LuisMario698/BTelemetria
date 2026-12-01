import { describe, expect, it } from 'vitest'
import { lostConnectionText, mapBleError, mapSerialOpenError, mapSerialRequestError } from '../errors'

// Mensajes reales de Chromium
const dom = (name: string, message: string) => new DOMException(message, name)

describe('mapSerialRequestError', () => {
  it('NotFoundError = cancelado, con pista de emparejar según el SO', () => {
    const mac = mapSerialRequestError(dom('NotFoundError', 'No port selected by the user.'), 'mac', 'bluetooth')
    expect(mac.code).toBe('cancelled')
    expect(mac.hint).toContain('Ajustes del Sistema')
    const win = mapSerialRequestError(dom('NotFoundError', 'No port selected by the user.'), 'windows', 'bluetooth')
    expect(win.hint).toContain('Avanzado')
    const any = mapSerialRequestError(dom('NotFoundError', 'No port selected by the user.'), 'mac', 'any')
    expect(any.hint).toContain('cable USB')
  })

  it('SecurityError por permissions policy (iframe)', () => {
    const e = mapSerialRequestError(dom('SecurityError', 'Access to the feature "serial" is disallowed by permissions policy.'), 'mac', 'bluetooth')
    expect(e.code).toBe('blocked-policy')
    expect(e.hint).toContain('https://')
  })

  it('SecurityError por gesto vencido', () => {
    const e = mapSerialRequestError(
      dom('SecurityError', "Failed to execute 'requestPort' on 'Serial': Must be handling a user gesture to show a permission request."),
      'windows',
      'any',
    )
    expect(e.code).toBe('gesture')
  })

  it('TypeError de filtro (Firefox)', () => {
    const e = mapSerialRequestError(new TypeError('A filter must provide a property to filter by.'), 'mac', 'bluetooth')
    expect(e.code).toBe('unsupported')
  })
})

describe('mapSerialOpenError', () => {
  it('InvalidStateError = puerto ocupado', () => {
    expect(mapSerialOpenError(dom('InvalidStateError', 'The port is already open.'), 'mac', 'serial').code).toBe('busy')
  })

  it('NetworkError en Bluetooth: el HC-05 no respondió', () => {
    const e = mapSerialOpenError(dom('NetworkError', 'Failed to open serial port.'), 'mac', 'bluetooth')
    expect(e.code).toBe('open-failed')
    expect(e.message).toContain('HC-05')
    expect(e.hint).toContain('olvida')
  })

  it('NetworkError por cable en Windows menciona el COM saliente', () => {
    const e = mapSerialOpenError(dom('NetworkError', 'Failed to open serial port.'), 'windows', 'serial')
    expect(e.hint).toContain('saliente')
  })
})

describe('mapBleError', () => {
  it('usuario canceló', () => {
    expect(mapBleError(dom('NotFoundError', 'User cancelled the requestDevice() chooser.'), 'mac', 'request').code).toBe('cancelled')
  })

  it('adaptador apagado o sin permiso del sistema', () => {
    const e = mapBleError(dom('NotFoundError', 'Bluetooth adapter not available.'), 'mac', 'request')
    expect(e.code).toBe('adapter-off')
    expect(e.hint).toContain('Privacidad y seguridad')
  })

  it('Brave con Web Bluetooth desactivado', () => {
    expect(mapBleError(dom('NotFoundError', 'Web Bluetooth API globally disabled.'), 'windows', 'request').code).toBe('brave-disabled')
  })

  it('permiso bloqueado', () => {
    expect(mapBleError(dom('NotFoundError', 'Bluetooth permission has been blocked.'), 'windows', 'request').code).toBe('denied')
  })

  it('sin servicio UART al conectar', () => {
    expect(mapBleError(dom('NotFoundError', 'No Services matching UUID 0000ffe0 found in Device.'), 'mac', 'connect').code).toBe('no-service')
  })

  it('fallo de red GATT', () => {
    expect(mapBleError(dom('NetworkError', 'Connection failed for unknown reason.'), 'mac', 'connect').code).toBe('open-failed')
  })

  it('iframe y gesto', () => {
    expect(mapBleError(dom('SecurityError', 'Access to the feature "bluetooth" is disallowed by permissions policy.'), 'mac', 'request').code).toBe(
      'blocked-policy',
    )
    expect(mapBleError(dom('SecurityError', 'Must be handling a user gesture to show a permission request.'), 'mac', 'request').code).toBe('gesture')
  })
})

describe('textos en español', () => {
  it('conexión perdida: mensaje en español y el texto de Chrome solo como detalle', () => {
    const r = lostConnectionText(dom('NetworkError', 'The device has been lost.'), 'bluetooth')
    expect(r.reason).toBe('Se perdió la conexión Bluetooth con el carrito. ¿Se apagó o se alejó?')
    expect(r.reason).not.toContain('device')
    expect(r.detail).toContain('The device has been lost.')
  })

  it('errores BLE desconocidos no muestran el inglés de Chrome', () => {
    const e = mapBleError(dom('UnknownError', 'GATT operation failed for unknown reason.'), 'mac', 'connect')
    expect(e.message).not.toContain('GATT')
    expect(e.detail).toContain('GATT operation failed')
  })
})
