import { useEffect } from 'react'

const NON_TEXT_INPUTS = new Set(['range', 'checkbox', 'radio', 'button', 'submit', 'reset', 'color', 'file'])

/**
 * Atajos de teclado globales (se ignoran mientras se escribe en un input).
 * Si el manejador devuelve false, la tecla sigue su comportamiento normal
 * (p. ej. Espacio activa el botón enfocado cuando no hay carrito conectado).
 */
export function useHotkeys(map: Record<string, (e: KeyboardEvent) => boolean | void>) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null
      // Solo se ignoran los campos donde se escribe texto: con un deslizador
      // enfocado (p. ej. tras mover Kp) Espacio debe seguir deteniendo el carrito
      const typing =
        !!el &&
        ((el.tagName === 'INPUT' && !NON_TEXT_INPUTS.has((el as HTMLInputElement).type)) ||
          el.tagName === 'TEXTAREA' ||
          el.tagName === 'SELECT' ||
          el.isContentEditable)
      if (typing) return
      if (e.ctrlKey || e.metaKey || e.altKey) return
      const fn = map[e.code] ?? map[e.key.toLowerCase()]
      if (fn && fn(e) !== false) e.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [map])
}
