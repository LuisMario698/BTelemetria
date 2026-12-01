import { useEffect, useRef, useState } from 'react'
import { useTelemetry } from '../../hooks/useTelemetry'
import { actions } from '../../lib/link'
import { RUNNING_STATES, SENSOR_COUNT, SENSOR_NAMES, SENSOR_PINS } from '../../lib/protocol/frames'
import { telemetry } from '../../lib/telemetry/telemetryStore'
import { useAppStore } from '../../store/useAppStore'
import { Button } from '../layout/Button'
import { IconRefresh } from '../layout/Icons'
import { TiltCard } from '../layout/TiltCard'
import { SensorBar } from '../telemetry/SensorBar'

/** Cable plano de la placa al sensor (de la ficha del carrito). */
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

/** Mínimo y máximo visto por cada sensor desde el último reinicio. */
function useSensorRanges() {
  const ranges = useRef({ min: new Array(SENSOR_COUNT).fill(1023), max: new Array(SENSOR_COUNT).fill(0) })
  const [, setTick] = useState(0)
  useEffect(
    () =>
      telemetry.subscribe((s) => {
        const r = ranges.current
        s.sensors.forEach((v, i) => {
          if (v < r.min[i]) r.min[i] = v
          if (v > r.max[i]) r.max[i] = v
        })
      }),
    [],
  )
  const reset = () => {
    ranges.current = { min: new Array(SENSOR_COUNT).fill(1023), max: new Array(SENSOR_COUNT).fill(0) }
    setTick((t) => t + 1)
  }
  return { ranges, reset }
}

