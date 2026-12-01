import { CAR_STATES, type CarState } from '../protocol/frames'

/**
 * Port 1:1 de la lógica del firmware "Seguidor v21" (firmware/BTelemetria/BTelemetria.ino)
 * para el simulador. Los nombres siguen al código del carrito. Donde C convierte a int
 * se usa Math.trunc para que los números salgan iguales.
 */

export interface V21Settings {
  kp: number
  kd: number
  maxder: number
  vrecta: number
  vcurva: number
  vmax: number
  vrev: number
  vgiro: number
  subir: number
  bajar: number
  frena: number
  contraste: number
  fuerza: number
  ventana: number
  confirma: number
  suavizado: number
  rate: number
}

export const V21_DEFAULTS: V21Settings = {
  kp: 0.08,
  kd: 3.8,
  maxder: 120,
  vrecta: 114,
  vcurva: 58,
  vmax: 178,
  vrev: 115,
  vgiro: 50,
  subir: 0.25,
  bajar: 16,
  frena: 1150,
  contraste: 150,
  fuerza: 0.55,
  ventana: 2,
  confirma: 6,
  suavizado: 0.5,
  rate: 50,
}

/** Mismos límites que la tabla CLAVES del firmware */
export const V21_LIMITS: Record<keyof V21Settings, [number, number, 'f' | 'i']> = {
  kp: [0, 2, 'f'],
  kd: [0, 50, 'f'],
  maxder: [0, 255, 'i'],
  vrecta: [0, 255, 'i'],
  vcurva: [0, 255, 'i'],
  vmax: [0, 255, 'i'],
  vrev: [0, 255, 'i'],
  vgiro: [0, 255, 'i'],
  subir: [0, 50, 'f'],
  bajar: [0, 255, 'f'],
  frena: [100, 3500, 'i'],
  contraste: [10, 1000, 'i'],
  fuerza: [0, 1, 'f'],
  ventana: [0.5, 8, 'f'],
  confirma: [1, 50, 'i'],
  suavizado: [0.05, 1, 'f'],
  rate: [1, 50, 'i'],
}

const ESPERA_PERDIDA = 40
const RECTA_MIN = 150
const MAX_MARCA = 400
const SALIDA = 500
const POST_MARCA = 200
const TIEMPO_PERDIDA = 4000
const trunc = Math.trunc
const constrain = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v))

export class V21Controller {
  aj: V21Settings = { ...V21_DEFAULTS }

  // Variables de la v21
  posFiltrada = 3500
  fondo = -1
  contrasteTipico = 300
  enMarca = false
  inicioMarca = 0
  ultimaCurva = 0
  finMarca = 0
  arranque = 0
  saltos = 0
  confirmadas = 0
  errorPrevio = 0
  veLinea = false
  ultimaVezLinea = 0
  velActual = 0
  ladoCurva = 1
  buscando = false

  // Telemetría
  lect: number[] = new Array(8).fill(0)
  contrasteActual = 0
  correccion = 0
  pwmIzq = 0
  pwmDer = 0
  corriendo = false
  estado: CarState = 'STOP'

  private motores(izq: number, der: number) {
    this.pwmIzq = constrain(trunc(izq), -this.aj.vrev, this.aj.vmax)
    this.pwmDer = constrain(trunc(der), -this.aj.vrev, this.aj.vmax)
  }

