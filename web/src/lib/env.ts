/**
 * Detección del navegador, el sistema operativo y el contexto de la página.
 * Sirve para explicar, antes de que el usuario lo intente, por qué no podría
 * conectarse (Brave, Safari, iPhone, http://, página dentro de otra...).
 *
 * parseEnv() es pura (se prueba con userAgent simulados); detectEnv() lee el navegador.
 */

export type OsName = 'mac' | 'windows' | 'linux' | 'chromeos' | 'android' | 'ios' | 'other'
export type BrowserName = 'chrome' | 'edge' | 'brave' | 'opera' | 'samsung' | 'firefox' | 'safari' | 'other'
export type ConnectMethod = 'bluetooth' | 'ble' | 'serial' | 'simulator'

/** Dirección pública de la página (para abrirla fuera de un iframe) */
export const APP_URL = 'https://btelemetria.luismario698g.workers.dev'

/**
 * Frase fija para los módulos dobles (Bluetooth clásico y LE) como el DX-BT04-A:
 * en la lista salen como "BT04-A", "BT04-E", "DX-BT04-A"… En Mac el RFCOMM de
 * Chrome falla seguido con ellos y por Bluetooth LE no hace falta emparejar.
 */
export const DUAL_MODE_ASK = '¿En la lista sale BT04-A o algo que empieza con BT04?'

/** Bluetooth RFCOMM en Web Serial: Chrome/Edge 117 en escritorio, 138 en Android */
const SERIAL_BT_DESKTOP = 117
const SERIAL_BT_ANDROID = 138

export interface UaBrand {
  brand: string
  version: string
}

export interface EnvInput {
  userAgent: string
  /** navigator.userAgentData (solo Chromium) */
  uaData?: { brands?: UaBrand[]; platform?: string; mobile?: boolean } | null
  maxTouchPoints?: number
  secure: boolean
  inIframe: boolean
  /** 'brave' in navigator */
  isBrave?: boolean
  hasSerial: boolean
  hasWebBluetooth: boolean
  hasBluetoothGetDevices?: boolean
  /** document.featurePolicy.allowsFeature('serial'); undefined si el navegador no lo expone */
  serialPolicy?: boolean
  bluetoothPolicy?: boolean
}

export interface Env {
  os: OsName
  osLabel: string
  browser: BrowserName
  /** p. ej. "Chrome 131" */
  browserLabel: string
  /** Versión mayor del navegador */
  version: number | null
  /** Motor Chromium (Chrome, Edge, Brave, Opera, Samsung) fuera de iOS */
  chromium: boolean
  chromiumMajor: number | null
  mobile: boolean
  secure: boolean
  inIframe: boolean
  serialAllowedByPolicy: boolean
  bluetoothAllowedByPolicy: boolean
  hasSerial: boolean
  /** Web Serial acepta bluetoothServiceClassId (módulo clásico directo por RFCOMM) */
  hasSerialBluetooth: boolean
  hasWebBluetooth: boolean
  hasBluetoothGetDevices: boolean
}

const OS_LABEL: Record<OsName, string> = {
  mac: 'macOS',
  windows: 'Windows',
  linux: 'Linux',
  chromeos: 'ChromeOS',
  android: 'Android',
  ios: 'iOS / iPadOS',
  other: 'Desconocido',
}

const BROWSER_LABEL: Record<BrowserName, string> = {
  chrome: 'Chrome',
  edge: 'Edge',
  brave: 'Brave',
  opera: 'Opera',
  samsung: 'Samsung Internet',
  firefox: 'Firefox',
  safari: 'Safari',
  other: 'Navegador desconocido',
}

function major(v: string | undefined | null): number | null {
  if (!v) return null
  const n = parseInt(v, 10)
  return Number.isFinite(n) ? n : null
}

function matchMajor(ua: string, re: RegExp): number | null {
  const m = ua.match(re)
  return m ? major(m[1]) : null
}

function detectOs(input: EnvInput): OsName {
  const ua = input.userAgent
  // iOS antes que Mac: el iPad se presenta como "Macintosh" pero tiene pantalla táctil
  if (/iPhone|iPad|iPod|CriOS|FxiOS|EdgiOS/.test(ua)) return 'ios'
  const platform = input.uaData?.platform?.toLowerCase() ?? ''
  if (platform) {
    if (platform.includes('mac')) return 'mac'
    if (platform.includes('win')) return 'windows'
    if (platform.includes('android')) return 'android'
    if (platform.includes('chrome')) return 'chromeos'
    if (platform.includes('linux')) return 'linux'
  }
  if (/Android/.test(ua)) return 'android'
  if (/Macintosh|Mac OS X/.test(ua)) return (input.maxTouchPoints ?? 0) > 1 ? 'ios' : 'mac'
  if (/Windows/.test(ua)) return 'windows'
  if (/CrOS/.test(ua)) return 'chromeos'
  if (/Linux/.test(ua)) return 'linux'
  return 'other'
}

