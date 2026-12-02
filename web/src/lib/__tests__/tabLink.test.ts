import { afterEach, describe, expect, it, vi } from 'vitest'
import { createTabLink, TAB_CHANNEL, type ChannelLike, type TabLink, type TabLinkOptions } from '../tabLink'

// ------------------------------------------------------------- BroadcastChannel falso

/**
 * Como el del navegador: entrega una copia del mensaje, en otra tarea, a las
 * demás instancias con el mismo nombre (nunca a la que lo mandó).
 */
class FakeBus {
  private readonly channels = new Set<FakeChannel>()
  readonly sent: unknown[] = []

  create = (name: string): ChannelLike => {
    const c = new FakeChannel(this, name)
    this.channels.add(c)
    return c
  }

  deliver(from: FakeChannel, message: unknown) {
    this.sent.push(message)
    for (const c of this.channels) {
      if (c === from || c.name !== from.name || c.closed) continue
      const data = structuredClone(message)
      setTimeout(() => c.emit(data), 0)
    }
  }

  remove(c: FakeChannel) {
    this.channels.delete(c)
  }
}

class FakeChannel implements ChannelLike {
  closed = false
  private readonly listeners = new Set<(e: MessageEvent) => void>()
  private readonly bus: FakeBus
  readonly name: string

  constructor(bus: FakeBus, name: string) {
    this.bus = bus
    this.name = name
  }

  postMessage(message: unknown) {
    if (this.closed) throw new DOMException('Channel is closed', 'InvalidStateError')
    this.bus.deliver(this, message)
  }
  addEventListener(_type: 'message', fn: (e: MessageEvent) => void) {
    this.listeners.add(fn)
  }
  removeEventListener(_type: 'message', fn: (e: MessageEvent) => void) {
    this.listeners.delete(fn)
  }
  close() {
    this.closed = true
    this.bus.remove(this)
  }
  emit(data: unknown) {
    if (this.closed) return
    for (const fn of this.listeners) fn({ data } as MessageEvent)
  }
}

/**
 * Una pestaña: su conexión de hardware (con huella `key`) y su tabLink.
 * `closing`: el enlace ya se estaba cerrando por otra causa al pedírselo.
 */
function tab(bus: FakeBus, opts: Partial<TabLinkOptions> & { holding?: boolean; key?: string; releaseMs?: number; closing?: boolean } = {}) {
  const state = { holding: opts.holding ?? false, releases: 0, notices: 0, releasedAt: 0 }
  const link = createTabLink({
    createChannel: bus.create,
    isHolding: (key) => state.holding && (!key || !opts.key || key === opts.key),
    release: async () => {
      state.releases++
      await new Promise((r) => setTimeout(r, opts.releaseMs ?? 5))
      state.holding = false
      state.releasedAt = performance.now()
      return !opts.closing
    },
    onReleased: () => state.notices++,
    ...opts,
  })
  links.push(link)
  return { link, state }
}

const links: TabLink[] = []
const FAST = { holdingWindowMs: 20, releaseTimeoutMs: 300, graceMs: 30 }

afterEach(() => {
  for (const l of links.splice(0)) l.close()
  vi.unstubAllGlobals()
})

// ------------------------------------------------------------- pruebas

