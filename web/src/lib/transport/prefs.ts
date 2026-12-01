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