function detectBrowser(input: EnvInput, os: OsName): { browser: BrowserName; version: number | null; chromiumMajor: number | null } {
  const ua = input.userAgent
  const brands = input.uaData?.brands ?? []
  const brand = (name: string) => brands.find((b) => b.brand.toLowerCase().includes(name))
  const chromiumMajor = major(brand('chromium')?.version) ?? matchMajor(ua, /Chrome\/(\d+)/)

  if (os === 'ios') {
    // En iOS todos usan WebKit: el nombre solo sirve para el diagnóstico
    if (/CriOS\/(\d+)/.test(ua)) return { browser: 'chrome', version: matchMajor(ua, /CriOS\/(\d+)/), chromiumMajor: null }
    if (/EdgiOS\/(\d+)/.test(ua)) return { browser: 'edge', version: matchMajor(ua, /EdgiOS\/(\d+)/), chromiumMajor: null }
    if (/FxiOS\/(\d+)/.test(ua)) return { browser: 'firefox', version: matchMajor(ua, /FxiOS\/(\d+)/), chromiumMajor: null }
    return { browser: 'safari', version: matchMajor(ua, /Version\/(\d+)/), chromiumMajor: null }
  }

  if (input.isBrave || brand('brave')) {
    return { browser: 'brave', version: major(brand('brave')?.version) ?? chromiumMajor, chromiumMajor }
  }
  const edge = brand('edge')
  if (edge || /Edg(A)?\/(\d+)/.test(ua)) {
    return { browser: 'edge', version: major(edge?.version) ?? matchMajor(ua, /Edg(?:A)?\/(\d+)/), chromiumMajor }
  }
  const opera = brand('opera')
  if (opera || /OPR\/(\d+)/.test(ua)) {
    return { browser: 'opera', version: major(opera?.version) ?? matchMajor(ua, /OPR\/(\d+)/), chromiumMajor }
  }
  if (/SamsungBrowser\/(\d+)/.test(ua)) {
    return { browser: 'samsung', version: matchMajor(ua, /SamsungBrowser\/(\d+)/), chromiumMajor }
  }
  if (/Firefox\/(\d+)/.test(ua)) return { browser: 'firefox', version: matchMajor(ua, /Firefox\/(\d+)/), chromiumMajor: null }
  if (brand('google chrome') || /Chrome\/(\d+)/.test(ua)) {
    return { browser: 'chrome', version: major(brand('google chrome')?.version) ?? chromiumMajor, chromiumMajor }
  }
  if (/Version\/(\d+).*Safari/.test(ua)) return { browser: 'safari', version: matchMajor(ua, /Version\/(\d+)/), chromiumMajor: null }
  return { browser: 'other', version: null, chromiumMajor }
}

export function parseEnv(input: EnvInput): Env {
  const os = detectOs(input)
  const { browser, version, chromiumMajor } = detectBrowser(input, os)
  const chromium = os !== 'ios' && ['chrome', 'edge', 'brave', 'opera', 'samsung'].includes(browser)
  const mobile = os === 'android' || os === 'ios' || !!input.uaData?.mobile

  // Dentro de un iframe la API existe, pero las llamadas fallan si el padre no da permiso
  const serialAllowedByPolicy = input.serialPolicy ?? true
  const bluetoothAllowedByPolicy = input.bluetoothPolicy ?? true

  const hasSerial = input.hasSerial && os !== 'ios'
  const minBt = os === 'android' ? SERIAL_BT_ANDROID : SERIAL_BT_DESKTOP
  // Firefox (151+) tiene Web Serial pero sin bluetoothServiceClassId
  const hasSerialBluetooth = hasSerial && chromium && (chromiumMajor === null || chromiumMajor >= minBt)

  return {
    os,
    osLabel: OS_LABEL[os],
    browser,
    browserLabel: version ? `${BROWSER_LABEL[browser]} ${version}` : BROWSER_LABEL[browser],
    version,
    chromium,
    chromiumMajor,
    mobile,
    secure: input.secure,
    inIframe: input.inIframe,
    serialAllowedByPolicy,
    bluetoothAllowedByPolicy,
    hasSerial,
    hasSerialBluetooth,
    hasWebBluetooth: input.hasWebBluetooth && os !== 'ios',
    hasBluetoothGetDevices: !!input.hasBluetoothGetDevices,
  }
}

