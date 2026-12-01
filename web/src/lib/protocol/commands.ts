import { wrapFrame } from './checksum'

/** Comandos que la web envía al carrito. Todos llevan checksum. */
export const cmd = {
  set: (key: string, value: number) => wrapFrame(`SET,${key},${formatNumber(value)}`),
  get: () => wrapFrame('GET'),
  save: () => wrapFrame('SAVE'),
  load: () => wrapFrame('LOAD'),
  /** Regresa a los ajustes de fábrica (v21) sin guardar */
  defaults: () => wrapFrame('DEF'),
  /** Arranca ya, o tras `delayMs` (la espera de la v21 para quitar la mano) */
  start: (delayMs = 0) => wrapFrame(delayMs > 0 ? `START,${Math.round(delayMs)}` : 'START'),
  stop: () => wrapFrame('STOP'),
  rate: (hz: number) => wrapFrame(`RATE,${Math.round(hz)}`),
  ping: (token: number) => wrapFrame(`PING,${token}`),
  motors: (left: number, right: number) => wrapFrame(`MOT,${Math.round(left)},${Math.round(right)}`),
  /** Texto libre escrito en la consola: se le agrega checksum si no lo trae */
  raw: (text: string) => {
    const t = text.trim().replace(/^\$/, '')
    return t.includes('*') ? `$${t}\n` : wrapFrame(t)
  },
}

function formatNumber(v: number): string {
  if (Number.isInteger(v)) return String(v)
  return v.toFixed(5).replace(/0+$/, '').replace(/\.$/, '')
}
