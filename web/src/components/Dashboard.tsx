import { AnimatePresence, motion } from 'framer-motion'
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { useLiveMode, useLiveSample } from '../hooks/useLive'
import { detectEnv } from '../lib/env'
import { connect } from '../lib/link'
import { useAppStore } from '../store/useAppStore'
import { SIMULATOR_TIP } from '../lib/transport/SimulatorTransport'
import type { TransportKind } from '../lib/transport/Transport'
import { SPP_LABEL } from '../lib/transport/WebSerialTransport'
import { ConnectDialog } from './connection/ConnectDialog'
import { Button } from './layout/Button'
import { Badge, StatusDot } from './layout/Controls'
import { ErrorBoundary } from './layout/ErrorBoundary'
import { IconBluetooth, IconCpu, IconInfo, IconPlug, IconUsb } from './layout/Icons'
import { Panel } from './layout/Panel'
import { Tip } from './layout/Tooltip'
import { ControlPanel } from './pid/ControlPanel'
import { SettingsPanel } from './pid/SettingsPanel'
import { ReplayControls } from './sessions/ReplayControls'
import { fmtNum } from './telemetry/chartKit'
import { LinePositionGauge } from './telemetry/LinePositionGauge'
import { LiveChart, type ChartSeries } from './telemetry/LiveChart'
import { MotorBars } from './telemetry/MotorBars'
import { SERIES_COLOR } from './telemetry/palette'
import { SensorBar, SensorMeta } from './telemetry/SensorBar'
import { StateBadge } from './telemetry/StateBadge'

const ERROR_SERIES: ChartSeries[] = [{ key: 'err', label: 'Error', color: SERIES_COLOR.error }]
const ERROR_RANGE: [number, number] = [-3500, 3500]
const ERROR_SPLITS = [-3500, -1750, 0, 1750, 3500]

const MOTOR_SERIES: ChartSeries[] = [
  { key: 'pwmL', label: 'Izq', color: SERIES_COLOR.left },
  { key: 'pwmR', label: 'Der', color: SERIES_COLOR.right },
  { key: 'corr', label: 'Corrección', color: SERIES_COLOR.corr },
  { key: 'vel', label: 'Vel. base', color: SERIES_COLOR.ref, width: 1.5, dash: [4, 3] },
]
const MOTOR_RANGE: [number, number] = [-255, 255]
const MOTOR_SPLITS = [-255, -128, 0, 128, 255]

// three.js y drei van en su propio archivo: el tablero se pinta sin esperarlos
const CarScene = lazy(() => import('./scene/CarScene').then((m) => ({ default: m.CarScene })))

/**
 * Tablero de instrumento: la vista 3D en un panel, lecturas y gráficas debajo,
 * y a la derecha el control y los ajustes. El layout no cambia al conectar.
 * En pantallas angostas (teléfono) todo va en una columna con alturas fijas:
 * 3D, Control, lecturas, gráficas y Ajustes.
 */