  leerLinea(v: number[], now: number) {
    const aj = this.aj
    let menor = 1023
    let mayor = 0
    let promedio = 0
    for (let i = 0; i < 8; i++) {
      this.lect[i] = v[i]
      if (v[i] < menor) menor = v[i]
      if (v[i] > mayor) mayor = v[i]
      promedio += v[i]
    }
    promedio = trunc(promedio / 8)
    const contraste = mayor - menor
    this.contrasteActual = contraste
    this.enMarca = false

    if (Math.abs(trunc(this.posFiltrada) - 3500) > 1000 || this.buscando) this.ultimaCurva = now
    const enRecta = now - this.ultimaCurva > RECTA_MIN

    if (contraste <= aj.contraste) {
      this.veLinea = false
      const todoNegro = this.fondo < 0 ? promedio > 500 : promedio > this.fondo + this.contrasteTipico / 2
      if (enRecta && todoNegro) this.enMarca = true
      return
    }

    const mitad = menor + trunc(contraste / 2)
    const p = this.posFiltrada / 1000
    let primero = -1
    let ultimo = -1
    let cuantos = 0
    for (let i = 0; i < 8; i++) {
      if (v[i] > mitad) {
        if (primero < 0) primero = i
        ultimo = i
        cuantos++
      }
    }
    const seguida = cuantos >= ultimo - primero + 1 - 1
    if (primero >= 0 && primero < p - 1.5 && ultimo > p + 1.5 && seguida && enRecta) {
      this.enMarca = true
      this.veLinea = false
      return
    }

    const fuerzaMin = Math.max(aj.contraste, trunc(aj.fuerza * this.contrasteTipico))
    if (contraste < fuerzaMin) {
      this.veLinea = false
      this.confirmadas = 0
      return
    }

    const cuidado = now - this.arranque < SALIDA || now - this.finMarca < POST_MARCA
    const siguiendo = !this.buscando && now - this.ultimaVezLinea < 200
    const ventana = cuidado ? 1.5 : aj.ventana

    const umbral = trunc(contraste / 3)
    let suma = 0
    let total = 0
    let sumaTodo = 0
    let totalTodo = 0
    for (let i = 0; i < 8; i++) {
      const c = v[i] - menor - umbral
      if (c <= 0) continue
      sumaTodo += c * i * 1000
      totalTodo += c
      if (i >= p - ventana && i <= p + ventana) {
        suma += c * i * 1000
        total += c
      }
    }

    if (siguiendo || cuidado) {
      if (total === 0) {
        if (cuidado) {
          this.veLinea = false
          this.enMarca = true
          return
        }
        this.saltos++
        if (this.saltos < aj.confirma || totalTodo === 0) {
          this.veLinea = false
          return
        }
        suma = sumaTodo
        total = totalTodo
      }
      this.saltos = 0
    } else {
      if (totalTodo === 0) {
        this.veLinea = false
        this.confirmadas = 0
        return
      }
      this.confirmadas++
      if (this.confirmadas < aj.confirma) {
        this.veLinea = false
        return
      }
      suma = sumaTodo
      total = totalTodo
    }

    this.veLinea = true
    const pos = trunc(suma / total)
    this.posFiltrada = this.posFiltrada + aj.suavizado * (pos - this.posFiltrada)
    this.ultimaVezLinea = now

    if (this.fondo < 0) this.fondo = menor
    this.fondo = this.fondo + 0.02 * (menor - this.fondo)
    this.contrasteTipico = this.contrasteTipico + 0.02 * (contraste - this.contrasteTipico)
  }

  iniciarCarrera(now: number) {
    this.ultimaVezLinea = now
    this.arranque = now
    this.finMarca = 0
    this.inicioMarca = 0
    this.velActual = this.aj.vcurva
    this.errorPrevio = 0
    this.saltos = 0
    this.confirmadas = 0
    this.buscando = false
    this.corriendo = true
    this.estado = 'RUN'
  }

  detener() {
    this.corriendo = false
    this.estado = 'STOP'
    this.correccion = 0
    this.pwmIzq = this.pwmDer = 0
  }

  /** Una vuelta de loop() mientras corre. Devuelve los PWM de cada rueda. */
  control(now: number) {
    const aj = this.aj
    if (this.enMarca) {
      this.finMarca = now
      if (this.inicioMarca === 0) this.inicioMarca = now
      if (now - this.inicioMarca < MAX_MARCA) {
        this.ultimaVezLinea = now
        this.estado = 'MARK'
        this.motores(this.velActual, this.velActual)
        return
      }
    } else {
      this.inicioMarca = 0
    }

    const sinLinea = now - this.ultimaVezLinea
    if (!this.veLinea && sinLinea > ESPERA_PERDIDA) {
      if (sinLinea > TIEMPO_PERDIDA) {
        this.estado = 'HALT'
        this.motores(0, 0)
      } else if (this.ladoCurva < 0) {
        this.estado = 'LOST'
        this.motores(-aj.vgiro, aj.vgiro)
      } else {
        this.estado = 'LOST'
        this.motores(aj.vgiro, -aj.vgiro)
      }
      this.buscando = true
      this.velActual = aj.vcurva
      return
    }
    this.estado = this.veLinea ? 'RUN' : 'IGNORE'

    const error = trunc(this.posFiltrada) - 3500
    if (error > 1200) this.ladoCurva = 1
    if (error < -1200) this.ladoCurva = -1
    if (this.buscando) {
      this.errorPrevio = error
      this.buscando = false
    }

    const cuanto = Math.min(1, Math.abs(error) / aj.frena)
    const objetivo = aj.vrecta - (aj.vrecta - aj.vcurva) * cuanto
    if (objetivo > this.velActual) this.velActual = Math.min(this.velActual + aj.subir, objetivo)
    else this.velActual = Math.max(this.velActual - aj.bajar, objetivo)

    const derivada = trunc(constrain(aj.kd * (error - this.errorPrevio), -aj.maxder, aj.maxder))
    const correccion = trunc(aj.kp * error + derivada)
    this.errorPrevio = error
    this.correccion = correccion
    this.motores(this.velActual + correccion, this.velActual - correccion)
  }

  stateIndex() {
    return CAR_STATES.indexOf(this.estado)
  }
}
