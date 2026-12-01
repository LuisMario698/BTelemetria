import { ControlPanel } from './pid/ControlPanel'
import { PidPanel } from './pid/PidPanel'
import { LapTimer } from './sessions/LapTimer'
import { ReplayControls } from './sessions/ReplayControls'
import { TiltCard } from './layout/TiltCard'
import { LinePositionGauge } from './telemetry/LinePositionGauge'
import { LiveChart } from './telemetry/LiveChart'
import { MotorBars } from './telemetry/MotorBars'
import { SensorBar } from './telemetry/SensorBar'
import { StatsStrip } from './telemetry/StatsStrip'

/** El centro queda libre para ver la escena 3D que está detrás. */
export function Dashboard() {
  return (
    <div className="pointer-events-none grid h-full min-h-0 grid-cols-[300px_1fr_330px] grid-rows-[1fr_auto] gap-3 p-3 max-xl:grid-cols-[270px_1fr_300px]">
      <div className="scroll-thin pointer-events-auto flex min-h-0 flex-col gap-3 overflow-y-auto">
        <TiltCard title="Regleta de sensores" subtitle="Lecturas calibradas 0–1000" accent="tele">
          <SensorBar />
        </TiltCard>
        <TiltCard title="Posición">
          <LinePositionGauge />
        </TiltCard>
        <TiltCard title="Motores">
          <MotorBars />
        </TiltCard>
      </div>

      <div className="flex min-h-0 flex-col items-center justify-between py-1">
        <StatsStrip />
        <ReplayControls />
      </div>

      <div className="scroll-thin pointer-events-auto flex min-h-0 flex-col gap-3 overflow-y-auto">
        <ControlPanel />
        <PidPanel />
        <LapTimer />
      </div>

      <div className="pointer-events-auto col-span-3 grid grid-cols-2 gap-3">
        <TiltCard title="Error y salida PID" subtitle="Últimos 10 s" tilt={2}>
          <LiveChart
            series={[
              { key: 'err', label: 'Error', color: '#22d3ee' },
              { key: 'pid', label: 'PID', color: '#e0b25a' },
            ]}
            height={150}
          />
        </TiltCard>
        <TiltCard title="PWM de motores" subtitle="Últimos 10 s" tilt={2}>
          <LiveChart
            series={[
              { key: 'pwmL', label: 'Motor L', color: '#7ee8fa' },
              { key: 'pwmR', label: 'Motor R', color: '#ff6b5e' },
            ]}
            range={[-260, 260]}
            height={150}
          />
        </TiltCard>
      </div>
    </div>
  )
}
