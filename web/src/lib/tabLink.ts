import { throwIfAborted, untilAborted, wait } from './transport/retry'

/**
 * Coordinación entre pestañas de BTelemetría para el módulo Bluetooth, que solo acepta un
 * enlace a la vez: antes de abrir un transporte de hardware, la pestaña que
 * conecta pide a las demás que suelten ese mismo dispositivo.
 *
 *  1. La que conecta manda 'release-request' con la huella del dispositivo
 *     (LinkKey), después del selector del navegador.
 *  2. Las que tienen conectado ese dispositivo responden 'holding' de inmediato,
 *     se desconectan y responden 'released' al terminar. Cualquier enlace
 *     Bluetooth (clásico o LE) choca con otro Bluetooth: ver linksConflict. Las
 *     que tienen otro (otro cable USB) no hacen nada.
 *  3. La que conecta espera HOLDING_WINDOW_MS por respuestas. Si alguna tenía el
 *     carrito, espera los 'released' (tope RELEASE_TIMEOUT_MS) y RELEASE_GRACE_MS
 *     más para que el módulo acepte el nuevo enlace. Sin respuestas sigue de inmediato.
 *
 * Sin BroadcastChannel todo es no-op.
 */

export const TAB_CHANNEL = 'btelemetria-link'
export const HOLDING_WINDOW_MS = 150
export const RELEASE_TIMEOUT_MS = 3000
export const RELEASE_GRACE_MS = 600

type LinkMessage =
  | { type: 'release-request'; from: string; id: string; key?: string }
  | { type: 'holding' | 'released'; from: string; to: string; id: string }

/** Lo que se usa de BroadcastChannel (las pruebas pasan uno falso) */
export interface ChannelLike {
  postMessage(message: unknown): void
  addEventListener(type: 'message', listener: (e: MessageEvent) => void): void
  removeEventListener(type: 'message', listener: (e: MessageEvent) => void): void
  close(): void
}

export interface TabLinkOptions {
  /**
   * ¿Esta pestaña tiene conectado por hardware el dispositivo `key`? Sin `key`
   * (pestaña de una versión anterior), cualquier dispositivo de hardware.
   */
  isHolding: (key?: string) => boolean
  /**
   * Suelta la conexión (disconnect). Devuelve false si ya se estaba cerrando por
   * otra causa (se perdió el enlace): entonces no se avisa con onReleased.
   */
  release: () => Promise<boolean>
  /** Después de soltarla por petición de otra pestaña (para avisar al usuario) */
  onReleased?: () => void
  /** Crea el canal; null = sin BroadcastChannel. Por defecto, el del navegador. */
  createChannel?: (name: string) => ChannelLike | null
  /** Id de esta pestaña (por defecto, uno al azar) */
  tabId?: string
}

export interface ReleaseOptions {
  /** Huella del dispositivo que se va a abrir: solo lo sueltan las pestañas que lo tienen */
  key?: string
  /** Cancela la espera (el usuario cerró el diálogo) */
  signal?: AbortSignal
  /** Otras pestañas (`count`) tenían el dispositivo y se espera a que lo suelten */
  onWaiting?: (count: number) => void
  holdingWindowMs?: number
  releaseTimeoutMs?: number
  graceMs?: number
}

export interface ReleaseResult {
  /** Pestañas que tenían el carrito conectado */
  holders: number
  /** De esas, cuántas avisaron que ya lo soltaron */
  released: number
}

export interface TabLink {
  readonly tabId: string
  /** false sin BroadcastChannel */
  readonly enabled: boolean
  /** Pide a las demás pestañas que suelten ese dispositivo y espera a que lo hagan */
  requestRelease(opts?: ReleaseOptions): Promise<ReleaseResult>
  close(): void
}

/** Huella de un enlace Bluetooth (clásico 'spp' o LE 'ble:…') */
const isRadioKey = (key: string) => key === 'spp' || key === 'ble' || key.startsWith('ble:')

/**
 * ¿Abrir `requested` choca con el enlace `held` de otra pestaña? Sí si es el
 * mismo, y también si los dos son Bluetooth (clásico o LE): un módulo doble como
 * el BT04-A acepta un solo enlace de cualquiera de los dos tipos, y sus huellas
 * clásica y LE son distintas. Con un solo carrito, soltar de más cuesta poco.
 * Sin huella (pestaña de una versión anterior), cualquier hardware choca.
 */
export function linksConflict(requested: string | undefined, held: string | undefined): boolean {
  if (!requested || !held || requested === held) return true
  return isRadioKey(requested) && isRadioKey(held)
}

