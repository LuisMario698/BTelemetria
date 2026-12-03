import { MotionConfig, motion } from 'framer-motion'
import { useMemo } from 'react'
import { SensorsView } from './components/calibration/SensorsView'
import { SerialConsole } from './components/console/SerialConsole'
import { Dashboard } from './components/Dashboard'
import { Toasts } from './components/layout/Toasts'
import { TopBar } from './components/layout/TopBar'
import { UpdateBanner } from './components/layout/UpdateBanner'
import { SessionsView } from './components/sessions/SessionsView'
import { useHotkeys } from './hooks/useHotkeys'
import { actions, isConnected, markLap } from './lib/link'
import { startRecording, stopRecording } from './lib/sessions/recorder'
import { useAppStore } from './store/useAppStore'

export default function App() {
  const view = useAppStore((s) => s.view)

  const hotkeys = useMemo(
    () => ({
      // Paro de emergencia: tiene prioridad sobre el botón enfocado mientras hay conexión
      Space: () => {
        if (!isConnected()) return false
        void actions.stop()
      },
      l: () => {
        if (useAppStore.getState().replay) return false
        markLap()
      },
      r: () => {
        const s = useAppStore.getState()
        if (s.status !== 'connected' || s.replay) return false
        if (s.recording) void stopRecording()
        else startRecording()
      },
    }),
    [],
  )
  useHotkeys(hotkeys)

  return (
    <MotionConfig reducedMotion="user">
      <div className="flex h-full flex-col bg-bg text-fg">
        <TopBar />
        <main className="scroll-thin min-h-0 flex-1 overflow-x-hidden overflow-y-auto">
          <motion.div
            key={view}
            className="h-full"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.15, ease: 'easeOut' }}
          >
            {view === 'dashboard' && <Dashboard />}
            {view === 'sessions' && <SessionsView />}
            {view === 'calibration' && <SensorsView />}
            {view === 'console' && <SerialConsole />}
          </motion.div>
        </main>
        <Toasts />
        <UpdateBanner />
      </div>
    </MotionConfig>
  )
}
