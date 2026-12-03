import { BAUD_OPTIONS, DEFAULT_BAUD } from './WebSerialTransport'

/** Preferencias de conexión del navegador (puede no haber localStorage: modo privado, iframe) */

const BAUD_KEY = 'btelemetria.baud'

export function loadBaud(): number {
  try {
    const n = Number(localStorage.getItem(BAUD_KEY))
    return (BAUD_OPTIONS as readonly number[]).includes(n) ? n : DEFAULT_BAUD
  } catch {
    return DEFAULT_BAUD
  }
}

export function saveBaud(baud: number) {
  try {
    localStorage.setItem(BAUD_KEY, String(baud))
  } catch {
    /* sin almacenamiento: se queda en memoria */
  }
}

// ------------------------------------------------- último método que conectó
const LAST_LINK_KEY = 'btelemetria.lastLink'

/**
 * El último método de hardware con el que sí se conectó. Sirve para que el
 * diálogo ofrezca primero lo que funcionó (p. ej. Bluetooth LE con un BT04-A en
 * Mac) y no un puerto autorizado que nunca abrió.
 */
export interface LastLink {
  kind: 'bluetooth' | 'ble' | 'serial'
  /** Nombre del módulo (solo BLE: Web Serial no da el nombre) */
  name?: string
  /** Id del dispositivo BLE que da el navegador */
  id?: string
}

export function loadLastLink(): LastLink | null {
  try {
    const v = JSON.parse(localStorage.getItem(LAST_LINK_KEY) ?? 'null') as Partial<LastLink> | null
    if (!v || (v.kind !== 'bluetooth' && v.kind !== 'ble' && v.kind !== 'serial')) return null
    return {
      kind: v.kind,
      ...(typeof v.name === 'string' && v.name ? { name: v.name.slice(0, 40) } : {}),
      ...(typeof v.id === 'string' && v.id ? { id: v.id } : {}),
    }
  } catch {
    return null
  }
}

export function saveLastLink(link: LastLink) {
  try {
    localStorage.setItem(LAST_LINK_KEY, JSON.stringify(link))
  } catch {
    /* sin almacenamiento: no pasa nada */
  }
}
