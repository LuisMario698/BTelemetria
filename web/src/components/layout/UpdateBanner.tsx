import { useEffect, useState } from 'react'
import { Button } from './Button'

const ASSET_RE = /assets\/index-[\w-]+\.js/

/** Nombre del paquete principal que cargó esta pestaña */
function currentAsset(): string | null {
  for (const s of Array.from(document.querySelectorAll<HTMLScriptElement>('script[type="module"][src]'))) {
    const m = ASSET_RE.exec(s.getAttribute('src') ?? '')
    if (m) return m[0]
  }
  return null
}

/**
 * Avisa cuando se publicó una versión nueva de la página (el index.html del
 * servidor apunta a otro paquete). Revisa al volver a la pestaña y cada minuto.
 */
export function UpdateBanner() {
  const [stale, setStale] = useState(false)

  useEffect(() => {
    if (import.meta.env.DEV) return
    const mine = currentAsset()
    if (!mine) return
    let stopped = false
    const check = async () => {
      if (stopped || document.visibilityState === 'hidden') return
      try {
        const res = await fetch(`${location.origin}/`, { cache: 'no-store' })
        const latest = ASSET_RE.exec(await res.text())?.[0]
        if (!stopped && latest && latest !== mine) setStale(true)
      } catch {
        /* sin red: se revisa después */
      }
    }
    void check()
    const timer = setInterval(() => void check(), 60_000)
    const onVisible = () => void check()
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('focus', onVisible)
    return () => {
      stopped = true
      clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('focus', onVisible)
    }
  }, [])

  if (!stale) return null
  return (
    <div
      role="status"
      className="fixed top-12 left-1/2 z-50 flex max-w-[calc(100vw-32px)] -translate-x-1/2 items-center gap-3 rounded-md border border-border-strong bg-surface-2 py-2 pr-2 pl-3 text-[13px] text-fg"
    >
      <span>Hay una versión nueva de la página.</span>
      <Button size="sm" variant="primary" filled onClick={() => location.reload()}>
        Recargar
      </Button>
    </div>
  )
}