function randomId(): string {
  try {
    if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID()
  } catch {
    /* sin crypto.randomUUID (http://) */
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

function browserChannel(name: string): ChannelLike | null {
  if (typeof BroadcastChannel === 'undefined') return null
  try {
    return new BroadcastChannel(name)
  } catch {
    return null
  }
}

function parse(data: unknown): LinkMessage | null {
  if (!data || typeof data !== 'object') return null
  const m = data as Record<string, unknown>
  if (typeof m.from !== 'string' || typeof m.id !== 'string') return null
  if (m.type === 'release-request') return { type: m.type, from: m.from, id: m.id, key: typeof m.key === 'string' ? m.key : undefined }
  if ((m.type === 'holding' || m.type === 'released') && typeof m.to === 'string') return { type: m.type, from: m.from, to: m.to, id: m.id }
  return null
}

export function createTabLink(options: TabLinkOptions): TabLink {
  const tabId = options.tabId ?? randomId()
  const channel = (options.createChannel ?? browserChannel)(TAB_CHANNEL)
  /** Respuestas esperadas: id de la petición → manejador */
  const pending = new Map<string, (m: Extract<LinkMessage, { to: string }>) => void>()
  /** Desconexión en curso por petición de otra pestaña (dos peticiones seguidas la comparten) */
  let releasing: Promise<void> | null = null

  function post(m: LinkMessage) {
    try {
      channel?.postMessage(m)
    } catch {
      /* canal cerrado */
    }
  }

  async function onRequest(m: Extract<LinkMessage, { type: 'release-request' }>) {
    if (!releasing) {
      if (!options.isHolding(m.key)) return
      releasing = (async () => {
        let requested = true
        try {
          requested = await options.release()
        } catch {
          /* aun así se avisa: la otra pestaña lo intentará */
        }
        if (requested) options.onReleased?.()
      })().finally(() => {
        releasing = null
      })
    }
    const current = releasing
    post({ type: 'holding', from: tabId, to: m.from, id: m.id })
    await current
    post({ type: 'released', from: tabId, to: m.from, id: m.id })
  }

  const onMessage = (e: MessageEvent) => {
    const m = parse(e.data)
    // Nunca se atiende una petición propia (otra instancia del canal en esta misma pestaña)
    if (!m || m.from === tabId) return
    if (m.type === 'release-request') {
      void onRequest(m)
      return
    }
    if (m.to === tabId) pending.get(m.id)?.(m)
  }
  channel?.addEventListener('message', onMessage)

  return {
    tabId,
    enabled: !!channel,

    async requestRelease(opts: ReleaseOptions = {}): Promise<ReleaseResult> {
      if (!channel) return { holders: 0, released: 0 }
      const { signal } = opts
      const id = randomId()
      const holders = new Set<string>()
      const released = new Set<string>()
      let allReleased: () => void = () => undefined
      const allReleasedP = new Promise<void>((resolve) => {
        allReleased = resolve
      })
      pending.set(id, (m) => {
        holders.add(m.from)
        if (m.type === 'released') released.add(m.from)
        if (released.size >= holders.size) allReleased()
      })
      try {
        // Cancelado antes de pedir: ninguna otra pestaña debe soltar nada
        throwIfAborted(signal)
        post({ type: 'release-request', from: tabId, id, ...(opts.key ? { key: opts.key } : {}) })
        await wait(opts.holdingWindowMs ?? HOLDING_WINDOW_MS, signal)
        if (!holders.size) return { holders: 0, released: 0 }
        if (released.size < holders.size) {
          opts.onWaiting?.(holders.size)
          let timer: ReturnType<typeof setTimeout> | undefined
          const timeout = new Promise<void>((resolve) => {
            timer = setTimeout(resolve, opts.releaseTimeoutMs ?? RELEASE_TIMEOUT_MS)
          })
          try {
            await untilAborted(Promise.race([allReleasedP, timeout]), signal)
          } finally {
            clearTimeout(timer)
          }
        }
        // El módulo tarda un poco en aceptar un enlace nuevo después de cerrar el anterior
        await wait(opts.graceMs ?? RELEASE_GRACE_MS, signal)
        return { holders: holders.size, released: released.size }
      } finally {
        pending.delete(id)
      }
    },

    close() {
      channel?.removeEventListener('message', onMessage)
      pending.clear()
      try {
        channel?.close()
      } catch {
        /* ya cerrado */
      }
    },
  }
}