export function Dashboard() {
  return (
    <div className="grid h-full min-h-[600px] grid-cols-[minmax(0,1fr)_340px] gap-3 p-3 max-xl:grid-cols-[minmax(0,1fr)_300px] max-md:h-auto max-md:grid-cols-1">
      <div className="grid min-h-0 min-w-0 grid-rows-[minmax(200px,1fr)_clamp(158px,21vh,184px)_clamp(186px,27vh,250px)] gap-3 max-md:contents">
        <div className="grid min-h-0 max-md:order-1 max-md:h-[300px]">
          <Viewport />
        </div>
        <div className="grid min-h-0 grid-cols-[1.3fr_1fr_1fr] gap-3 max-md:order-3 max-md:grid-cols-1 max-md:[&>*]:h-[176px]">
          <Panel title="Sensores" meta={<span className="text-[11px] text-fg-3">D8 → D1</span>} actions={<SensorMeta />} bodyClassName="!py-2.5">
            <SensorBar />
          </Panel>
          <Panel title="Posición de la línea" bodyClassName="!py-2.5">
            <LinePositionGauge />
          </Panel>
          <Panel title="Motores" meta={<span className="text-[11px] text-fg-3">PWM</span>} bodyClassName="!py-2.5">
            <MotorBars />
          </Panel>
        </div>
        <div className="grid min-h-0 grid-cols-2 gap-3 max-md:order-4 max-md:grid-cols-1 max-md:[&>*]:h-[220px]">
          <LiveChart title="Error de línea" unit="pos." series={ERROR_SERIES} range={ERROR_RANGE} splits={ERROR_SPLITS} lostBands />
          <LiveChart title="Motores" unit="PWM" series={MOTOR_SERIES} range={MOTOR_RANGE} splits={MOTOR_SPLITS} />
        </div>
      </div>

      <div className="grid min-h-0 min-w-0 grid-rows-[auto_minmax(0,1fr)] gap-3 max-md:contents">
        <ControlPanel className="max-md:order-2" />
        <SettingsPanel className="max-md:order-5 max-md:h-[560px]" />
      </div>
    </div>
  )
}

/** Panel de la vista 3D: escena, estado, lecturas mínimas y reproducción. */
function Viewport() {
  const mode = useLiveMode()
  const replayName = useAppStore((s) => s.replay?.name)
  // Alto de la franja de conexión: el encuadre en espera la descuenta
  const [inset, setInset] = useState(0)
  return (
    <Panel
      title="Vista 3D"
      meta={
        <>
          {mode === 'live' && <SourceBadge />}
          <StateBadge />
        </>
      }
      actions={
        replayName ? (
          <Badge tone="accent" className="max-w-[360px]">
            <span className="truncate">Reproducción · {replayName}</span>
          </Badge>
        ) : undefined
      }
      body="flush"
      bodyClassName="flex flex-col overflow-hidden rounded-b-md"
    >
      <div className="relative min-h-0 flex-1 bg-bg">
        <ErrorBoundary
          fallback={
            <div className="absolute inset-0 grid place-items-center p-6 text-center text-[13px] text-fg-2">
              No se pudo mostrar la vista 3D en este navegador. La telemetría sigue funcionando.
            </div>
          }
        >
          <Suspense fallback={null}>
            <CarScene insetBottom={inset} />
          </Suspense>
        </ErrorBoundary>
        {mode !== 'off' && <Readouts />}
        <AnimatePresence>{mode === 'off' && <ConnectCallout key="cta" onHeight={setInset} />}</AnimatePresence>
      </div>
      <ReplayControls />
    </Panel>
  )
}

/**
 * Cómo llegan los datos del carrito real. Un módulo Bluetooth elegido desde "Puerto serie"
 * sigue siendo Bluetooth (la etiqueta del puerto lo dice).
 */
function realSource(kind: Exclude<TransportKind, 'simulator'>, label: string): { text: string; icon: 'bt' | 'usb' | 'port' } {
  // BLE: el nombre real del módulo ("BT04-A · Bluetooth LE")
  if (kind === 'ble') return { text: label || 'Bluetooth LE', icon: 'bt' }
  if (kind === 'bluetooth' || label.startsWith(SPP_LABEL)) return { text: 'Bluetooth', icon: 'bt' }
  if (/USB/.test(label)) return { text: 'USB', icon: 'usb' }
  return { text: 'Puerto serie', icon: 'port' }
}

const SOURCE_ICON = {
  bt: <IconBluetooth width={13} height={13} />,
  usb: <IconUsb width={13} height={13} />,
  port: <IconPlug width={13} height={13} />,
}

/**
 * De dónde vienen los datos en vivo: el simulador o el carrito real. El carrito
 * con AUTO_START arranca solo y en el 3D puede parecer una simulación.
 */
