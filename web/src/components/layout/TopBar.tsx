import { useNow } from '../../hooks/useTelemetry'
import { startRecording, stopRecording } from '../../lib/sessions/recorder'
import { SIMULATOR_TIP } from '../../lib/transport/SimulatorTransport'
import { useAppStore, type View } from '../../store/useAppStore'
import { ConnectButton } from '../connection/ConnectButton'
import { BatteryPill } from '../telemetry/BatteryGauge'
import { Button } from './Button'
import { StatusDot, type Tone } from './Controls'
import { IconStop } from './Icons'
import { Logo } from './Logo'

const TABS: { id: View; label: string }[] = [
  { id: 'dashboard', label: 'Tablero' },
  { id: 'sessions', label: 'Sesiones' },
  { id: 'calibration', label: 'Sensores' },
  { id: 'console', label: 'Consola' },
]

/**
 * Barra superior plana de 48 px. En teléfono pasa a dos renglones: marca,
 * Grabar y Conectar arriba (siempre visibles) y las pestañas abajo con
 * desplazamiento horizontal.
 */
export function TopBar() {
  const view = useAppStore((s) => s.view)
  const setView = useAppStore((s) => s.setView)
  const recording = useAppStore((s) => s.recording)
  const recordStartedAt = useAppStore((s) => s.recordStartedAt)
  const canRecord = useAppStore((s) => s.status === 'connected' && !s.replay)
  const now = useNow(500, recording, true)
  const recSecs = recordStartedAt ? Math.max(0, Math.floor((now - recordStartedAt) / 1000)) : 0

  return (
    <header className="relative z-30 flex h-12 shrink-0 items-center gap-6 border-b border-border bg-surface pr-3 pl-4 max-md:h-auto max-md:flex-wrap max-md:gap-x-3 max-md:gap-y-0 max-md:pt-2 max-md:pl-3">
      <Logo />

      <nav
        className="scroll-thin flex h-full items-stretch max-md:order-last max-md:-ml-3 max-md:h-10 max-md:w-[calc(100%+24px)] max-md:overflow-x-auto max-md:px-1"
        aria-label="Vistas"
      >
        {TABS.map((t) => {
          const active = view === t.id
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setView(t.id)}
              aria-current={active ? 'page' : undefined}
              className={`relative shrink-0 px-3 text-[13px] font-medium transition-colors duration-150 focus-visible:-outline-offset-2 ${
                active ? 'text-fg' : 'text-fg-2 hover:text-fg'
              }`}
            >
              {t.label}
              {active && <span aria-hidden className="absolute inset-x-3 bottom-0 h-0.5 rounded-t-[1px] bg-accent" />}
            </button>
          )
        })}
      </nav>

      <div className="ml-auto flex items-center gap-4 max-sm:gap-2">
        <LinkStatus />
        <span className="max-sm:hidden">
          <BatteryPill />
        </span>
        <Button
          size="md"
          disabled={!canRecord && !recording}
          onClick={() => (recording ? void stopRecording() : startRecording())}
          aria-keyshortcuts="R"
          aria-label={recording ? `Detener grabación (${fmtSecs(recSecs)})` : 'Grabar carrera (R)'}
          title={recording ? 'Detener la grabación (R)' : 'Grabar carrera (R)'}
          className="w-[92px] max-sm:w-auto"
          icon={
            recording ? (
              <IconStop width={14} height={14} className="text-bad" />
            ) : (
              <span aria-hidden className={`h-2 w-2 rounded-full ${canRecord ? 'bg-bad' : 'bg-fg-3'}`} />
            )
          }
        >
          {recording ? <span className="num">{fmtSecs(recSecs)}</span> : 'Grabar'}
        </Button>
        <ConnectButton />
      </div>
    </header>
  )
}

/** Estado del enlace: punto + dispositivo, Hz y latencia con ancho fijo. */
function LinkStatus() {
  const status = useAppStore((s) => s.status)
  const label = useAppStore((s) => s.deviceLabel)
  const liveHz = useAppStore((s) => s.hz)
  const latency = useAppStore((s) => s.latencyMs)
  const replay = useAppStore((s) => !!s.replay)
  const simulator = useAppStore((s) => s.transportKind === 'simulator')
  // En reproducción, la tasa de la grabación (no la velocidad a la que se reenvían las muestras)
  const replayHz = useAppStore((s) => s.replay?.rate)
  const hz = replay ? replayHz : liveHz

  const tone: Tone = replay ? 'accent' : status === 'connected' ? 'ok' : status === 'connecting' ? 'warn' : 'neutral'
  // El simulador se nombra como tal: que no se confunda con el carrito real
  const connectedText = simulator ? 'Simulador (sin carrito)' : label || 'Conectado'
  const text = replay ? 'Reproduciendo' : status === 'connected' ? connectedText : status === 'connecting' ? 'Conectando…' : 'Sin conexión'
  const tip = status === 'connected' && !replay ? (simulator ? SIMULATOR_TIP : `Carrito real: ${text}`) : text
  const live = status === 'connected' || replay
  const hasLatency = status === 'connected' && latency !== null

  return (
    <div className="flex items-center gap-4 text-[12px] max-md:hidden">
      <span className="flex items-center gap-2">
        <StatusDot tone={tone} />
        <span className="max-w-[180px] truncate text-fg-2" title={tip} role="status">
          {text}
        </span>
      </span>
      {/* Ancho fijo para que nada salte al llegar datos; el valor va pegado a su rótulo */}
      <span className="flex items-baseline gap-1.5 max-xl:hidden" title={replay ? 'Tramas por segundo de la grabación' : 'Tramas por segundo recibidas'}>
        <span className="text-fg-2">Hz</span>
        <span className={`num inline-block w-[3ch] ${live && hz ? 'text-fg' : 'text-fg-3'}`}>{live && hz ? hz : '—'}</span>
      </span>
      <span className="flex items-baseline gap-1.5 max-xl:hidden" title="Ida y vuelta de un PING al carrito">
        <span className="text-fg-2">Latencia</span>
        <span className={`num inline-block w-[7ch] ${hasLatency ? 'text-fg' : 'text-fg-3'}`}>{hasLatency ? `${latency} ms` : '—'}</span>
      </span>
    </div>
  )
}

function fmtSecs(s: number) {
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}
