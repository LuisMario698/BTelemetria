import { wrapFrame } from '../protocol/checksum'
import { CAR_STATES, POS_CENTER, POS_MAX, SENSOR_COUNT, type CarParams, type CarState } from '../protocol/frames'
import type { Transport, TransportEvents } from './Transport'

/**
 * Carrito virtual: física diferencial simple sobre una pista cerrada, con el mismo
 * PID y el mismo protocolo que el firmware. Sirve para probar la página sin el robot.
 */

const DT = 0.002 // 500 Hz, igual que el lazo de control del firmware
const WHEEL_BASE = 0.1 // m
const V_MAX = 1.6 // m/s con PWM 255
const MOTOR_TAU = 0.04 // s
const BAR_AHEAD = 0.11 // m desde el eje de ruedas a la regleta
const SENSOR_SPACING = 0.0095 // m
const LINE_HALF_WIDTH = 0.0095 // m (línea de 19 mm)
const LOST_THRESHOLD = 200
const LOST_STOP_MS = 1500

interface Vec {
  x: number
  y: number
}

function buildTrack(): { pts: Vec[]; cum: number[]; length: number } {
  const pts: Vec[] = []
  const N = 900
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

const TRACK = buildTrack()

export class SimulatorTransport implements Transport {
  readonly kind = 'simulator' as const
  readonly label = 'Simulador'

  private readonly events: TransportEvents
  private timer: ReturnType<typeof setInterval> | null = null
  private lastWall = 0
  private simMs = 0
  private nextTelemetry = 0

  // Estado del carrito
  private x = 0
  private y = 0
  private heading = 0
  private vL = 0
  private vR = 0
  private trackIdx = 0
  private state: CarState = 'IDLE'
  private calibUntil = 0
  private lostSince = 0
  private motorTestUntil = 0
  private motorTest = { l: 0, r: 0 }
  private battery = 8250
  private lapStartMs = 0
  private lastProgress = 0

  // Control
  private params: CarParams = { kp: 0.08, ki: 0, kd: 4, vbase: 140, vmax: 230, rate: 50 }
  private saved: CarParams = { ...this.params }
  private integral = 0
  private lastErr = 0
  private lastPos = POS_CENTER
  private out = { sensors: new Array<number>(SENSOR_COUNT).fill(0), pos: POS_CENTER, err: 0, pid: 0, pwmL: 0, pwmR: 0 }

  constructor(events: TransportEvents) {
    this.events = events
    this.respawn(0)
  }

  async connect(): Promise<void> {
    await new Promise((r) => setTimeout(r, 350)) // simula el emparejamiento
    this.lastWall = performance.now()
    this.timer = setInterval(() => this.tick(), 10)
    this.emit('L,Simulador listo. Usa CALIBRAR y luego START.')
    this.emit(this.paramsBody())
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
    switch (name) {
      case 'SET': {
        const key = args[0] as keyof CarParams
        const value = Number(args[1])
        if (!(key in this.params) || !Number.isFinite(value)) return this.emit(`E,parámetro inválido ${args[0]}`)
        this.params[key] = value
        if (key === 'ki') this.integral = 0
        this.emit(`A,SET,${key}`)
        this.emit(this.paramsBody())
        return
      }
      case 'GET':
        return this.emit(this.paramsBody())
      case 'SAVE':
        this.saved = { ...this.params }
        return this.emit('A,SAVE')
      case 'LOAD':
        this.params = { ...this.saved }
        this.emit('A,LOAD')
        return this.emit(this.paramsBody())
      case 'RATE':
        this.params.rate = clamp(Number(args[0]) || 50, 5, 100)
        this.emit('A,RATE')
        return this.emit(this.paramsBody())
      case 'CAL':
        this.state = 'CALIB'
        this.calibUntil = this.simMs + 2000
        return this.emit('A,CAL')
      case 'GETCAL':
        return this.emit(this.calibBody())
      case 'START':
        if (this.state === 'CALIB') return this.emit('E,espera a que termine la calibración')
        if (this.out.sensors.every((v) => v < LOST_THRESHOLD)) this.respawnNearest()
        this.state = 'RUN'
        this.integral = 0
        this.lapStartMs = this.simMs
        this.lastProgress = this.progress()
        return this.emit('A,START')
      case 'STOP':
        this.state = 'READY'
        return this.emit('A,STOP')
      case 'MOT':
        if (this.state === 'RUN') return this.emit('E,detén el carrito antes de probar motores')
        this.motorTest = { l: clamp(Number(args[0]) || 0, -255, 255), r: clamp(Number(args[1]) || 0, -255, 255) }
        this.motorTestUntil = this.simMs + 1000
        return this.emit('A,MOT')
      case 'PING':
        return this.emit(`O,${args[0] ?? 0}`)
      default:
        return this.emit(`E,comando desconocido ${name}`)
    }
  }

  // ---------------------------------------------------------------- simulación
  private tick() {
    const now = performance.now()
    let steps = Math.min(100, Math.round((now - this.lastWall) / (DT * 1000)))
    this.lastWall += steps * DT * 1000
    while (steps-- > 0) {
      this.step()
      this.simMs += DT * 1000
      if (this.simMs >= this.nextTelemetry) {
        this.nextTelemetry = this.simMs + 1000 / this.params.rate
        this.emit(this.telemetryBody())
      }
    }
  }

  private step() {
    this.readSensors()

    if (this.state === 'CALIB') {
      // durante la calibración gira un poco a cada lado
      const s = Math.sin((this.calibUntil - this.simMs) / 160)
      this.drive(s * 90, -s * 90)
      if (this.simMs >= this.calibUntil) {
        this.state = 'READY'
        this.respawnNearest()
        this.emit('L,Calibración terminada')
        this.emit(this.calibBody())
      }
      return
    }

    if (this.state === 'RUN' || this.state === 'LOST') {
      const lost = this.out.sensors.every((v) => v < LOST_THRESHOLD)
      if (lost) {
        if (this.state !== 'LOST') this.lostSince = this.simMs
        this.state = 'LOST'
        if (this.simMs - this.lostSince > LOST_STOP_MS) {
          this.state = 'READY'
          this.emit('L,Línea perdida demasiado tiempo: motores detenidos')
          this.drive(0, 0)
          return
        }
      } else {
        this.state = 'RUN'
      }
      const { kp, ki, kd, vbase, vmax } = this.params
      const err = this.out.err
      this.integral = clamp(this.integral + err, -50000, 50000)
      const pid = kp * err + ki * this.integral + kd * (err - this.lastErr)
      this.lastErr = err
      const l = clamp(vbase + pid, -vmax, vmax)
      const r = clamp(vbase - pid, -vmax, vmax)
      this.out.pid = pid
      this.drive(l, r)
      this.checkLap()
      return
    }

    if (this.simMs < this.motorTestUntil) this.drive(this.motorTest.l, this.motorTest.r)
    else this.drive(0, 0)
    this.out.pid = 0
  }

  private drive(pwmL: number, pwmR: number) {
    this.out.pwmL = Math.round(pwmL)
    this.out.pwmR = Math.round(pwmR)
    const k = DT / MOTOR_TAU
    // la batería afecta la velocidad
    const vScale = (V_MAX * this.battery) / 8000
    this.vL += ((pwmL / 255) * vScale - this.vL) * k
    this.vR += ((pwmR / 255) * vScale - this.vR) * k
    const v = (this.vL + this.vR) / 2
    const w = (this.vR - this.vL) / WHEEL_BASE
    this.heading += w * DT
    this.x += Math.cos(this.heading) * v * DT
    this.y += Math.sin(this.heading) * v * DT
    this.battery = Math.max(6800, this.battery - (Math.abs(pwmL) + Math.abs(pwmR)) * 1.2e-6)
  }

  private readSensors() {
    const cos = Math.cos(this.heading)
    const sin = Math.sin(this.heading)
    const bx = this.x + cos * BAR_AHEAD
    const by = this.y + sin * BAR_AHEAD
    this.trackIdx = nearestIndex({ x: bx, y: by }, this.trackIdx, 40)
    let sum = 0
    let weighted = 0
    for (let i = 0; i < SENSOR_COUNT; i++) {
      const lateral = (3.5 - i) * SENSOR_SPACING // izquierda positiva
      const p = { x: bx - sin * lateral, y: by + cos * lateral }
      const d = distanceToTrack(p, this.trackIdx)
      const raw = 1000 / (1 + Math.exp((d - LINE_HALF_WIDTH) / 0.0016))
      const v = clamp(Math.round(raw + (Math.random() - 0.5) * 30), 0, 1000)
      this.out.sensors[i] = v
      if (v > 50) {
        sum += v
        weighted += v * i * 1000
      }
    }
    if (sum < LOST_THRESHOLD) {
      this.out.pos = this.lastPos > POS_CENTER ? POS_MAX : 0
    } else {
      this.out.pos = Math.round(weighted / sum)
      this.lastPos = this.out.pos
    }
    this.out.err = this.out.pos - POS_CENTER
  }

  private progress(): number {
    return TRACK.cum[this.trackIdx] / TRACK.length
  }

  private checkLap() {
    const p = this.progress()
    if (this.lastProgress > 0.9 && p < 0.1 && this.simMs - this.lapStartMs > 1500) {
      this.emit(`L,LAP,${Math.round(this.simMs - this.lapStartMs)}`)
      this.lapStartMs = this.simMs
    }
    this.lastProgress = p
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
    this.lastErr = 0
  }

  private respawnNearest() {
    const bx = this.x + Math.cos(this.heading) * BAR_AHEAD
    const by = this.y + Math.sin(this.heading) * BAR_AHEAD
    this.respawn(nearestIndex({ x: bx, y: by }, 0, TRACK.pts.length))
  }

  // ---------------------------------------------------------------- tramas
  private telemetryBody() {
    const o = this.out
    return [
      'T',
      Math.round(this.simMs),
      ...o.sensors,
      o.pos,
      o.err,
      Math.round(o.pid),
      o.pwmL,
      o.pwmR,
      Math.round(this.battery),
      CAR_STATES.indexOf(this.state),
    ].join(',')
  }

  private paramsBody() {
    const p = this.params
    return `P,${p.kp.toFixed(4)},${p.ki.toFixed(5)},${p.kd.toFixed(4)},${p.vbase},${p.vmax},${p.rate}`
  }

  private calibBody() {
    const min = Array.from({ length: SENSOR_COUNT }, (_, i) => 60 + ((i * 13) % 25))
    const max = Array.from({ length: SENSOR_COUNT }, (_, i) => 880 + ((i * 29) % 90))
    return ['C', ...min, ...max].join(',')
  }

  private emit(body: string) {
    // Trocea la trama como lo haría un enlace Bluetooth real
    const frame = wrapFrame(body)
    const cut = Math.floor(Math.random() * frame.length)
    this.events.onData(frame.slice(0, cut))
    this.events.onData(frame.slice(cut))
  }
}

function clamp(v: number, lo: number, hi: number) {
  return Math.max(lo, Math.min(hi, v))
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

function distanceToTrack(p: Vec, idx: number): number {
  const n = TRACK.pts.length
  let best = Infinity
  for (let k = -6; k <= 5; k++) {
    const a = TRACK.pts[(((idx + k) % n) + n) % n]
    const b = TRACK.pts[(((idx + k + 1) % n) + n) % n]
    best = Math.min(best, segmentDistance(p, a, b))
  }
  return best
}

function segmentDistance(p: Vec, a: Vec, b: Vec): number {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const len2 = dx * dx + dy * dy || 1e-12
  const t = clamp(((p.x - a.x) * dx + (p.y - a.y) * dy) / len2, 0, 1)
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy))
}
