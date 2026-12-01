import { useEffect, useState, type ReactNode } from 'react'
import { useLiveMode, useLiveSample } from '../../hooks/useLive'
import { actions } from '../../lib/link'
import { RUNNING_STATES, SENSOR_COUNT, SENSOR_NAMES, SENSOR_PINS } from '../../lib/protocol/frames'
import { telemetry } from '../../lib/telemetry/telemetryStore'
import { useAppStore } from '../../store/useAppStore'
import { Button } from '../layout/Button'
import { Badge } from '../layout/Controls'
import {
  IconArrowDown,
  IconArrowUp,
  IconRefresh,
  IconRotateLeft,
  IconRotateRight,
  IconStop,
  IconWheelLeft,
  IconWheelRight,
} from '../layout/Icons'
import { Panel } from '../layout/Panel'
import { SensorBar, SensorMeta } from '../telemetry/SensorBar'

/** Cable plano de la placa al sensor (de la ficha del carrito): A0 va a D1 y A7 a D8. */
const CABLE: [string, string, string, string][] = [
  ['GND', 'gris', '#8E8E93', 'GND'],
  ['5V', 'azul', '#2F6FD6', 'VCC'],
  ['D11', 'morado', '#8E5BD0', 'IR'],
  ['A0', 'azul', '#2F6FD6', 'D1'],
  ['A1', 'verde', '#2E9E5B', 'D2'],
  ['A2', 'café', '#7A4E2D', 'D3'],
  ['A3', 'rojo', '#D7372F', 'D4'],
  ['A4', 'naranja', '#EE8A22', 'D5'],
  ['A5', 'blanco', '#F2F2F2', 'D6'],
  ['A6', 'gris', '#8E8E93', 'D7'],
  ['A7', 'morado', '#8E5BD0', 'D8'],
]

/** Rango mínimo para decir que un sensor distingue bien la línea del fondo. */
const GOOD_SPAN = 300

const emptyRanges = () => ({ min: new Array<number>(SENSOR_COUNT).fill(1023), max: new Array<number>(SENSOR_COUNT).fill(0) })

/** Mínimo y máximo visto por cada sensor desde el último reinicio (se pinta con el ritmo de useLiveSample). */
function useSensorRanges() {
  // Objeto mutable: lo actualiza cada trama y la vista lo lee al re-renderizar
  const [ranges, setRanges] = useState(emptyRanges)
  useEffect(
    () =>
      telemetry.subscribe((s) => {
        s.sensors.forEach((v, i) => {
          if (v < ranges.min[i]) ranges.min[i] = v
          if (v > ranges.max[i]) ranges.max[i] = v
        })
      }),
    [ranges],
  )
  return { ranges, reset: () => setRanges(emptyRanges()) }
}