interface PolicyLike {
  allowsFeature(feature: string): boolean
  /** Funciones que el navegador reconoce (Chromium) */
  features?(): string[]
}

interface NavigatorUaData {
  brands?: UaBrand[]
  platform?: string
  mobile?: boolean
}

/** Lee el entorno real del navegador (seguro de llamar en Node: devuelve "other") */
export function readEnvInput(): EnvInput {
  if (typeof navigator === 'undefined' || typeof window === 'undefined') {
    return { userAgent: '', secure: false, inIframe: false, hasSerial: false, hasWebBluetooth: false }
  }
  const nav = navigator as Navigator & { userAgentData?: NavigatorUaData; brave?: unknown }
  let inIframe = false
  try {
    inIframe = window.self !== window.top
  } catch {
    inIframe = true
  }
  const doc = document as Document & { permissionsPolicy?: PolicyLike; featurePolicy?: PolicyLike }
  const policy = doc.permissionsPolicy ?? doc.featurePolicy
  const allows = (feature: string): boolean | undefined => {
    if (!policy || typeof policy.allowsFeature !== 'function') return undefined
    try {
      // Preguntar por una función que el navegador no conoce deja un aviso en la consola
      const known = typeof policy.features === 'function' ? policy.features() : null
      if (known && !known.includes(feature)) return undefined
      return policy.allowsFeature(feature)
    } catch {
      return undefined
    }
  }
  return {
    userAgent: nav.userAgent ?? '',
    uaData: nav.userAgentData ?? null,
    maxTouchPoints: nav.maxTouchPoints ?? 0,
    secure: window.isSecureContext,
    inIframe,
    isBrave: 'brave' in nav && !!nav.brave,
    hasSerial: !!nav.serial,
    hasWebBluetooth: !!nav.bluetooth,
    hasBluetoothGetDevices: typeof nav.bluetooth?.getDevices === 'function',
    serialPolicy: allows('serial'),
    bluetoothPolicy: allows('bluetooth'),
  }
}

export function detectEnv(): Env {
  return parseEnv(readEnvInput())
}

// ------------------------------------------------------------- disponibilidad

export interface Availability {
  ok: boolean
  /** Por qué no se puede, en una frase accionable */
  reason?: string
}

const IOS_REASON = 'En iPhone y iPad ningún navegador puede abrir Bluetooth ni puertos serie. Usa una computadora con Chrome o Edge, o un Android con Chrome.'
const IFRAME_REASON = 'La página está dentro de otra y el navegador bloquea el acceso. Ábrela en su propia pestaña.'
const INSECURE_REASON = 'La página se abrió sin HTTPS. Bluetooth y puertos serie solo funcionan en https:// o en localhost.'

/** ¿Se puede usar este método de conexión aquí? Si no, por qué. */
export function methodAvailability(env: Env, method: ConnectMethod): Availability {
  if (method === 'simulator') return { ok: true }
  if (env.os === 'ios') return { ok: false, reason: IOS_REASON }

  if (method === 'ble') {
    if (env.browser === 'safari' || env.browser === 'firefox') {
      return { ok: false, reason: `${BROWSER_LABEL[env.browser]} no tiene Web Bluetooth. Usa Chrome o Edge.` }
    }
    if (!env.secure) return { ok: false, reason: INSECURE_REASON }
    if (env.inIframe && !env.bluetoothAllowedByPolicy) return { ok: false, reason: IFRAME_REASON }
    if (!env.hasWebBluetooth) {
      if (env.browser === 'brave') {
        return { ok: false, reason: 'Brave trae Web Bluetooth apagado. Actívalo en brave://flags ("Web Bluetooth API") y reinicia Brave, o usa Chrome o Edge.' }
      }
      if (env.os === 'linux') {
        return { ok: false, reason: 'En Linux, Web Bluetooth se activa en chrome://flags/#enable-experimental-web-platform-features.' }
      }
      return { ok: false, reason: 'Este navegador no tiene Web Bluetooth. Usa Chrome o Edge.' }
    }
    return { ok: true }
  }

  // bluetooth (RFCOMM) y serial usan Web Serial
  if (env.browser === 'safari') return { ok: false, reason: 'Safari no tiene Web Serial. Usa Chrome o Edge.' }
  if (env.browser === 'brave' && !env.hasSerial) {
    return { ok: false, reason: 'Brave trae Web Serial apagado. Actívalo en brave://flags ("Web Serial API") y reinicia Brave, o usa Chrome o Edge.' }
  }
  if (!env.secure) return { ok: false, reason: INSECURE_REASON }
  if (env.inIframe && !env.serialAllowedByPolicy) return { ok: false, reason: IFRAME_REASON }
  if (!env.hasSerial) {
    if (env.browser === 'firefox') {
      return { ok: false, reason: 'Esta versión de Firefox no tiene Web Serial (llegó en la 151). Actualízala o usa Chrome o Edge.' }
    }
    if (env.os === 'android') return { ok: false, reason: 'Requiere Chrome 138 o más nuevo en Android.' }
    return { ok: false, reason: 'Este navegador no tiene Web Serial. Usa Chrome o Edge.' }
  }
  if (method === 'bluetooth' && !env.hasSerialBluetooth) {
    if (env.browser === 'firefox') {
      return { ok: false, reason: 'Firefox no abre el módulo Bluetooth directo. Usa "Puerto serie" con el puerto Bluetooth del sistema, o Chrome o Edge.' }
    }
    if (env.os === 'android') return { ok: false, reason: 'Requiere Chrome 138 o más nuevo en Android.' }
    return { ok: false, reason: `Requiere Chrome o Edge ${SERIAL_BT_DESKTOP} o más nuevo. Actualiza el navegador.` }
  }
  return { ok: true }
}