describe('tabLink', () => {
  it('sin BroadcastChannel todo es no-op y sigue de inmediato', async () => {
    vi.stubGlobal('BroadcastChannel', undefined)
    const link = createTabLink({ isHolding: () => true, release: async () => true })
    links.push(link)
    expect(link.enabled).toBe(false)
    const started = performance.now()
    expect(await link.requestRelease()).toEqual({ holders: 0, released: 0 })
    expect(performance.now() - started).toBeLessThan(20)
  })

  it('sin otras pestañas conectadas sigue tras la ventana corta, sin desconectar a nadie', async () => {
    const bus = new FakeBus()
    const me = tab(bus)
    const other = tab(bus, { holding: false })
    const started = performance.now()
    expect(await me.link.requestRelease({ ...FAST, graceMs: 1000 })).toEqual({ holders: 0, released: 0 })
    // Solo la ventana de espera, sin la gracia para el HC-05
    expect(performance.now() - started).toBeLessThan(500)
    expect(other.state.releases).toBe(0)
  })

  it('la pestaña conectada responde holding, se desconecta, responde released y avisa', async () => {
    const bus = new FakeBus()
    const me = tab(bus)
    const other = tab(bus, { holding: true, releaseMs: 60 })
    let waiting = 0
    const r = await me.link.requestRelease({ ...FAST, onWaiting: () => waiting++ })
    const doneAt = performance.now()
    expect(r).toEqual({ holders: 1, released: 1 })
    expect(other.state.releases).toBe(1)
    expect(other.state.holding).toBe(false)
    expect(other.state.notices).toBe(1)
    expect(waiting).toBe(1)
    // Se esperó a que soltara y además la gracia para el HC-05
    expect(doneAt - other.state.releasedAt).toBeGreaterThanOrEqual(FAST.graceMs - 5)
    const types = bus.sent.map((m) => (m as { type: string }).type)
    expect(types).toEqual(['release-request', 'holding', 'released'])
  })

  it('una pestaña no se desconecta por su propia petición (mismo id de pestaña)', async () => {
    const bus = new FakeBus()
    const me = tab(bus, { holding: true, tabId: 'tab-a' })
    // Otra instancia del canal en la misma pestaña (p. ej. tras recargar un módulo)
    const twin = tab(bus, { holding: true, tabId: 'tab-a' })
    expect(await me.link.requestRelease(FAST)).toEqual({ holders: 0, released: 0 })
    expect(me.state.releases).toBe(0)
    expect(twin.state.releases).toBe(0)
  })

  it('ignora respuestas dirigidas a otra pestaña', async () => {
    const bus = new FakeBus()
    const me = tab(bus)
    const intruder = bus.create(TAB_CHANNEL)
    const p = me.link.requestRelease(FAST)
    intruder.postMessage({ type: 'holding', from: 'x', to: 'otra-pestaña', id: 'cualquiera' })
    expect(await p).toEqual({ holders: 0, released: 0 })
    intruder.close()
  })

  it('si la otra pestaña no confirma, se rinde en el tope y sigue', async () => {
    const bus = new FakeBus()
    const me = tab(bus)
    const stuck = createTabLink({ createChannel: bus.create, isHolding: () => true, release: () => new Promise<boolean>(() => {}) })
    links.push(stuck)
    const started = performance.now()
    const r = await me.link.requestRelease({ holdingWindowMs: 20, releaseTimeoutMs: 80, graceMs: 10 })
    expect(r).toEqual({ holders: 1, released: 0 })
    expect(performance.now() - started).toBeGreaterThanOrEqual(80 + 10 - 5)
  })

  it('solo suelta el mismo dispositivo: otro cable USB o un módulo BLE siguen conectados', async () => {
    const bus = new FakeBus()
    const me = tab(bus)
    const hc05 = tab(bus, { holding: true, key: 'spp' })
    const usb = tab(bus, { holding: true, key: 'usb:1a86:7523' })
    const ble = tab(bus, { holding: true, key: 'ble:abc' })
    expect(await me.link.requestRelease({ ...FAST, key: 'usb:2341:0043' })).toEqual({ holders: 0, released: 0 })
    expect(hc05.state.releases + usb.state.releases + ble.state.releases).toBe(0)

    expect(await me.link.requestRelease({ ...FAST, key: 'spp' })).toEqual({ holders: 1, released: 1 })
    expect(hc05.state.releases).toBe(1)
    expect(usb.state.releases + ble.state.releases).toBe(0)
    // La petición lleva la huella
    expect(bus.sent).toContainEqual(expect.objectContaining({ type: 'release-request', key: 'spp' }))
  })

  it('una petición sin huella (versión anterior) suelta cualquier enlace de hardware', async () => {
    const bus = new FakeBus()
    const me = tab(bus)
    const usb = tab(bus, { holding: true, key: 'usb:1a86:7523' })
    expect(await me.link.requestRelease(FAST)).toEqual({ holders: 1, released: 1 })
    expect(usb.state.releases).toBe(1)
  })

  it('cancelado antes de pedir: no manda la petición y nadie se desconecta', async () => {
    const bus = new FakeBus()
    const me = tab(bus)
    const other = tab(bus, { holding: true, key: 'spp' })
    const ac = new AbortController()
    ac.abort()
    await expect(me.link.requestRelease({ ...FAST, key: 'spp', signal: ac.signal })).rejects.toMatchObject({ code: 'aborted' })
    await new Promise((r) => setTimeout(r, 30))
    expect(bus.sent).toEqual([])
    expect(other.state.releases).toBe(0)
    expect(other.state.notices).toBe(0)
  })

  it('si el enlace ya se estaba cerrando por otra causa, responde pero no avisa "otra pestaña pidió el carrito"', async () => {
    const bus = new FakeBus()
    const me = tab(bus)
    const losing = tab(bus, { holding: true, closing: true, releaseMs: 30 })
    expect(await me.link.requestRelease(FAST)).toEqual({ holders: 1, released: 1 })
    expect(losing.state.releases).toBe(1)
    expect(losing.state.notices).toBe(0)
  })

  it('onWaiting dice cuántas pestañas tienen el dispositivo', async () => {
    const bus = new FakeBus()
    const me = tab(bus)
    tab(bus, { holding: true, releaseMs: 60 })
    tab(bus, { holding: true, releaseMs: 60 })
    const counts: number[] = []
    await me.link.requestRelease({ ...FAST, onWaiting: (n) => counts.push(n) })
    expect(counts).toEqual([2])
  })

  it('dos pestañas conectadas: espera a las dos', async () => {
    const bus = new FakeBus()
    const me = tab(bus)
    const a = tab(bus, { holding: true, releaseMs: 10 })
    const b = tab(bus, { holding: true, releaseMs: 50 })
    expect(await me.link.requestRelease(FAST)).toEqual({ holders: 2, released: 2 })
    expect(a.state.releases + b.state.releases).toBe(2)
  })

  it('se puede cancelar mientras espera', async () => {
    const bus = new FakeBus()
    const me = tab(bus)
    tab(bus, { holding: true, releaseMs: 1000 })
    const ac = new AbortController()
    const p = me.link.requestRelease({ ...FAST, releaseTimeoutMs: 2000, signal: ac.signal, onWaiting: () => ac.abort() })
    await expect(p).rejects.toMatchObject({ code: 'aborted' })
  })

  it('funciona con el BroadcastChannel real (Node)', async () => {
    if (typeof BroadcastChannel === 'undefined') return
    let holding = true
    let released = 0
    const other = createTabLink({
      isHolding: () => holding,
      release: async () => {
        holding = false
        return true
      },
      onReleased: () => released++,
    })
    const me = createTabLink({ isHolding: () => false, release: async () => true })
    links.push(other, me)
    expect(me.enabled).toBe(true)
    expect(me.tabId).not.toBe(other.tabId)
    expect(await me.requestRelease({ holdingWindowMs: 50, graceMs: 5 })).toEqual({ holders: 1, released: 1 })
    expect(released).toBe(1)
    expect(holding).toBe(false)
  })
})
