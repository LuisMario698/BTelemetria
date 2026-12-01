/** Registro de la consola serial (fuera de React, leído con rAF). */
export type ConsoleDir = 'in' | 'out' | 'err' | 'info'

export interface ConsoleLine {
  id: number
  time: number
  dir: ConsoleDir
  text: string
  telemetry: boolean
}

const MAX_LINES = 600

class ConsoleLog {
  lines: ConsoleLine[] = []
  version = 0
  private nextId = 1

  add(dir: ConsoleDir, text: string, telemetry = false) {
    this.lines.push({ id: this.nextId++, time: Date.now(), dir, text: text.replace(/\s+$/, ''), telemetry })
    if (this.lines.length > MAX_LINES) this.lines.splice(0, this.lines.length - MAX_LINES)
    this.version++
  }

  clear() {
    this.lines = []
    this.version++
  }
}

export const consoleLog = new ConsoleLog()
