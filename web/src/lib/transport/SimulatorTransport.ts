import { wrapFrame } from '../protocol/checksum'
import { SENSOR_COUNT } from '../protocol/frames'
import { V21Controller, V21_DEFAULTS, V21_LIMITS, type V21Settings } from '../sim/v21'
import { wait } from './retry'
import type { Transport, TransportEvents } from './Transport'

/**
 * Carrito virtual: física diferencial simple sobre una pista con meta, sombras y
 * arrugas, controlado por la MISMA lógica v21 del firmware y con el mismo protocolo.
 * Sirve para probar la página y entender los ajustes sin el robot.
 */

const DT = 0.002 // el loop() de la v21 tarda ~2 ms (16 analogRead)
const WHEEL_BASE = 0.1 // m
const V_MAX = 2.2 // m/s con PWM 255 (N20 3000 RPM, LiPo 2S)
const MOTOR_TAU = 0.035 // s
const BAR_AHEAD = 0.13 // m del eje de ruedas a la regleta
const SENSOR_SPACING = 0.012 // m
const LINE_HALF_WIDTH = 0.0095 // m (línea de 19 mm)
const WHITE = 110 // lectura típica del blanco (de la ficha)
const BLACK = 880 // lectura típica del negro
const FINISH_HALF = 0.012 // m: la meta es una franja de 2.4 cm
const FINISH_REACH = 0.12 // m a cada lado de la línea
const LAP_MIN_MS = 1500
const RATE_MAX = 50
/** LiPo 2S: arranca casi llena, baja poco a poco y cae un poco con carga (mV) */
const VBAT_START = 7950
const VBAT_MIN = 6900
const VBAT_IDLE_DRAIN = 0.4 // mV/s en reposo (Nano + sensores)
const VBAT_RUN_DRAIN = 4 // mV/s extra con los motores a tope
const VBAT_SAG = 260 // mV de caída con los dos motores a 255

interface Vec {
  x: number
  y: number
}

function buildTrack(): { pts: Vec[]; cum: number[]; length: number } {
  const pts: Vec[] = []
  const N = 1200
  for (let i = 0; i < N; i++) {
    const t = (i / N) * Math.PI * 2
    const r = 1 + 0.22 * Math.sin(2 * t) + 0.12 * Math.sin(3 * t + 0.6)
    pts.push({ x: 1.6 * r * Math.cos(t), y: 0.95 * r * Math.sin(t) })
  }
  const cum = [0]
  for (let i = 1; i <= N; i++) {
    const a = pts[i - 1]
    const b = pts[i % N]
    cum.push(cum[i - 1] + Math.hypot(b.x - a.x, b.y - a.y))
  }
  return { pts, cum, length: cum[N] }
}

/** Aviso de la interfaz (insignia y barra superior): que no se confunda con el carrito real */
export const SIMULATOR_TIP = 'Carrito virtual: los datos no vienen del carrito real.'

const TRACK = buildTrack()
/** Tramos de la pista (fracción de vuelta) con sombra de una persona */
const SHADOWS: [number, number][] = [
  [0.3, 0.34],
  [0.71, 0.73],
]
/** Arrugas de la lona: manchas grises cortas junto a la línea */
const WRINKLES = [0.18, 0.47, 0.62, 0.88]

export class SimulatorTransport implements Transport {
  readonly kind = 'simulator' as const
  readonly label = 'Simulador v21'

  private readonly events: TransportEvents
  /** Cerrar el diálogo durante la espera inicial cancela el arranque */
  private readonly signal?: AbortSignal
  private readonly ctl = new V21Controller()
  private saved: V21Settings | null = null
  private timer: ReturnType<typeof setInterval> | null = null
  private lastWall = 0
  private now = 0
  private nextTelemetry = 0

  // Física
  private x = 0
  private y = 0
  private heading = 0
  private vL = 0
  private vR = 0
  private trackIdx = 0
  private readonly raw = new Array<number>(SENSOR_COUNT).fill(WHITE)

  // Estados extra del firmware
  private waitUntil = 0
  private motorTestUntil = 0
  private motorTest = { l: 0, r: 0 }
  private lastMark = 0
  private prevMark = false
  /** Voltaje en reposo de la LiPo (mV) y lectura filtrada como la del firmware */
  private vRest = VBAT_START
  private vbat = VBAT_START

