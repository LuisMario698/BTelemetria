import { describe, expect, it } from 'vitest'
import { envIssues, methodAvailability, parseEnv, type EnvInput } from '../../env'

const UA = {
  macChrome: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  winEdge:
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0',
  winChrome110: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/110.0.0.0 Safari/537.36',
  macFirefox: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:151.0) Gecko/20100101 Firefox/151.0',
  android138: 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/138.0.0.0 Mobile Safari/537.36',
  android120: 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36',
  macSafari: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15',
  iphone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0 Mobile/15E148 Safari/604.1',
  linuxChrome: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
}

function input(userAgent: string, extra: Partial<EnvInput> = {}): EnvInput {
  return { userAgent, secure: true, inIframe: false, hasSerial: true, hasWebBluetooth: true, ...extra }
}

describe('parseEnv', () => {
  it('Chrome en Mac (con userAgentData)', () => {
    const env = parseEnv(
      input(UA.macChrome, {
        uaData: {
          platform: 'macOS',
          brands: [
            { brand: 'Google Chrome', version: '131' },
            { brand: 'Chromium', version: '131' },
            { brand: 'Not_A Brand', version: '24' },
          ],
        },
      }),
    )
    expect(env.os).toBe('mac')
    expect(env.browser).toBe('chrome')
    expect(env.browserLabel).toBe('Chrome 131')
    expect(env.hasSerialBluetooth).toBe(true)
    expect(methodAvailability(env, 'bluetooth').ok).toBe(true)
    expect(methodAvailability(env, 'ble').ok).toBe(true)
    // En Mac siempre se recuerda emparejar y dar permiso de Bluetooth
    expect(envIssues(env).some((i) => i.text.includes('Privacidad y seguridad'))).toBe(true)
  })

  it('Edge en Windows (solo userAgent)', () => {
    const env = parseEnv(input(UA.winEdge))
    expect(env.os).toBe('windows')
    expect(env.browser).toBe('edge')
    expect(env.version).toBe(131)
    expect(env.chromium).toBe(true)
    expect(envIssues(env).some((i) => i.text.includes('Avanzado'))).toBe(true)
  })

  it('Chrome viejo: puerto serie sí, Bluetooth directo no', () => {
    const env = parseEnv(input(UA.winChrome110))
    expect(env.hasSerialBluetooth).toBe(false)
    expect(methodAvailability(env, 'serial').ok).toBe(true)
    const bt = methodAvailability(env, 'bluetooth')
    expect(bt.ok).toBe(false)
    expect(bt.reason).toContain('117')
  })

  it('Brave: detectado por navigator.brave y sin Web Serial', () => {
    const env = parseEnv(input(UA.macChrome, { isBrave: true, hasSerial: false }))
    expect(env.browser).toBe('brave')
    const bt = methodAvailability(env, 'bluetooth')
    expect(bt.ok).toBe(false)
    expect(bt.reason).toContain('brave://flags')
    expect(envIssues(env).some((i) => i.text.includes('brave://flags'))).toBe(true)
  })

  it('Brave: detectado por la marca de userAgentData', () => {
    const env = parseEnv(input(UA.macChrome, { uaData: { platform: 'macOS', brands: [{ brand: 'Brave', version: '131' }] } }))
    expect(env.browser).toBe('brave')
    expect(env.browserLabel).toBe('Brave 131')
  })

  it('Firefox 151: puerto serie sí, Bluetooth directo y BLE no', () => {
    const env = parseEnv(input(UA.macFirefox, { hasWebBluetooth: false }))
    expect(env.browser).toBe('firefox')
    expect(env.chromium).toBe(false)
    expect(env.hasSerialBluetooth).toBe(false)
    expect(methodAvailability(env, 'serial').ok).toBe(true)
    expect(methodAvailability(env, 'bluetooth').reason).toContain('Puerto serie')
    expect(methodAvailability(env, 'ble').ok).toBe(false)
  })

  it('Chrome 138 en Android abre RFCOMM; Chrome 120 no tiene Web Serial', () => {
    const ok = parseEnv(input(UA.android138))
    expect(ok.os).toBe('android')
    expect(ok.mobile).toBe(true)
    expect(methodAvailability(ok, 'bluetooth').ok).toBe(true)

    const old = parseEnv(input(UA.android120, { hasSerial: false }))
    expect(methodAvailability(old, 'bluetooth').reason).toContain('138')
  })

  it('iPad que se presenta como Mac: no compatible', () => {
    const env = parseEnv(input(UA.macSafari, { maxTouchPoints: 5, hasSerial: false, hasWebBluetooth: false }))
    expect(env.os).toBe('ios')
    expect(methodAvailability(env, 'bluetooth').ok).toBe(false)
    expect(methodAvailability(env, 'simulator').ok).toBe(true)
    expect(envIssues(env)[0].level).toBe('bad')
  })

  it('iPhone con Chrome (CriOS): iOS, sin capacidades', () => {
    const env = parseEnv(input(UA.iphone, { hasSerial: false, hasWebBluetooth: false }))
    expect(env.os).toBe('ios')
    expect(env.browser).toBe('chrome')
    expect(env.chromium).toBe(false)
  })

  it('Safari en Mac', () => {
    const env = parseEnv(input(UA.macSafari, { maxTouchPoints: 0, hasSerial: false, hasWebBluetooth: false }))
    expect(env.os).toBe('mac')
    expect(env.browser).toBe('safari')
    expect(methodAvailability(env, 'serial').reason).toContain('Safari')
  })

  it('iframe sin permiso: bloqueado con enlace para abrir aparte', () => {
    const env = parseEnv(input(UA.macChrome, { inIframe: true, serialPolicy: false, bluetoothPolicy: false }))
    expect(methodAvailability(env, 'bluetooth').ok).toBe(false)
    expect(methodAvailability(env, 'ble').ok).toBe(false)
    const issue = envIssues(env, 'https://ejemplo.test/')[0]
    expect(issue.level).toBe('bad')
    expect(issue.link?.href).toBe('https://ejemplo.test/')
  })

  it('http inseguro', () => {
    const env = parseEnv(input(UA.winEdge, { secure: false }))
    expect(methodAvailability(env, 'serial').reason).toContain('HTTPS')
  })

  it('Linux sin Web Bluetooth: indica la flag', () => {
    const env = parseEnv(input(UA.linuxChrome, { hasWebBluetooth: false }))
    expect(env.os).toBe('linux')
    expect(methodAvailability(env, 'ble').reason).toContain('chrome://flags')
  })
})
