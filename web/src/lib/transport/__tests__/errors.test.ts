import { describe, expect, it } from 'vitest'
import { DUAL_MODE_MAC_STEP, isRetryableGattError, isRetryableOpenError, lostConnectionText, mapBleError, mapSerialOpenError, mapSerialRequestError } from '../errors'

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

  it('NetworkError en Bluetooth: el módulo no respondió, con las causas reales en orden', () => {
    const e = mapSerialOpenError(dom('NetworkError', 'Failed to open serial port.'), 'mac', 'bluetooth')
    expect(e.code).toBe('open-failed')
    expect(e.message).toBe('El módulo Bluetooth no respondió.')
    // En Mac el paso de Bluetooth LE va primero (es el botón principal del aviso), y el de
    // olvidar y volver a emparejar es solo para HC-05/HC-06: no se contradicen
    expect(e.steps).toEqual([
      DUAL_MODE_MAC_STEP,
      'Revisa que el carrito esté prendido y cerca. Si lo acabas de prender o de desconectar, espera unos 5 s y vuelve a intentar.',
      'El módulo acepta una sola conexión. Si su LED queda fijo, o da dos parpadeos seguidos y una pausa, ya está conectado: desconéctalo del celular, o cierra el Monitor Serie de Arduino u otro navegador.',
      'Si es HC-05 o HC-06 y sigue: en Ajustes del Sistema → Bluetooth, junto al módulo haz clic en (i) → Olvidar este dispositivo y vuelve a emparejarlo (PIN 1234).',
    ])
    // El paso del módulo doble lleva a Bluetooth LE y sirve para "BT04-…" (DX-BT04-A, BT04-E)
    expect(DUAL_MODE_MAC_STEP).toMatch(/BT04-A o algo que empieza con BT04.*Bluetooth LE, sin emparejar/)
    expect(e.bluetoothPort).toBe(true)
    // La pista de texto (consola, toasts) es la misma lista en una línea
    expect(e.hint).toBe(e.steps?.join(' '))
  })

  it('el texto del navegador solo va en el detalle (consola)', () => {
    const e = mapSerialOpenError(dom('NetworkError', 'Failed to open serial port.'), 'mac', 'bluetooth')
    expect(e.detail).toBe('NetworkError: Failed to open serial port.')
    expect(`${e.message} ${e.hint}`).not.toMatch(/Failed|serial port/)
  })

  it('el último paso (olvidar y emparejar) depende del sistema', () => {
    const steps = (os: Parameters<typeof mapSerialOpenError>[1]) =>
      mapSerialOpenError(dom('NetworkError', 'Failed to open serial port.'), os, 'bluetooth').steps ?? []
    expect(steps('windows')[2]).toBe('Si sigue, en Configuración → Bluetooth y dispositivos, quita el módulo y vuelve a emparejarlo (PIN 1234).')
    expect(steps('android')[2]).toBe('Si sigue, en Ajustes → Bluetooth, olvida el módulo y vuelve a emparejarlo (PIN 1234).')
    expect(steps('linux')[2]).toContain('vuelve a emparejarlo')
    // El paso de Bluetooth LE para módulos dobles solo va en Mac
    expect(steps('mac')).toHaveLength(4)
    expect(steps('windows')).toHaveLength(3)
    // Lo más común primero (en Mac, después del paso de Bluetooth LE): prendido y cerca; luego, una sola conexión
    for (const os of ['mac', 'windows', 'android', 'linux'] as const) {
      const rest = os === 'mac' ? steps(os).slice(1) : steps(os)
      expect(rest[0]).toMatch(/prendido y cerca/)
      expect(rest[1]).toMatch(/una sola conexión/)
    }
    expect(steps('mac')[0]).toBe(DUAL_MODE_MAC_STEP)
  })

  it('el título dice cuántos intentos se hicieron', () => {
    const err = dom('NetworkError', 'Failed to open serial port.')
    expect(mapSerialOpenError(err, 'mac', 'bluetooth', 3).message).toBe('El módulo Bluetooth no respondió después de 3 intentos.')
    expect(mapSerialOpenError(err, 'mac', 'serial', 3).message).toBe('No se pudo abrir el puerto después de 3 intentos.')
    expect(mapSerialOpenError(err, 'mac', 'serial').message).toBe('No se pudo abrir el puerto.')
  })

  it('cu.HC-05 en Mac: pide revisar que el carrito esté prendido y cerca', () => {
    expect(mapSerialOpenError(dom('NetworkError', 'Failed to open serial port.'), 'mac', 'serial').hint).toContain('prendido y cerca')
  })

  it('NetworkError por cable en Windows menciona el COM saliente', () => {
    const e = mapSerialOpenError(dom('NetworkError', 'Failed to open serial port.'), 'windows', 'serial')
    expect(e.hint).toContain('saliente')
  })
})

describe('isRetryableOpenError', () => {
  it('reintenta NetworkError y errores desconocidos de RFCOMM', () => {
    expect(isRetryableOpenError(dom('NetworkError', 'Failed to open serial port.'))).toBe(true)
    expect(isRetryableOpenError(dom('UnknownError', 'Something failed.'))).toBe(true)
  })

  it('no reintenta si ya está abierto, por permisos o por opciones', () => {
    expect(isRetryableOpenError(dom('InvalidStateError', 'The port is already open.'))).toBe(false)
    expect(isRetryableOpenError(dom('SecurityError', 'Access denied.'))).toBe(false)
    expect(isRetryableOpenError(dom('NotAllowedError', 'Permission denied.'))).toBe(false)
    expect(isRetryableOpenError(new TypeError('Requested buffer size out of range.'))).toBe(false)
  })

  it('gatt.connect() solo se reintenta con NetworkError', () => {
    expect(isRetryableGattError(dom('NetworkError', 'Connection failed for unknown reason.'))).toBe(true)
    expect(isRetryableGattError(dom('NotFoundError', 'No Services matching UUID found in Device.'))).toBe(false)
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