  constructor(events: TransportEvents, options: { signal?: AbortSignal } = {}) {
    this.events = events
    this.signal = options.signal
    this.ctl.aj = { ...V21_DEFAULTS, rate: 20 }
    this.respawn(0)
  }

  async connect(): Promise<void> {
    await wait(350, this.signal) // simula el emparejamiento
    this.lastWall = performance.now()
    this.timer = setInterval(() => this.tick(), 10)
    this.emit('L,Simulador v21 listo. Pulsa Start (está sobre la meta).')
    this.sendParams()
  }

  async disconnect(): Promise<void> {
    if (this.timer) clearInterval(this.timer)
    this.timer = null
    this.events.onClose()
  }

  async write(text: string): Promise<void> {
    for (const line of text.split('\n')) {
      const t = line.trim()
      if (t) setTimeout(() => this.handleCommand(t), 8 + Math.random() * 12) // latencia BT
    }
  }

  // ---------------------------------------------------------------- comandos
  private handleCommand(line: string) {
    const body = line.replace(/^\$/, '').split('*')[0]
    const [rawName, ...args] = body.split(',')
    const name = rawName.toUpperCase()
    const ctl = this.ctl
    switch (name) {
      case 'SET': {
        const key = (args[0] ?? '').toLowerCase() as keyof V21Settings
        const lim = V21_LIMITS[key]
        if (!lim) return this.emit('E,clave desconocida')
        let v = Math.max(lim[0], Math.min(lim[1], Number(args[1]) || 0))
        if (key === 'rate') v = Math.min(v, RATE_MAX)
        ctl.aj[key] = lim[2] === 'i' ? Math.round(v) : v
        this.emit(`A,SET,${key}`)
        return this.sendParams(key)
      }
      case 'GET':
        return this.sendParams()
      case 'SAVE':
        this.saved = { ...ctl.aj }
        return this.emit('A,SAVE')
      case 'LOAD':
        if (this.saved) {
          ctl.aj = { ...this.saved }
          this.emit('A,LOAD')
        } else this.emit('E,no hay ajustes guardados')
        return this.sendParams()
      case 'DEF':
        ctl.aj = { ...V21_DEFAULTS, rate: ctl.aj.rate }
        this.emit('A,DEF')
        return this.sendParams()
      case 'START': {
        if (ctl.contrasteActual <= ctl.aj.contraste && !ctl.enMarca) this.respawnNearest()
        const wait = Number(args[0]) || 0
        if (wait > 0) {
          ctl.detener()
          ctl.estado = 'WAIT'
          this.waitUntil = this.now + Math.min(wait, 3000)
        } else this.startRun()
        return this.emit('A,START')
      }
      case 'STOP':
        ctl.detener()
        this.motorTestUntil = 0
        return this.emit('A,STOP')
      case 'RATE':
        ctl.aj.rate = Math.max(1, Math.min(RATE_MAX, Math.round(Number(args[0]) || 20)))
        this.emit('A,RATE')
        return this.sendParams('rate')
      case 'MOT':
        if (ctl.corriendo) return this.emit('E,deten el carrito antes de probar motores')
        this.motorTest = { l: Number(args[0]) || 0, r: Number(args[1] ?? args[0]) || 0 }
        this.motorTestUntil = this.now + 1000
        return this.emit('A,MOT')
      case 'PING':
        return this.emit(`O,${args[0] ?? 0}`)
      default:
        return this.emit('E,comando desconocido')
    }
  }

  private startRun() {
    this.ctl.iniciarCarrera(this.now)
    this.lastMark = 0
    this.motorTestUntil = 0
  }

  // ---------------------------------------------------------------- simulación
  private tick() {
    const wall = performance.now()
    let steps = Math.min(150, Math.round((wall - this.lastWall) / (DT * 1000)))
    this.lastWall += steps * DT * 1000
    while (steps-- > 0) {
      this.step()
      this.now += DT * 1000
      if (this.now >= this.nextTelemetry) {
        this.nextTelemetry = this.now + 1000 / this.ctl.aj.rate
        this.emit(this.telemetryBody())
      }
    }
  }