export function SensorsView() {
  const mode = useLiveMode()
  const connected = mode === 'live'
  const state = useAppStore((s) => s.carState)
  const params = useAppStore((s) => s.params)
  const t = useLiveSample()
  const { ranges, reset } = useSensorRanges()
  const [pwm, setPwm] = useState(120)
  const running = RUNNING_STATES.includes(state)
  const seen = ranges.max.some((m) => m > 0)
  const contrasteMin = params?.contraste
  const motorOff = !connected || running

  return (
    <div className="grid h-full min-h-[600px] grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)] gap-3 p-3 max-md:h-auto max-md:grid-cols-1">
      <div className="flex min-h-0 flex-col gap-3">
        <Panel
          title="Lectura en vivo"
          meta={<span className="text-[11px] text-fg-3">ADC 0–1023 · negro = alto</span>}
          actions={<SensorMeta />}
          className="flex-1"
          bodyClassName="flex flex-col gap-3"
        >
          <div className="relative min-h-[130px] flex-1">
            <SensorBar />
            {!t && (
              <div className="absolute inset-x-0 top-0 bottom-9 grid place-items-center p-4 text-center">
                <p className="rounded-[4px] bg-surface px-3 py-1.5 text-[13px] text-fg-2">
                  {mode === 'replay' ? 'Esperando datos de la grabación…' : 'Conecta el carrito para ver la lectura de los 8 sensores.'}
                </p>
              </div>
            )}
          </div>
          <dl className="grid shrink-0 grid-cols-3 gap-2">
            <Stat
              label="Contraste ahora"
              value={t ? String(t.contrast) : '—'}
              badge={
                t && contrasteMin !== undefined ? (
                  t.contrast > contrasteMin ? (
                    <Badge tone="ok">Ve la línea</Badge>
                  ) : (
                    <Badge tone="warn">Bajo</Badge>
                  )
                ) : undefined
              }
            />
            <Stat label="Contraste mínimo" value={contrasteMin !== undefined && connected ? String(contrasteMin) : '—'} />
            <Stat label="Posición" value={t ? String(t.pos) : '—'} unit="de 7000" />
          </dl>
          <p className="shrink-0 text-[12px] leading-relaxed text-fg-2">
            Si el contraste queda debajo del mínimo, la v21 no ve la línea. El sensor debe ir a 3–5 mm del piso. Si todos marcan cerca de
            400 sin importar el color, revisa que el hilo azul de VCC llegue a 5 V.
          </p>
        </Panel>

        <Panel
          title="Rango de cada sensor"
          meta={<span className="text-[11px] text-fg-3">mín.–máx. desde el último reinicio</span>}
          actions={
            <Button size="sm" variant="ghost" disabled={!seen} onClick={reset} icon={<IconRefresh width={14} height={14} />}>
              Reiniciar
            </Button>
          }
          className="shrink-0"
        >
          {seen ? (
            <ul className="space-y-1">
              {Array.from({ length: SENSOR_COUNT }, (_, i) => {
                const lo = ranges.min[i]
                const hi = ranges.max[i]
                const span = Math.max(0, hi - lo)
                const ok = span > GOOD_SPAN
                return (
                  <li key={i} className="flex h-6 items-center gap-3">
                    <span className="num w-[52px] shrink-0 text-[12px]">
                      <span className="text-fg">{SENSOR_NAMES[i]}</span> <span className="text-fg-3">{SENSOR_PINS[i]}</span>
                    </span>
                    <div className="relative h-2 flex-1 rounded-[2px] bg-surface-2">
                      <div
                        className="absolute top-0 bottom-0 rounded-[2px] bg-fg-2"
                        style={{ left: `${(lo / 1023) * 100}%`, width: `${Math.max(0.5, (span / 1023) * 100)}%` }}
                      />
                    </div>
                    <span className="num w-[72px] shrink-0 text-right text-[12px] text-fg-2">
                      {lo}–{hi}
                    </span>
                    <span className="w-[44px] shrink-0 text-right">
                      <Badge tone={ok ? 'ok' : 'warn'}>{ok ? 'OK' : 'Bajo'}</Badge>
                    </span>
                  </li>
                )
              })}
            </ul>
          ) : (
            <p className="py-2 text-[13px] text-fg-2">
              {connected
                ? 'Pasa el sensor sobre la línea y sobre el fondo para medir el rango de cada canal.'
                : 'Conecta el carrito para medir el rango de cada canal.'}
            </p>
          )}
        </Panel>
      </div>

      <div className="flex min-h-0 flex-col gap-3">
        <Panel title="Prueba de motores" meta={<span className="text-[11px] text-fg-3">gira 1 s</span>} className="shrink-0">
          <div className="flex items-center gap-3">
            <label htmlFor="pwm-test" className="text-[13px] text-fg">
              PWM
            </label>
            <input
              id="pwm-test"
              type="range"
              className="slider flex-1"
              style={{ ['--fill' as string]: `${((pwm - 40) / 215) * 100}%` }}
              min={40}
              max={255}
              value={pwm}
              onChange={(e) => setPwm(Number(e.target.value))}
            />
            <span className="num w-[3ch] text-right text-[13px] text-fg">{pwm}</span>
          </div>
          <div className="mt-3 grid grid-cols-3 gap-2" role="group" aria-label="Dirección de la prueba">
            <Button
              disabled={motorOff}
              onClick={() => void actions.motorTest(pwm, 0)}
              icon={<IconWheelLeft />}
              title="Solo la rueda izquierda, hacia adelante"
            >
              Solo izq.
            </Button>
            <Button disabled={motorOff} onClick={() => void actions.motorTest(pwm, pwm)} icon={<IconArrowUp />}>
              Adelante
            </Button>
            <Button
              disabled={motorOff}
              onClick={() => void actions.motorTest(0, pwm)}
              icon={<IconWheelRight />}
              title="Solo la rueda derecha, hacia adelante"
            >
              Solo der.
            </Button>
            <Button disabled={motorOff} onClick={() => void actions.motorTest(-pwm, pwm)} icon={<IconRotateLeft />} title="Gira en su lugar a la izquierda">
              Izquierda
            </Button>
            <Button variant="danger" disabled={!connected} onClick={() => void actions.stop()} icon={<IconStop width={14} height={14} />}>
              Parar
            </Button>
            <Button disabled={motorOff} onClick={() => void actions.motorTest(pwm, -pwm)} icon={<IconRotateRight />} title="Gira en su lugar a la derecha">
              Derecha
            </Button>
            <Button className="col-start-2" disabled={motorOff} onClick={() => void actions.motorTest(-pwm, -pwm)} icon={<IconArrowDown />}>
              Atrás
            </Button>
          </div>
          {connected && running && <p className="mt-2 text-[12px] text-warn">Detén el carrito para probar los motores.</p>}
          <p className="mt-3 text-[12px] leading-relaxed text-fg-2">
            Con solo el USB los motores no giran: necesitan la LiPo y el switch en ON. Si una rueda gira al revés, intercambia{' '}
            <code className="font-mono text-fg">BIN1</code>/<code className="font-mono text-fg">BIN2</code> en{' '}
            <code className="font-mono text-fg">config.h</code>.
          </p>
        </Panel>

        <Panel title="Cable del sensor" meta={<span className="text-[11px] text-fg-3">de la placa al sensor</span>} body="flush" className="shrink-0">
          <table className="w-full table-fixed border-collapse text-[12px]">
            <thead>
              <tr className="h-8 border-b border-border text-left text-[11px] text-fg-2">
                <th className="w-[88px] pl-3 font-medium">Placa</th>
                <th className="font-medium">Hilo</th>
                <th className="w-[88px] pr-3 text-right font-medium">Sensor</th>
              </tr>
            </thead>
            <tbody>
              {CABLE.map(([pin, name, color, dest]) => (
                <tr key={pin} className="h-6 border-b border-border last:border-b-0">
                  <td className="num pl-3 text-fg">{pin}</td>
                  <td className="text-fg-2">
                    <span className="mr-2 inline-block h-2.5 w-4 rounded-[2px] border border-border-strong align-[-1px]" style={{ background: color }} />
                    {name}
                  </td>
                  <td className="num pr-3 text-right text-fg">{dest}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Panel>
      </div>
    </div>
  )
}

function Stat({ label, value, unit, badge }: { label: string; value: string; unit?: string; badge?: ReactNode }) {
  return (
    <div className="rounded-[4px] border border-border bg-surface-2 px-2.5 py-1.5">
      <dt className="text-[11px] text-fg-2">{label}</dt>
      <dd className="mt-0.5 flex items-center gap-2">
        <span className={`num text-[16px] leading-6 ${value === '—' ? 'text-fg-3' : 'text-fg'}`}>{value}</span>
        {unit && value !== '—' && <span className="text-[11px] text-fg-3">{unit}</span>}
        {badge && <span className="ml-auto">{badge}</span>}
      </dd>
    </div>
  )
}
