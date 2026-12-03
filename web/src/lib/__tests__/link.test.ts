import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useAppStore } from '../../store/useAppStore'
import { diagLog } from '../diagnostics'
import { connect, disconnect, isConnected, listRemembered, RELEASED_NOTE } from '../link'
import { wrapFrame } from '../protocol/checksum'
import { createTabLink, linksConflict, type TabLink } from '../tabLink'
import { loadLastLink, saveLastLink } from '../transport/prefs'
import { SPP_UUID } from '../transport/WebSerialTransport'

/**
 * link.connect de punta a punta con un Web Serial falso y otra "pestaña"
 * (otro tabLink sobre el BroadcastChannel real de Node).
 */

class FakePort extends EventTarget {
  readonly info: SerialPortInfo
  opened = false
  /** Tarda esto en cerrar (RFCOMM en macOS) */
  closeMs = 0
  readable: ReadableStream<Uint8Array> | null = null
  writable: WritableStream<Uint8Array> | null = null
  private ctrl: ReadableStreamDefaultController<Uint8Array> | null = null

  constructor(info: SerialPortInfo) {
    super()
    this.info = info
  }
  getInfo() {
    return this.info
  }
  async open() {
    this.opened = true
    this.readable = new ReadableStream<Uint8Array>({ start: (c) => void (this.ctrl = c) })
    this.writable = new WritableStream<Uint8Array>({ write: () => {} })
  }
  async close() {
    if (this.closeMs) await sleep(this.closeMs)
    this.opened = false
    this.readable = null
    this.writable = null
  }
  feed(text: string) {
    this.ctrl?.enqueue(new TextEncoder().encode(text))
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
const BT: SerialPortInfo = { bluetoothServiceClassId: SPP_UUID }
const USB: SerialPortInfo = { usbVendorId: 0x1a86, usbProductId: 0x7523 }

/** Otra pestaña con un enlace de hardware de huella `key` */
function otherTab(key: string, releaseMs = 5) {
  const state = { holding: true, releases: 0 }
  const link = createTabLink({
    isHolding: (k) => state.holding && (!k || k === key),
    release: async () => {
      state.releases++
      await sleep(releaseMs)
      state.holding = false
      return true
    },
  })
  tabs.push(link)
  return state
}

const tabs: TabLink[] = []

beforeEach(() => {
  vi.stubGlobal('navigator', { serial: Object.assign(new EventTarget(), { getPorts: async () => [] }) })
  useAppStore.setState({ toasts: [], linkNote: null })
})

afterEach(async () => {
  await disconnect()
  for (const t of tabs.splice(0)) t.close()
  vi.unstubAllGlobals()
})

describe('link.connect', () => {
  it('cerrar el diálogo antes de que arranque el simulador lo cancela: no queda conectado', async () => {
    const ac = new AbortController()
    setTimeout(() => ac.abort(), 20)
    const started = Date.now()
    const err = await connect('simulator', { signal: ac.signal, silent: true })
    expect(err?.code).toBe('aborted')
    expect(Date.now() - started).toBeLessThan(300)
    await sleep(400)
    expect(isConnected()).toBe(false)
    expect(useAppStore.getState()).toMatchObject({ status: 'disconnected', transportKind: null })
  })

  it('guarda en el diagnóstico el método, el puerto elegido (getInfo) y el resultado', async () => {
    diagLog.clear()
    const port = new FakePort(USB)
    expect(await connect('serial', { port: port as unknown as SerialPort, silent: true })).toBeNull()
    const text = diagLog.events.map((e) => e.text)
    expect(text[0]).toBe('Intento: Puerto serie, ya autorizado')
    expect(text).toContain('Puerto ya autorizado: Arduino Nano · USB (CH340) · getInfo {"usbVendorId":6790,"usbProductId":29987} · 9600 baud')
    expect(text).toContain('Conectado: Arduino Nano · USB (CH340) a 9600 baud')
  })

  it('no le quita el enlace a otra pestaña que tiene otro dispositivo', async () => {
    const other = otherTab('spp')
    const port = new FakePort(USB)
    expect(await connect('serial', { port: port as unknown as SerialPort, silent: true })).toBeNull()
    expect(other.releases).toBe(0)
    expect(isConnected()).toBe(true)
  })

  it('le pide el HC-05 a la otra pestaña que lo tiene; el texto vuelve a "conectando" al soltarlo', async () => {
    const other = otherTab('spp', 300)
    const port = new FakePort(BT)
    const progress: (string | null)[] = []
    const err = await connect('bluetooth', { port: port as unknown as SerialPort, silent: true, onProgress: (t) => progress.push(t) })
    expect(err).toBeNull()
    expect(other.releases).toBe(1)
    expect(progress).toEqual(['Desconectando la otra pestaña…', null])
    expect(port.opened).toBe(true)
  })

  it('suelta el carrito solo si otra pestaña pide el mismo dispositivo, y lo dice en la franja', async () => {
    const port = new FakePort(BT)
    expect(await connect('bluetooth', { port: port as unknown as SerialPort, silent: true })).toBeNull()
    const asker = createTabLink({ isHolding: () => false, release: async () => true })
    tabs.push(asker)

    // Otro dispositivo (cable USB): nada cambia
    expect(await asker.requestRelease({ key: 'usb:1a86:7523', holdingWindowMs: 50, graceMs: 1 })).toEqual({ holders: 0, released: 0 })
    expect(isConnected()).toBe(true)

    // El mismo HC-05: se desconecta, sin afirmar que la otra pestaña ya se conectó
    expect(await asker.requestRelease({ key: 'spp', holdingWindowMs: 50, graceMs: 1 })).toEqual({ holders: 1, released: 1 })
    expect(isConnected()).toBe(false)
    expect(port.opened).toBe(false)
    const s = useAppStore.getState()
    expect(s.status).toBe('disconnected')
    expect(s.linkNote).toBe(RELEASED_NOTE)
    expect(RELEASED_NOTE).not.toMatch(/se conectó/)
    expect(s.toasts.map((t) => t.text)).toContain(RELEASED_NOTE)

    // El siguiente intento borra el aviso
    await connect('serial', { port: new FakePort(USB) as unknown as SerialPort, silent: true })
    expect(useAppStore.getState().linkNote).toBeNull()
  })

  it('si el enlace se pierde justo cuando otra pestaña lo pide: un solo aviso, y "released" hasta cerrar el puerto', async () => {
    const port = new FakePort(BT)
    port.closeMs = 300
    expect(await connect('bluetooth', { port: port as unknown as SerialPort, silent: true })).toBeNull()
    const asker = createTabLink({ isHolding: () => false, release: async () => true })
    tabs.push(asker)
    port.dispatchEvent(new Event('disconnect'))
    await sleep(5)
    expect(await asker.requestRelease({ key: 'spp', holdingWindowMs: 50, graceMs: 1 })).toEqual({ holders: 1, released: 1 })
    // Cuando llega "released", el puerto ya está cerrado
    expect(port.opened).toBe(false)
    const texts = useAppStore.getState().toasts.map((t) => t.text)
    expect(texts).toContain('Se perdió la conexión Bluetooth con el carrito. ¿Se apagó o se alejó?')
    expect(texts).not.toContain(RELEASED_NOTE)
    expect(useAppStore.getState().linkNote).toBeNull()
  })

  it('si el carrito ya venía corriendo (AUTO_START), lo avisa una vez', async () => {
    const port = new FakePort(BT)
    expect(await connect('bluetooth', { port: port as unknown as SerialPort, silent: true })).toBeNull()
    const frame = (state: number) => wrapFrame(`T,1000,100,100,100,900,900,100,100,100,3500,0,0,180,180,180,700,7800,${state}`)
    port.feed(frame(2)) // RUN
    port.feed(frame(2))
    await sleep(20)
    const notes = useAppStore.getState().toasts.filter((t) => t.text.startsWith('El carrito ya venía corriendo'))
    expect(notes.length).toBe(1)
    expect(notes[0].text).toContain('Stop o Espacio')
  })

  it('si el carrito está detenido al conectar, no avisa nada', async () => {
    const port = new FakePort(BT)
    expect(await connect('bluetooth', { port: port as unknown as SerialPort, silent: true })).toBeNull()
    port.feed(wrapFrame('T,1000,100,100,100,900,900,100,100,100,3500,0,0,0,0,0,700,7800,0'))
    await sleep(20)
    expect(useAppStore.getState().toasts.some((t) => t.text.startsWith('El carrito'))).toBe(false)
  })
})

/** localStorage en memoria (el entorno de pruebas es Node) */
function memoryStorage() {
  const m = new Map<string, string>()
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, String(v)),
    removeItem: (k: string) => void m.delete(k),
    clear: () => m.clear(),
  }
}