  /** Avanza la simulación `ms` de forma síncrona (para pruebas). */
  advance(ms: number) {
    for (let t = 0; t < ms; t += DT * 1000) {
      this.step()
      this.now += DT * 1000
      if (this.now >= this.nextTelemetry) {
        this.nextTelemetry = this.now + 1000 / this.ctl.aj.rate
        this.emit(this.telemetryBody())
      }
    }
  }

  /** Procesa un comando de inmediato (para pruebas). */
  command(line: string) {
    this.handleCommand(line)
  }

  private step() {
    const ctl = this.ctl
    this.readSensors()
    ctl.leerLinea(this.raw, this.now)

    // vueltas: cada vez que entra a la meta (igual que el firmware)
    if (ctl.corriendo && ctl.enMarca && !this.prevMark) {
      if (this.lastMark && this.now - this.lastMark > LAP_MIN_MS) this.emit(`L,LAP,${Math.round(this.now - this.lastMark)}`)
      if (!this.lastMark || this.now - this.lastMark > LAP_MIN_MS) this.lastMark = this.now
    }
    this.prevMark = ctl.enMarca

    if (!ctl.corriendo) {
      if (ctl.estado === 'WAIT' && this.now >= this.waitUntil) this.startRun()
      else if (this.now < this.motorTestUntil) {
        ctl.pwmIzq = Math.max(-255, Math.min(255, this.motorTest.l))
        ctl.pwmDer = Math.max(-255, Math.min(255, this.motorTest.r))
      } else {
        ctl.pwmIzq = ctl.pwmDer = 0
      }
    } else {
      ctl.control(this.now)
    }
    this.drive(ctl.pwmIzq, ctl.pwmDer)
    this.drainBattery(ctl.pwmIzq, ctl.pwmDer)
  }

  /** Descarga lenta y caída de voltaje con carga; el firmware promedia (7/8) igual */
  private drainBattery(pwmL: number, pwmR: number) {
    const load = (Math.abs(pwmL) + Math.abs(pwmR)) / 510
    this.vRest = Math.max(VBAT_MIN, this.vRest - (VBAT_IDLE_DRAIN + VBAT_RUN_DRAIN * load) * DT)
    const measured = this.vRest - VBAT_SAG * load
    this.vbat += (measured - this.vbat) * Math.min(1, DT / 0.25)
  }

  private drive(pwmL: number, pwmR: number) {
    const k = DT / MOTOR_TAU
    this.vL += ((pwmL / 255) * V_MAX - this.vL) * k
    this.vR += ((pwmR / 255) * V_MAX - this.vR) * k
    const v = (this.vL + this.vR) / 2
    const w = (this.vR - this.vL) / WHEEL_BASE
    this.heading += w * DT
    this.x += Math.cos(this.heading) * v * DT
    this.y += Math.sin(this.heading) * v * DT
  }

  private readSensors() {
    const cos = Math.cos(this.heading)
    const sin = Math.sin(this.heading)
    const bx = this.x + cos * BAR_AHEAD
    const by = this.y + sin * BAR_AHEAD
    this.trackIdx = nearestIndex({ x: bx, y: by }, this.trackIdx, 60)
    const s = TRACK.cum[this.trackIdx] / TRACK.length
    // la lona sube y baja: todos los sensores cambian juntos
    const lona = Math.sin(this.now / 700) * 25 + Math.sin(this.now / 173) * 10
    const shadow = SHADOWS.some(([a, b]) => s > a && s < b)
    const wrinkle = WRINKLES.find((w) => Math.abs(s - w) < 0.004)
    for (let i = 0; i < SENSOR_COUNT; i++) {
      const lateral = (3.5 - i) * SENSOR_SPACING // izquierda positiva; índice 0 = D8 (izquierda)
      const p = { x: bx - sin * lateral, y: by + cos * lateral }
      const { d, idx } = distanceToTrack(p, this.trackIdx)
      let cover = 1 / (1 + Math.exp((d - LINE_HALF_WIDTH) / 0.0018))
      // meta: franja negra que cruza la línea
      const ds = Math.abs(TRACK.cum[idx] - TRACK.cum[0])
      const dsWrap = Math.min(ds, TRACK.length - ds)
      if (dsWrap < FINISH_HALF && d < FINISH_REACH) cover = 1
      let v = WHITE + (BLACK - WHITE) * cover + lona
      if (shadow) v += [260, 200, 120, 40, 0, 0, 0, 0][i] // sombra que entra por la izquierda
      if (wrinkle !== undefined && i === (Math.round(wrinkle * 100) % 2 ? 1 : 6) && cover < 0.1) v += 330
      this.raw[i] = Math.max(0, Math.min(1023, Math.round(v + (Math.random() - 0.5) * 16)))
    }
  }

