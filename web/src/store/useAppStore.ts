import { create } from 'zustand'
import type { CarParams, CarState } from '../lib/protocol/frames'
import type { TransportKind } from '../lib/transport/Transport'

export type ConnectionStatus = 'disconnected' | 'connecting' | 'connected'
export type View = 'dashboard' | 'sessions' | 'calibration' | 'console'

export interface Toast {
  id: number
  kind: 'info' | 'success' | 'error'
  text: string
}

export interface Lap {
  index: number
  ms: number
  source: 'auto' | 'manual'
}

export interface ReplayState {
  sessionId: number
  name: string
  playing: boolean
  speed: number
  position: number // s
  duration: number // s
}

interface AppState {
  view: View
  status: ConnectionStatus
  transportKind: TransportKind | null
  deviceLabel: string
  // Datos lentos (actualizados ~4 Hz desde el link)
  carState: CarState
  hz: number
  latencyMs: number | null
  vbat: number
  // Parámetros
  params: CarParams | null
  draft: CarParams | null
  pendingKeys: (keyof CarParams)[]
  calib: { min: number[]; max: number[] } | null
  // Grabación y vueltas
  recording: boolean
  recordStartedAt: number | null
  laps: Lap[]
  runStartedAt: number | null
  replay: ReplayState | null
  toasts: Toast[]

  setView: (v: View) => void
  set: (partial: Partial<AppState>) => void
  setDraft: (key: keyof CarParams, value: number) => void
  toast: (kind: Toast['kind'], text: string) => void
  dismissToast: (id: number) => void
}

let toastId = 1

export const useAppStore = create<AppState>((set) => ({
  view: 'dashboard',
  status: 'disconnected',
  transportKind: null,
  deviceLabel: '',
  carState: 'IDLE',
  hz: 0,
  latencyMs: null,
  vbat: 0,
  params: null,
  draft: null,
  pendingKeys: [],
  calib: null,
  recording: false,
  recordStartedAt: null,
  laps: [],
  runStartedAt: null,
  replay: null,
  toasts: [],

  setView: (view) => set({ view }),
  set: (partial) => set(partial),
  setDraft: (key, value) => set((s) => (s.draft ? { draft: { ...s.draft, [key]: value } } : {})),
  toast: (kind, text) => {
    const id = toastId++
    set((s) => ({ toasts: [...s.toasts.slice(-3), { id, kind, text }] }))
    setTimeout(() => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })), kind === 'error' ? 6000 : 3500)
  },
  dismissToast: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
}))