function SourceBadge() {
  const kind = useAppStore((s) => s.transportKind)
  const label = useAppStore((s) => s.deviceLabel)
  if (!kind) return null
  if (kind === 'simulator') {
    return (
      <Tip content={SIMULATOR_TIP} side="bottom">
        <Badge icon={<IconCpu width={13} height={13} />}>Simulador</Badge>
      </Tip>
    )
  }
  const src = realSource(kind, label)
  return (
    <Tip content={label ? `Datos del carrito real (${label})` : 'Datos del carrito real'} side="bottom">
      <Badge tone="ok" icon={SOURCE_ICON[src.icon]}>
        <span>
          Carrito real<span className="max-sm:hidden"> · {src.text}</span>
        </span>
      </Badge>
    </Tip>
  )
}

/** Dos lecturas compactas sobre la escena. */
function Readouts() {
  const t = useLiveSample()
  return (
    <dl className="pointer-events-none absolute top-2 left-2 z-10 flex gap-1.5 text-[12px]">
      <div className="flex h-6 items-center gap-1.5 rounded-[4px] border border-border bg-surface px-2">
        <dt className="text-fg-2">Error</dt>
        <dd className="num min-w-[5ch] text-right text-fg">{t ? fmtNum(t.err) : '—'}</dd>
      </div>
      <div className="flex h-6 items-center gap-1.5 rounded-[4px] border border-border bg-surface px-2">
        <dt className="text-fg-2">Vel. base</dt>
        <dd className="num min-w-[3ch] text-right text-fg">{t ? t.vel : '—'}</dd>
      </div>
    </dl>
  )
}

/**
 * Llamado a conectar: franja opaca anclada al pie del viewport (no tapa el carrito).
 * Es la acción primaria mientras se ve; el botón de la barra superior pasa a secundario.
 */
function ConnectCallout({ onHeight }: { onHeight: (px: number) => void }) {
  const status = useAppStore((s) => s.status)
  /** Por qué se desconectó (otra pestaña pidió el carrito): se ve al volver a esta pestaña */
  const note = useAppStore((s) => s.linkNote)
  const [open, setOpen] = useState(false)
  const env = useMemo(() => detectEnv(), [])
  const noApi = !env.hasSerial && !env.hasWebBluetooth
  const connecting = status === 'connecting'
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = ref.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(() => onHeight(el.offsetHeight))
    ro.observe(el)
    onHeight(el.offsetHeight)
    return () => {
      ro.disconnect()
      onHeight(0)
    }
  }, [onHeight])
  return (
    <motion.div
      ref={ref}
      className="absolute inset-x-0 bottom-0 z-10 flex min-h-12 flex-wrap items-center gap-x-3 gap-y-2 border-t border-border bg-surface px-3 py-2"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.2, ease: 'easeOut' }}
      role="region"
      aria-label="Conexión"
    >
      <span className="flex shrink-0 items-center gap-2">
        <StatusDot tone={connecting ? 'warn' : 'neutral'} />
        <span className="text-[13px] font-semibold text-fg">{connecting ? 'Conectando…' : 'Sin conexión'}</span>
      </span>
      {note && !connecting ? (
        <p className="flex min-w-0 items-center gap-1.5 text-[13px] text-fg-2" title={note}>
          <IconInfo width={14} height={14} className="shrink-0 text-fg-3" />
          <span className="min-w-0 truncate">{note}</span>
        </p>
      ) : (
        <p className="min-w-0 truncate text-[13px] text-fg-2 max-sm:hidden">
          Conecta el carrito #128<span className="max-xl:hidden"> por Bluetooth o por cable USB</span>.
        </p>
      )}
      {noApi && <Badge tone="warn">Usa Chrome o Edge de escritorio</Badge>}
      <div className="ml-auto flex shrink-0 gap-2">
        <Button variant="ghost" disabled={connecting} onClick={() => void connect('simulator')} icon={<IconCpu />}>
          Usar simulador
        </Button>
        <Button variant="primary" disabled={connecting} onClick={() => setOpen(true)} icon={<IconBluetooth />} aria-haspopup="dialog">
          Conectar el carrito
        </Button>
      </div>
      <ConnectDialog open={open} onClose={() => setOpen(false)} />
    </motion.div>
  )
}
