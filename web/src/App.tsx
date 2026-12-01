import { AnimatePresence, motion } from 'framer-motion'
import { useMemo } from 'react'
import { CalibrationView } from './components/calibration/CalibrationView'
import { SerialConsole } from './components/console/SerialConsole'
import { Dashboard } from './components/Dashboard'
import { Toasts } from './components/layout/Toasts'
import { TopBar } from './components/layout/TopBar'
import { CarScene } from './components/scene/CarScene'
import { SessionsView } from './components/sessions/SessionsView'
import { useHotkeys } from './hooks/useHotkeys'
import { actions, isConnected, markLap } from './lib/link'
import { startRecording, stopRecording } from './lib/sessions/recorder'
import { useAppStore } from './store/useAppStore'

export default function App() {
  const view = useAppStore((s) => s.view)

  const hotkeys = useMemo(
    () => ({
      Space: () => {
        if (isConnected()) void actions.stop()
      },
      l: () => markLap(),
      r: () => {
        const s = useAppStore.getState()
        if (s.status !== 'connected' || s.replay) return
        if (s.recording) void stopRecording()
        else startRecording()
      },
    }),
    [],
  )
  useHotkeys(hotkeys)

  return (
    <div className="relative flex h-full flex-col">
      <CarScene dimmed={view !== 'dashboard'} />
      <TopBar />
      <main className="relative z-10 min-h-0 flex-1">
        <AnimatePresence mode="wait">
          <motion.div
            key={view}
            className="h-full"
            initial={{ opacity: 0, y: 12, rotateX: 4 }}
            animate={{ opacity: 1, y: 0, rotateX: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.22 }}
            style={{ transformPerspective: 1400 }}
          >
            {view === 'dashboard' && <Dashboard />}
            {view === 'sessions' && <SessionsView />}
            {view === 'calibration' && <CalibrationView />}
            {view === 'console' && <SerialConsole />}
          </motion.div>
        </AnimatePresence>
      </main>
      <Toasts />
    </div>
  )
}
