import { useEffect, useRef, useState } from 'react'
import { collectDiagnosticReport, copyText } from '../../lib/diagnostics'
import { Button } from '../layout/Button'

/**
 * "Copiar diagnóstico": copia al portapapeles lo técnico de los intentos de
 * conexión. El resultado se ve en el propio botón (dentro del diálogo los
 * avisos flotantes quedan detrás).
 */
export function CopyDiagnosticButton({
  remembered,
  size = 'sm',
  variant = 'ghost',
  className,
  compact = false,
}: {
  remembered?: readonly string[]
  size?: 'sm' | 'md'
  variant?: 'ghost' | 'secondary'
  className?: string
  /** En pantallas angostas dice solo "Diagnóstico" (barra de la consola) */
  compact?: boolean
}) {
  const [state, setState] = useState<'idle' | 'ok' | 'fail'>('idle')
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => () => void (timer.current && clearTimeout(timer.current)), [])

  async function copy() {
    const ok = await copyText(collectDiagnosticReport({ remembered }))
    setState(ok ? 'ok' : 'fail')
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => setState('idle'), 2500)
  }

  const text = state === 'ok' ? 'Diagnóstico copiado' : state === 'fail' ? 'No se pudo copiar' : 'Copiar diagnóstico'
  return (
    <Button
      size={size}
      variant={variant}
      onClick={() => void copy()}
      className={className}
      aria-live="polite"
      title="Copia los datos técnicos de la conexión para pegarlos en tu mensaje a quien te ayuda"
    >
      {compact ? (
        <>
          <span className="max-sm:hidden">{text}</span>
          <span className="sm:hidden">{state === 'ok' ? 'Copiado' : state === 'fail' ? 'Falló' : 'Diagnóstico'}</span>
        </>
      ) : (
        text
      )}
    </Button>
  )
}
