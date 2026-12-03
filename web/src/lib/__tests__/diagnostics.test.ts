import { describe, expect, it } from 'vitest'
import type { ConsoleLine } from '../consoleLog'
import { buildDiagnosticReport, REPORT_CONSOLE_LINES } from '../diagnostics'

const T0 = Date.UTC(2026, 11, 3, 14, 0, 0)

function line(i: number, dir: ConsoleLine['dir'], text: string, telemetry = false): ConsoleLine {
  return { id: i, time: T0 + i * 1000, dir, text, telemetry }
}

const env = {
  browserLabel: 'Chrome 131',
  osLabel: 'macOS',
  chromiumMajor: 131,
  secure: true,
  inIframe: false,
  hasSerial: true,
  hasSerialBluetooth: true,
  hasWebBluetooth: true,
}

describe('buildDiagnosticReport', () => {
  it('reúne app, navegador, sistema, intentos con el error del navegador y la consola sin telemetría', () => {
    const text = buildDiagnosticReport({
      version: '1.0.0',
      buildDate: '2026-12-03',
      url: 'https://btelemetria.example/',
      env,
      status: 'desconectado',
      remembered: ['Módulo Bluetooth (SPP)', 'BT04-A · Bluetooth LE'],
      now: new Date(T0 + 60_000),
      events: [
        { at: T0, text: 'Intento: Bluetooth clásico (RFCOMM), con la lista del navegador' },
        { at: T0 + 1000, text: 'Puerto elegido en la lista: Módulo Bluetooth (SPP) · getInfo {"bluetoothServiceClassId":"00001101-0000-1000-8000-00805f9b34fb"}' },
        { at: T0 + 2000, text: 'Falló el intento (navegador: NetworkError: Failed to open serial port.). No respondió. Intento 2 de 3…' },
        { at: T0 + 9000, text: 'Error [open-failed]: El módulo Bluetooth no respondió después de 3 intentos. | navegador: NetworkError: Failed to open serial port.' },
        { at: T0 + 20000, text: 'Intento: Bluetooth LE, con la lista del navegador' },
        { at: T0 + 21000, text: 'Dispositivo BLE: "BT04-A" (elegido en la lista)' },
        { at: T0 + 22000, text: 'Servicios BLE visibles: ffe0: ffe1 (read/notify), ffe2 (write/writeNoResp)' },
      ],
      console: [line(1, 'info', 'Conectado a BT04-A · Bluetooth LE'), line(2, 'in', '$T,1,2,3*00', true), line(3, 'err', 'Se perdió la conexión')],
    })
    expect(text).toContain('App: 1.0.0 (2026-12-03) · https://btelemetria.example/')
    expect(text).toContain('Navegador: Chrome 131 (Chromium 131) · Sistema: macOS')
    expect(text).toContain('Bluetooth clásico directo (RFCOMM): sí · Web Bluetooth: sí')
    expect(text).toContain('Autorizados: Módulo Bluetooth (SPP); BT04-A · Bluetooth LE')
    expect(text).toContain('14:00:02  Falló el intento (navegador: NetworkError: Failed to open serial port.)')
    expect(text).toContain('| navegador: NetworkError: Failed to open serial port.')
    expect(text).toContain('Dispositivo BLE: "BT04-A"')
    expect(text).toContain('Servicios BLE visibles: ffe0: ffe1 (read/notify), ffe2 (write/writeNoResp)')
    expect(text).toContain('Consola (últimas 2 líneas, sin telemetría):')
    expect(text).toContain('14:00:03  ERR  Se perdió la conexión')
    expect(text).not.toContain('$T,1,2,3')
    // Nada del userAgent completo
    expect(text).not.toMatch(/Mozilla|AppleWebKit/)
  })

  it('sin intentos ni consola lo dice, y la consola se recorta a las últimas líneas', () => {
    const many = Array.from({ length: REPORT_CONSOLE_LINES + 10 }, (_, i) => line(i, 'info', `línea ${i}`))
    const text = buildDiagnosticReport({ version: 'dev', url: 'http://localhost/', env, status: 'desconectado', events: [], console: many })
    expect(text).toContain('(ninguno en esta pestaña)')
    expect(text).toContain(`Consola (últimas ${REPORT_CONSOLE_LINES} líneas`)
    expect(text).not.toContain('línea 9\n')
    expect(text).toContain(`línea ${REPORT_CONSOLE_LINES + 9}`)
    const empty = buildDiagnosticReport({ version: 'dev', url: 'http://localhost/', env, status: 'desconectado', events: [], console: [] })
    expect(empty).toContain('(vacía)')
  })
})
