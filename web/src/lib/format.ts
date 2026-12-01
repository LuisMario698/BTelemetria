export function fmtMs(ms: number) {
  const m = Math.floor(ms / 60000)
  const s = Math.floor((ms % 60000) / 1000)
  const c = Math.floor((ms % 1000) / 10)
  return `${m}:${String(s).padStart(2, '0')}.${String(c).padStart(2, '0')}`
}

/** LiPo 2S: 6.6 V (vacía) a 8.4 V (llena). */
export function batteryPercent(mv: number) {
  return Math.max(0, Math.min(100, ((mv - 6600) / (8400 - 6600)) * 100))
}
