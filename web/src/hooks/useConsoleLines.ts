import { useEffect, useState } from 'react'
import { consoleLog, type ConsoleLine } from '../lib/consoleLog'

/**
 * consoleLog guarda 600 líneas compartidas con las tramas $T: a 8–50 Hz los
 * comandos y respuestas se pierden en menos de un minuto. Aquí se copia aparte
 * todo lo que no es telemetría, desde que carga la página (aunque la Consola
 * no esté abierta).
 */
const MAX_OTHER = 1000
let other: ConsoleLine[] = []
let lastId = 0
let version = 0

function sync() {
  const lines = consoleLog.lines
  let added = false
  // Recorre solo lo nuevo (desde el final hacia atrás hasta lo ya visto)
  let start = lines.length
  while (start > 0 && lines[start - 1].id > lastId) start--
  for (let i = start; i < lines.length; i++) {
    const l = lines[i]
    lastId = l.id
    if (!l.telemetry) {
      other.push(l)
      added = true
    }
  }
  if (added) {
    if (other.length > MAX_OTHER) other = other.slice(-MAX_OTHER)
    version++
  }
}

if (typeof window !== 'undefined') setInterval(sync, 200)

export function clearConsole() {
  consoleLog.clear()
  other = []
  version++
}

/** Líneas de la consola: sin telemetría (búfer propio) o todas (últimas 300). */
export function useConsoleLines(hideTelemetry: boolean, paused: boolean) {
  const [lines, setLines] = useState<ConsoleLine[]>(() => (hideTelemetry ? other.slice() : consoleLog.lines.slice(-300)))
  useEffect(() => {
    if (paused) return
    let seenOther = -1
    let seenLog = -1
    const tick = () => {
      sync()
      if (hideTelemetry) {
        if (version !== seenOther) {
          seenOther = version
          setLines(other.slice())
        }
      } else if (consoleLog.version !== seenLog) {
        seenLog = consoleLog.version
        setLines(consoleLog.lines.slice(-300))
      }
    }
    tick()
    const id = setInterval(tick, 120)
    return () => clearInterval(id)
  }, [hideTelemetry, paused])
  return lines
}
