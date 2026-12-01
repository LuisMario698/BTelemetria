import { wrapFrame } from './checksum'
import type { ParamKey } from './frames'

/** Comandos que la web envía al carrito. Todos llevan checksum. */
export const cmd = {
  set: (key: ParamKey, value: number) => wrapFrame(`SET,${key},${formatNumber(value)}`),
  get: () => wrapFrame('GET'),
  save: () => wrapFrame('SAVE'),
  load: () => wrapFrame('LOAD'),
  calibrate: () => wrapFrame('CAL'),
  getCalibration: () => wrapFrame('GETCAL'),
  start: () => wrapFrame('START'),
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
  // Hasta 5 decimales sin ceros sobrantes
  return v.toFixed(5).replace(/0+$/, '').replace(/\.$/, '')
}