describe('módulo doble (BT04-A): clásico y LE son el mismo enlace', () => {
  it('linksConflict: cualquier Bluetooth choca con cualquier Bluetooth; el cable USB no', () => {
    expect(linksConflict('ble:abc', 'spp')).toBe(true)
    expect(linksConflict('spp', 'ble:abc')).toBe(true)
    expect(linksConflict('ble:abc', 'ble:xyz')).toBe(true)
    expect(linksConflict('ble:abc', 'usb:1a86:7523')).toBe(false)
    expect(linksConflict('usb:1a86:7523', 'spp')).toBe(false)
    expect(linksConflict('usb:1a86:7523', 'usb:1a86:7523')).toBe(true)
    // Pestaña de una versión anterior (sin huella): suelta cualquier hardware
    expect(linksConflict(undefined, 'usb:1a86:7523')).toBe(true)
  })

  it('la pestaña conectada por RFCOMM suelta el módulo cuando otra va a abrirlo por Bluetooth LE', async () => {
    const port = new FakePort(BT)
    expect(await connect('bluetooth', { port: port as unknown as SerialPort, silent: true })).toBeNull()
    const asker = createTabLink({ isHolding: () => false, release: async () => true })
    tabs.push(asker)
    expect(await asker.requestRelease({ key: 'ble:BT04', holdingWindowMs: 50, graceMs: 1 })).toEqual({ holders: 1, released: 1 })
    expect(isConnected()).toBe(false)
  })
})

