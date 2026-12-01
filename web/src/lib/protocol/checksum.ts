/** XOR de todos los caracteres entre '$' y '*' (estilo NMEA). */
export function xorChecksum(body: string): number {
  let cs = 0
  for (let i = 0; i < body.length; i++) cs ^= body.charCodeAt(i) & 0xff
  return cs
}

export function checksumHex(body: string): string {
  return xorChecksum(body).toString(16).toUpperCase().padStart(2, '0')
}

/** Envuelve un cuerpo ("T,1,2,3") como trama completa "$T,1,2,3*XX\n". */
export function wrapFrame(body: string): string {
  return `$${body}*${checksumHex(body)}\n`
}
