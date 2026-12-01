import { useId, useState } from 'react'
import { Tip, InfoTip } from '../layout/Tooltip'

interface Props {
  label: string
  /** Unidad corta (PWM, pos., Hz…) */
  unit?: string
  help?: string
  /** Nombre en el código del firmware (se muestra en la ayuda) */
  code?: string
  /** Valor mostrado; undefined = sin dato ("—") */
  value: number | undefined
  /** Valor que tiene el carrito (para marcar cambios sin enviar) */
  carValue: number | undefined
  min: number
  max: number
  step: number
  decimals: number
  pending: boolean
  /** Solo lectura (sin conexión o en reproducción) */
  disabled?: boolean
  onChange: (v: number) => void
  onCommit: (v: number) => void
}

/** Fila de un ajuste: nombre, unidad, ayuda en tooltip, campo numérico y deslizador. */
export function ParamSlider({ label, unit, help, code, value, carValue, min, max, step, decimals, pending, disabled, onChange, onCommit }: Props) {
  const id = useId()
  const fmt = (v: number | undefined) => (v === undefined ? '—' : v.toFixed(decimals))
  const [text, setText] = useState(fmt(value))
  // Cuando cambia el valor desde fuera (deslizador, carrito, preset) se reescribe el campo
  const [shownFor, setShownFor] = useState<[number | undefined, number]>([value, decimals])
  if (shownFor[0] !== value || shownFor[1] !== decimals) {
    setShownFor([value, decimals])
    setText(fmt(value))
  }
  const dirty = value !== undefined && carValue !== undefined && Math.abs(carValue - value) > step / 2
  const empty = value === undefined
  const fill = empty ? 0 : ((Math.min(max, Math.max(min, value)) - min) / (max - min)) * 100

  const commitText = () => {
    if (value === undefined) return
    const v = Number(text.replace(',', '.'))
    if (Number.isFinite(v)) {
      const c = Math.min(max, Math.max(min, v))
      onChange(c)
      onCommit(c)
      setText(c.toFixed(decimals))
    } else setText(fmt(value))
  }

  return (
    <div className="py-2">
      <div className="flex h-7 items-center gap-1.5">
        <label htmlFor={id} className={`text-[13px] ${disabled ? 'text-fg-2' : 'text-fg'}`}>
          {label}
        </label>
        {unit && <span className="text-[11px] text-fg-3">{unit}</span>}
        {help && (
          <InfoTip
            label={label}
            description={help}
            text={
              <>
                {help}
                {code && <span className="mt-1 block font-mono text-[11px] text-fg-3">{code}</span>}
              </>
            }
          />
        )}
        <span className="ml-auto flex items-center gap-2">
          {pending ? (
            <span className="h-2 w-2 rounded-full bg-accent" role="img" aria-label="Enviando" />
          ) : dirty ? (
            <Tip content={`Sin enviar. En el carrito: ${carValue!.toFixed(decimals)}`}>
              <span className="h-2 w-2 rounded-full bg-warn" role="img" aria-label={`Cambio sin enviar; en el carrito ${carValue!.toFixed(decimals)}`} tabIndex={0} />
            </Tip>
          ) : null}
          <input
            id={id}
            className={`num h-7 w-[76px] rounded-[4px] border bg-surface-2 px-2 text-right text-[12px] transition-colors hover:border-border-strong disabled:cursor-not-allowed disabled:hover:border-border ${
              dirty ? 'border-warn/60 text-warn' : 'border-border text-fg'
            } ${disabled ? 'text-fg-2' : ''} ${empty ? 'text-fg-3' : ''}`}
            value={text}
            disabled={disabled}
            onChange={(e) => setText(e.target.value)}
            onBlur={commitText}
            onKeyDown={(e) => {
              if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
              if (e.key === 'Escape') setText(fmt(value))
            }}
            inputMode="decimal"
            autoComplete="off"
            spellCheck={false}
          />
        </span>
      </div>
      <input
        type="range"
        className="slider mt-1.5 w-full"
        style={{ ['--fill' as string]: `${fill}%` }}
        data-empty={empty}
        min={min}
        max={max}
        step={step}
        value={value ?? min}
        disabled={disabled}
        onChange={(e) => onChange(Number(e.target.value))}
        onPointerUp={(e) => onCommit(Number((e.target as HTMLInputElement).value))}
        onKeyUp={(e) => {
          if (e.key.startsWith('Arrow') || e.key === 'Home' || e.key === 'End' || e.key.startsWith('Page'))
            onCommit(Number((e.target as HTMLInputElement).value))
        }}
        aria-label={`${label}, deslizador`}
        aria-valuetext={value === undefined ? 'sin dato' : `${value.toFixed(decimals)}${unit ? ` ${unit}` : ''}`}
      />
    </div>
  )
}