// ------------------------------------------------------------- avisos

export interface EnvIssue {
  level: 'bad' | 'warn' | 'info'
  text: string
  /** Enlace útil (p. ej. abrir la página en su propia pestaña) */
  link?: { href: string; label: string }
}

/** Avisos del entorno, de más grave a menos grave */
export function envIssues(env: Env, selfUrl: string = APP_URL): EnvIssue[] {
  const out: EnvIssue[] = []
  if (env.os === 'ios') {
    out.push({ level: 'bad', text: IOS_REASON })
    return out
  }
  if (env.inIframe && (!env.serialAllowedByPolicy || !env.bluetoothAllowedByPolicy)) {
    out.push({
      level: 'bad',
      text: 'La página está dentro de otra (por ejemplo, una vista previa) y el navegador bloquea Bluetooth y puertos serie ahí. Ábrela directamente.',
      link: { href: selfUrl, label: 'Abrir en una pestaña nueva' },
    })
  } else if (env.inIframe) {
    out.push({
      level: 'warn',
      text: 'La página está dentro de otra. Si el selector no abre, ábrela directamente.',
      link: { href: selfUrl, label: 'Abrir en una pestaña nueva' },
    })
  }
  if (!env.secure) out.push({ level: 'bad', text: INSECURE_REASON })

  switch (env.browser) {
    case 'safari':
      out.push({ level: 'bad', text: 'Safari no es compatible: no tiene Web Serial ni Web Bluetooth. Abre la página en Chrome o Edge.' })
      break
    case 'firefox':
      out.push({
        level: env.hasSerial ? 'warn' : 'bad',
        text: env.hasSerial
          ? 'Firefox solo abre puertos serie (cable USB o el puerto Bluetooth del sistema). Para Bluetooth directo o BLE usa Chrome o Edge.'
          : 'Firefox no es compatible en esta versión. Usa Chrome o Edge.',
      })
      break
    case 'brave':
      out.push({
        level: 'warn',
        text: 'Brave trae Web Serial y Web Bluetooth apagados. Actívalos en brave://flags (busca "Web Serial API" y "Web Bluetooth API") y reinicia Brave, o usa Chrome o Edge.',
      })
      break
    case 'other':
    case 'samsung':
      if (!env.hasSerial && !env.hasWebBluetooth) {
        out.push({ level: 'bad', text: 'Este navegador no tiene Web Serial ni Web Bluetooth. Usa Chrome o Edge.' })
      }
      break
    default:
      if (env.hasSerial && !env.hasSerialBluetooth) {
        out.push({ level: 'warn', text: methodAvailability(env, 'bluetooth').reason ?? '' })
      }
  }

  if (env.os === 'mac' && env.chromium) {
    out.push({
      level: 'info',
      text: 'En Mac, un módulo Bluetooth clásico (HC-05, HC-06) solo aparece si ya está emparejado en Ajustes del Sistema → Bluetooth y si el navegador tiene permiso en Privacidad y seguridad → Bluetooth.',
    })
  } else if (env.os === 'windows' && env.chromium) {
    out.push({
      level: 'info',
      text: 'En Windows, empareja el módulo Bluetooth (HC-05, BT04-A…) primero en Configuración → Bluetooth y dispositivos. En Windows 11 pon la detección de dispositivos en "Avanzado".',
    })
  } else if (env.os === 'linux' && env.chromium) {
    out.push({ level: 'info', text: 'En Linux, para el cable USB tu usuario debe estar en el grupo dialout.' })
  }
  return out
}
