import { startRecording, stopRecording } from '../../lib/sessions/recorder'
import { STATE_LABEL } from '../../lib/protocol/frames'
import { useAppStore, type View } from '../../store/useAppStore'
import { useTicker } from '../../hooks/useTelemetry'
import { ConnectButton } from '../connection/ConnectButton'
import { BatteryPill } from '../telemetry/BatteryGauge'

const TABS: { id: View; label: string }[] = [
  { id: 'dashboard', label: 'Dashboard' },
  { id: 'sessions', label: 'Sesiones' },
  { id: 'calibration', label: 'Calibración' },
  { id: 'console', label: 'Consola' },
]

export function TopBar() {
  const view = useAppStore((s) => s.view)
  const setView = useAppStore((s) => s.setView)
  const status = useAppStore((s) => s.status)
  const label = useAppStore((s) => s.deviceLabel)
  const hz = useAppStore((s) => s.hz)
  const latency = useAppStore((s) => s.latencyMs)
  const carState = useAppStore((s) => s.carState)
  const recording = useAppStore((s) => s.recording)
  const recordStartedAt = useAppStore((s) => s.recordStartedAt)
  const replay = useAppStore((s) => s.replay)
  useTicker(500, recording)

  const dot = status === 'connected' ? 'bg-ok shadow-[0_0_10px_2px_rgba(52,211,153,0.6)]' : status === 'connecting' ? 'bg-warn' : 'bg-ink-600'
  const recSecs = recordStartedAt ? Math.floor((Date.now() - recordStartedAt) / 1000) : 0

  return (
    <header className="glass relative z-30 mx-3 mt-3 flex h-14 items-center gap-4 rounded-2xl px-4">
      <div className="flex items-center gap-2.5">
        <Logo />
        <div className="leading-tight">
          <div className="text-[15px] font-bold tracking-tight">
            BTele<span className="text-pcb">metría</span>
          </div>
          <div className="text-[10px] tracking-[0.2em] text-ink-400 uppercase">Line follower · HC-05</div>
        </div>
      </div>

      <nav className="ml-2 flex gap-1 rounded-xl bg-black/30 p-1" aria-label="Vistas">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setView(t.id)}
            className={`rounded-lg px-3 py-1.5 text-[13px] font-medium transition ${
              view === t.id ? 'bg-white/10 text-ink-100 shadow-inner' : 'text-ink-400 hover:text-ink-100'
            }`}
            aria-current={view === t.id ? 'page' : undefined}
          >
            {t.label}
          </button>
        ))}
      </nav>

      <div className="ml-auto flex items-center gap-3">
        <div className="hidden items-center gap-4 rounded-xl bg-black/25 px-3 py-1.5 lg:flex">
          <div className="flex items-center gap-2">
            <span className={`h-2 w-2 rounded-full ${dot}`} />
            <span className="max-w-40 truncate text-xs text-ink-300">
              {replay ? `Replay · ${replay.name}` : status === 'connected' ? label : status === 'connecting' ? 'Conectando…' : 'Sin conexión'}
            </span>
          </div>
          {(status === 'connected' || replay) && (
            <>
              <Stat label="Estado" value={STATE_LABEL[carState]} />
              <Stat label="Hz" value={String(hz)} />
              {!replay && <Stat label="Ping" value={latency === null ? '—' : `${latency} ms`} />}
            </>
          )}
        </div>
        <BatteryPill />
        <button
          type="button"
          disabled={status !== 'connected' || !!replay}
          onClick={() => (recording ? void stopRecording() : startRecording())}
          title="Grabar carrera (R)"
          className={`flex h-9 items-center gap-2 rounded-lg border px-3 text-[13px] font-semibold transition disabled:opacity-35 ${
            recording ? 'border-pcb/60 bg-pcb/15 text-pcb-soft' : 'border-white/12 text-ink-300 hover:bg-white/[0.06]'
          }`}
        >
          <span className={`h-2.5 w-2.5 rounded-full bg-pcb ${recording ? 'rec-dot' : ''}`} />
          {recording ? <span className="num">{fmtSecs(recSecs)}</span> : 'REC'}
        </button>
        <ConnectButton />
      </div>
    </header>
  )
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline gap-1.5">
      <span className="label">{label}</span>
      <span className="num text-xs text-ink-100">{value}</span>
    </div>
  )
}

function fmtSecs(s: number) {
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

function Logo() {
  return (
    <div className="relative grid h-9 w-9 place-items-center rounded-xl bg-gradient-to-br from-pcb to-[#7f1d1d] shadow-[0_6px_20px_-6px_rgba(229,57,53,0.9)]">
      <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="white" strokeWidth="2" strokeLinecap="round">
        <path d="M5 17 8 7h8l3 10" />
        <path d="M8 7h8" strokeWidth="3" />
        <circle cx="5.5" cy="18" r="2" fill="white" />
        <circle cx="18.5" cy="18" r="2" fill="white" />
      </svg>
    </div>
  )
}
