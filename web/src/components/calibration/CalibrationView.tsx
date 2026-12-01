import { useState } from 'react'
import { useTelemetry } from '../../hooks/useTelemetry'
import { actions, send } from '../../lib/link'
import { cmd } from '../../lib/protocol/commands'
import { SENSOR_COUNT } from '../../lib/protocol/frames'
import { useAppStore } from '../../store/useAppStore'
import { Button } from '../layout/Button'
import { IconRefresh, IconSave, IconTarget } from '../layout/Icons'
import { TiltCard } from '../layout/TiltCard'
import { SensorBar } from '../telemetry/SensorBar'

export function CalibrationView() {
  const connected = useAppStore((s) => s.status === 'connected')
  const calib = useAppStore((s) => s.calib)
  const state = useAppStore((s) => s.carState)
  const t = useTelemetry(20)
  const [pwm, setPwm] = useState(120)
  const running = state === 'RUN' || state === 'LOST'

  return (
    <div className="grid h-full min-h-0 grid-cols-[1.2fr_1fr] gap-3 overflow-y-auto p-3">
      <div className="flex flex-col gap-3">
        <TiltCard title="Calibración de sensores" subtitle="Guarda el mínimo y máximo crudo de cada sensor" accent="tele" tilt={2}>
          <ol className="mb-4 list-decimal space-y-1 pl-5 text-[13px] text-ink-300">
            <li>Coloca el carrito con la regleta sobre la pista.</li>
            <li>
              Pulsa <b className="text-ink-100">Calibrar</b> (o el botón D12 del carrito) y durante ~3 s desliza la regleta de lado a lado
              sobre la línea y el fondo.
            </li>
            <li>Revisa abajo que cada sensor tenga un rango amplio (máx − mín &gt; 300).</li>
            <li>
              Guarda en <b className="text-ink-100">EEPROM</b> para no repetirlo al reiniciar.
            </li>
          </ol>
          <div className="flex flex-wrap gap-2">
            <Button variant="primary" disabled={!connected || running} onClick={() => void actions.calibrate()} icon={<IconTarget width={14} />}>
              {state === 'CALIB' ? 'Calibrando…' : 'Calibrar'}
            </Button>
            <Button disabled={!connected} onClick={() => void send(cmd.getCalibration())} icon={<IconRefresh width={14} />}>
              Leer calibración
            </Button>
            <Button disabled={!connected} onClick={() => void actions.save()} icon={<IconSave width={14} />}>
              Guardar en EEPROM
            </Button>
          </div>
        </TiltCard>

        <TiltCard title="Lectura en vivo" subtitle="Si la línea aparece invertida, cambia INVERT_READINGS en config.h" tilt={2}>
          <SensorBar height={150} />
        </TiltCard>
      </div>

      <div className="flex flex-col gap-3">
        <TiltCard title="Rangos crudos (ADC 0–1023)" tilt={2}>
          {calib ? (
            <div className="space-y-2">
              {Array.from({ length: SENSOR_COUNT }, (_, i) => {
                const lo = calib.min[i]
                const hi = calib.max[i]
                const span = hi - lo
                const ok = span > 300
                return (
                  <div key={i} className="flex items-center gap-3">
                    <span className="num w-6 text-xs text-ink-400">S{i}</span>
                    <div className="relative h-3 flex-1 rounded-full bg-white/[0.05]">
                      <div
                        className={`absolute top-0 bottom-0 rounded-full ${ok ? 'bg-tele/70' : 'bg-warn/70'}`}
                        style={{ left: `${(lo / 1023) * 100}%`, width: `${(Math.max(0, span) / 1023) * 100}%` }}
                      />
                    </div>
                    <span className="num w-24 text-right text-[11px] text-ink-300">
                      {lo}–{hi}
                    </span>
                    <span className={`w-12 text-right text-[11px] ${ok ? 'text-ok' : 'text-warn'}`}>{ok ? 'OK' : 'bajo'}</span>
                  </div>
                )
              })}
            </div>
          ) : (
            <p className="text-sm text-ink-400">Sin datos de calibración. Conéctate y pulsa “Leer calibración”.</p>
          )}
          {t && (
            <p className="num mt-3 text-[11px] text-ink-400">
              pos {t.pos} · err {t.err}
            </p>
          )}
        </TiltCard>

        <TiltCard title="Prueba de motores" subtitle="Gira 1 segundo · úsalo para revisar el cableado del TB6612" accent="pcb" tilt={2}>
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
            <Button variant="danger" disabled={!connected} onClick={() => void actions.motorTest(0, 0)}>
              Parar
            </Button>
            <Button disabled={!connected || running} onClick={() => void actions.motorTest(pwm, -pwm)}>
              Derecha ↻
            </Button>
            <Button size="sm" variant="ghost" disabled={!connected || running} onClick={() => void actions.motorTest(pwm, 0)}>
              Solo L
            </Button>
            <Button disabled={!connected || running} onClick={() => void actions.motorTest(-pwm, -pwm)}>
              ↓ Atrás
            </Button>
            <Button size="sm" variant="ghost" disabled={!connected || running} onClick={() => void actions.motorTest(0, pwm)}>
              Solo R
            </Button>
          </div>
          <p className="mt-3 text-[11px] leading-snug text-ink-400">
            Si un motor gira al revés, cambia <code className="text-ink-300">INVERT_LEFT</code> o{' '}
            <code className="text-ink-300">INVERT_RIGHT</code> en <code className="text-ink-300">config.h</code>.
          </p>
        </TiltCard>
      </div>
    </div>
  )
}
