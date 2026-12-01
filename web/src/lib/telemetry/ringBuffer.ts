/** Buffer circular de números con capacidad fija (sin asignaciones en push). */
export class RingBuffer {
  private readonly data: Float64Array
  private start = 0
  private count = 0

  readonly capacity: number

  constructor(capacity: number) {
    this.capacity = capacity
    this.data = new Float64Array(capacity)
  }

  get length() {
    return this.count
  }

  push(v: number) {
    const idx = (this.start + this.count) % this.capacity
    this.data[idx] = v
    if (this.count < this.capacity) this.count++
    else this.start = (this.start + 1) % this.capacity
  }

  /** Elemento i (0 = más antiguo) */
  at(i: number): number {
    return this.data[(this.start + i) % this.capacity]
  }

  last(): number | undefined {
    return this.count ? this.at(this.count - 1) : undefined
  }

  /** Copia los últimos n elementos (o todos) a un arreglo normal */
  tail(n = this.count): number[] {
    const m = Math.min(n, this.count)
    const out = new Array<number>(m)
    const offset = this.count - m
    for (let i = 0; i < m; i++) out[i] = this.at(offset + i)
    return out
  }

  clear() {
    this.start = 0
    this.count = 0
  }
}