  private respawn(idx: number) {
    const n = TRACK.pts.length
    const a = TRACK.pts[idx % n]
    const b = TRACK.pts[(idx + 3) % n]
    this.heading = Math.atan2(b.y - a.y, b.x - a.x)
    this.x = a.x - Math.cos(this.heading) * BAR_AHEAD
    this.y = a.y - Math.sin(this.heading) * BAR_AHEAD
    this.trackIdx = idx
    this.vL = this.vR = 0
  }

  private respawnNearest() {
    const bx = this.x + Math.cos(this.heading) * BAR_AHEAD
    const by = this.y + Math.sin(this.heading) * BAR_AHEAD
    this.respawn(nearestIndex({ x: bx, y: by }, 0, TRACK.pts.length))
  }

  // ---------------------------------------------------------------- tramas
  private telemetryBody() {
    const c = this.ctl
    const pos = Math.trunc(c.posFiltrada)
    return [
      'T',
      Math.round(this.now),
      ...c.lect,
      pos,
      pos - 3500,
      c.correccion,
      c.pwmIzq,
      c.pwmDer,
      Math.trunc(c.velActual),
      c.contrasteActual,
      Math.round(this.vbat + (Math.random() - 0.5) * 6),
      c.stateIndex(),
    ].join(',')
  }

  private sendParams(only?: keyof V21Settings) {
    const entries = (Object.keys(V21_LIMITS) as (keyof V21Settings)[])
      .filter((k) => !only || k === only)
      .map((k) => `${k}=${fmt(this.ctl.aj[k])}`)
    // en tramas cortas, como el firmware
    for (let i = 0; i < entries.length; i += 5) this.emit(['P', ...entries.slice(i, i + 5)].join(','))
    if (!only) this.emit(`P,rmax=${RATE_MAX}`)
  }

  private emit(body: string) {
    // Trocea la trama como lo haría un enlace Bluetooth real
    const frame = wrapFrame(body)
    const cut = Math.floor(Math.random() * frame.length)
    this.events.onData(frame.slice(0, cut))
    this.events.onData(frame.slice(cut))
  }
}

function fmt(v: number) {
  return Number.isInteger(v) ? String(v) : v.toFixed(4).replace(/0+$/, '').replace(/\.$/, '')
}

function nearestIndex(p: Vec, around: number, window: number): number {
  const n = TRACK.pts.length
  let best = around
  let bestD = Infinity
  const half = Math.floor(window / 2)
  for (let k = -half; k <= half; k++) {
    const i = (((around + k) % n) + n) % n
    const q = TRACK.pts[i]
    const d = (q.x - p.x) ** 2 + (q.y - p.y) ** 2
    if (d < bestD) {
      bestD = d
      best = i
    }
  }
  return best
}

function distanceToTrack(p: Vec, idx: number): { d: number; idx: number } {
  const n = TRACK.pts.length
  let best = Infinity
  let bestIdx = idx
  for (let k = -10; k <= 9; k++) {
    const i = (((idx + k) % n) + n) % n
    const a = TRACK.pts[i]
    const b = TRACK.pts[(i + 1) % n]
    const d = segmentDistance(p, a, b)
    if (d < best) {
      best = d
      bestIdx = i
    }
  }
  return { d: best, idx: bestIdx }
}

function segmentDistance(p: Vec, a: Vec, b: Vec): number {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const len2 = dx * dx + dy * dy || 1e-12
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2))
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy))
}