export function SensorsView() {
  const connected = useAppStore((s) => s.status === 'connected')
  const state = useAppStore((s) => s.carState)
  const params = useAppStore((s) => s.params)
  const t = useTelemetry(15)
  const { ranges: rangesRef, reset } = useSensorRanges()
  const [pwm, setPwm] = useState(120)
  const running = RUNNING_STATES.includes(state)
  const ranges = rangesRef.current
  const seen = ranges.max.some((m) => m > 0)
  const contrasteMin = params?.contraste ?? 150

  return (
    <div className="scroll-thin grid h-full min-h-0 grid-cols-[1.2fr_1fr] gap-3 overflow-y-auto p-3">
      <div className="flex flex-col gap-3">
        <TiltCard title="Lectura en vivo" subtitle="ADC crudo 0–1023 · la v21 no necesita calibración: aprende el blanco sola" accent="tele" tilt={2}>
          <SensorBar height={170} />
          <div className="mt-3 grid grid-cols-3 gap-2 text-xs">
            <Info label="Contraste ahora" value={t ? String(t.contrast) : '—'} ok={t ? t.contrast > contrasteMin : undefined} />
            <Info label="Contraste mín. (ajuste)" value={String(contrasteMin)} />
            <Info label="Posición" value={t ? String(t.pos) : '—'} />
          </div>
          <p className="mt-3 text-[12px] leading-relaxed text-ink-400">
            Si el contraste se queda por debajo del mínimo, la v21 dice “no veo la línea”. Pon el sensor a{' '}
            <b className="text-ink-100">3–5 mm del piso</b>: más alto ve todo gris. Si todos marcan ~400 sin importar el color, revisa
            que el cable azul de VCC llegue a 5V.
          </p>
        </TiltCard>

        <TiltCard
          title="Rango de cada sensor"
          subtitle="Pasa el sensor sobre la línea y el fondo · muestra qué tan bien distingue cada uno"
          tilt={2}
          actions={
            <Button size="sm" variant="ghost" onClick={reset} icon={<IconRefresh width={13} />}>
              Reiniciar
            </Button>
          }
        >
          {seen ? (
            <div className="space-y-2">
              {Array.from({ length: SENSOR_COUNT }, (_, i) => {
                const lo = ranges.min[i]
                const hi = ranges.max[i]
                const span = Math.max(0, hi - lo)
                const ok = span > 300
                return (
                  <div key={i} className="flex items-center gap-3">
                    <span className="num w-14 text-xs text-ink-400">
                      {SENSOR_NAMES[i]} <span className="text-ink-600">{SENSOR_PINS[i]}</span>
                    </span>
                    <div className="relative h-3 flex-1 rounded-full bg-white/[0.05]">
                      <div
                        className={`absolute top-0 bottom-0 rounded-full ${ok ? 'bg-tele/70' : 'bg-warn/70'}`}
                        style={{ left: `${(lo / 1023) * 100}%`, width: `${(span / 1023) * 100}%` }}
                      />
                    </div>
                    <span className="num w-20 text-right text-[11px] text-ink-300">
                      {lo}–{hi}
                    </span>
                    <span className={`w-10 text-right text-[11px] ${ok ? 'text-ok' : 'text-warn'}`}>{ok ? 'OK' : 'bajo'}</span>
                  </div>
                )
              })}
            </div>
          ) : (
            <p className="text-sm text-ink-400">Conéctate para empezar a medir.</p>
          )}
        </TiltCard>
      </div>

      <div className="flex flex-col gap-3">
        <TiltCard title="Prueba de motores" subtitle="Gira 1 segundo · requiere la batería y el switch en ON" accent="pcb" tilt={0}>
          <div className="mb-3 flex items-center gap-3">
            <span className="label">PWM</span>
            <input
              type="range"
              className="slider flex-1"
              style={{ ['--fill' as string]: `${((pwm - 40) / 215) * 100}%` }}
              min={40}
              max={255}
              value={pwm}
              onChange={(e) => setPwm(Number(e.target.value))}
              aria-label="PWM de prueba"
            />
            <span className="num w-8 text-right text-sm">{pwm}</span>
          </div>
          <div className="grid grid-cols-3 gap-2">
            <span />
            <Button disabled={!connected || running} onClick={() => void actions.motorTest(pwm, pwm)}>
              ↑ Adelante
            </Button>
            <span />
            <Button disabled={!connected || running} onClick={() => void actions.motorTest(-pwm, pwm)}>
              ↺ Izquierda
            </Button>
            <Button variant="danger" disabled={!connected} onClick={() => void actions.stop()}>
              Parar
            </Button>
            <Button disabled={!connected || running} onClick={() => void actions.motorTest(pwm, -pwm)}>
              Derecha ↻
            </Button>
            <Button size="sm" variant="ghost" disabled={!connected || running} onClick={() => void actions.motorTest(pwm, 0)}>
              Solo izq
            </Button>
            <Button disabled={!connected || running} onClick={() => void actions.motorTest(-pwm, -pwm)}>
              ↓ Atrás
            </Button>
            <Button size="sm" variant="ghost" disabled={!connected || running} onClick={() => void actions.motorTest(0, pwm)}>
              Solo der
            </Button>
          </div>
          <p className="mt-3 text-[11px] leading-snug text-ink-400">
            Con solo el USB los motores no se mueven: su fuerza (VM) viene de la LiPo. Si el motor derecho gira al revés, intercambia{' '}
            <code className="text-ink-300">BIN1</code>/<code className="text-ink-300">BIN2</code> en <code className="text-ink-300">config.h</code>.
          </p>
        </TiltCard>

        <TiltCard title="Cable del sensor" subtitle="De la placa hacia el sensor (el cable no va derecho)" tilt={2}>
          <table className="w-full text-xs">
            <thead>
              <tr className="text-left text-ink-400">
                <th className="py-1 font-medium">Placa</th>
                <th className="font-medium">Cable</th>
                <th className="font-medium">Sensor</th>
              </tr>
            </thead>
            <tbody>
              {CABLE.map(([pin, name, color, dest]) => (
                <tr key={pin} className="border-t border-white/5">
                  <td className="num py-1">{pin}</td>
                  <td>
                    <span className="mr-2 inline-block h-2.5 w-5 rounded-sm border border-white/30 align-middle" style={{ background: color }} />
                    {name}
                  </td>
                  <td className="num">{dest}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </TiltCard>
      </div>
    </div>
  )
}

function Info({ label, value, ok }: { label: string; value: string; ok?: boolean }) {
  return (
    <div className="rounded-lg bg-black/25 px-2.5 py-1.5">
      <div className="text-[9px] tracking-wider text-ink-400 uppercase">{label}</div>
      <div className={`num text-sm ${ok === undefined ? 'text-ink-100' : ok ? 'text-ok' : 'text-warn'}`}>{value}</div>
    </div>
  )
}