describe('último método que conectó', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', memoryStorage())
  })

  it('se guarda al conectar (nunca el simulador)', async () => {
    expect(loadLastLink()).toBeNull()
    expect(await connect('serial', { port: new FakePort(USB) as unknown as SerialPort, silent: true })).toBeNull()
    expect(loadLastLink()).toEqual({ kind: 'serial' })
    await disconnect()
    expect(await connect('simulator', { silent: true })).toBeNull()
    expect(loadLastLink()).toEqual({ kind: 'serial' })
  })

  it('si lo último que funcionó fue Bluetooth LE, el puerto RFCOMM ya no es "el último usado"', async () => {
    const port = new FakePort(BT)
    vi.stubGlobal('navigator', { serial: Object.assign(new EventTarget(), { getPorts: async () => [port] }) })
    // El RFCOMM sí conectó una vez (queda como último puerto)
    expect(await connect('bluetooth', { port: port as unknown as SerialPort, silent: true })).toBeNull()
    await disconnect()
    await sleep(5)
    expect((await listRemembered()).map((d) => [d.kind, !!d.last])).toEqual([['bluetooth', true]])
    // Después funcionó Bluetooth LE
    saveLastLink({ kind: 'ble', name: 'BT04-A', id: 'x' })
    expect((await listRemembered()).map((d) => [d.kind, !!d.last])).toEqual([['bluetooth', false]])
  })
})
