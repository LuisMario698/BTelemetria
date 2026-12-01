import { useEffect, useState } from 'react'

interface Props {
  label: string
  hint?: string
  help?: string
  value: number
  carValue: number | undefined
  min: number
  max: number
  step: number
  decimals: number
  pending: boolean
  disabled?: boolean
  onChange: (v: number) => void
  onCommit: (v: number) => void
}

export function ParamSlider({ label, hint, help, value, carValue, min, max, step, decimals, pending, disabled, onChange, onCommit }: Props) {
  const [text, setText] = useState(value.toFixed(decimals))
  useEffect(() => setText(value.toFixed(decimals)), [value, decimals])
  const dirty = carValue !== undefined && Math.abs(carValue - value) > step / 2
  const fill = ((Math.min(max, Math.max(min, value)) - min) / (max - min)) * 100

  const commitText = () => {
    const v = Number(text.replace(',', '.'))
    if (Number.isFinite(v)) {
      onChange(v)
      onCommit(v)
    } else setText(value.toFixed(decimals))
  }

  return (
    <div className={disabled ? 'opacity-50' : ''} title={help}>
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <div className="flex items-baseline gap-2">
          <span className="text-[13px] font-semibold">{label}</span>
          {hint && <span className="num text-[10px] text-ink-400">{hint}</span>}
        </div>
        <div className="flex items-center gap-1.5">
          {pending && <span className="h-1.5 w-1.5 animate-ping rounded-full bg-tele" title="Enviando…" />}
          {dirty && !pending && <span className="h-1.5 w-1.5 rounded-full bg-warn" title="Cambio sin enviar" />}
          <input
            className={`num h-7 w-20 rounded-md border bg-black/30 px-2 text-right text-xs outline-none focus:border-tele/60 ${
              dirty ? 'border-warn/50 text-warn' : 'border-white/10'
            }`}
            value={text}
            disabled={disabled}
            onChange={(e) => setText(e.target.value)}
            onBlur={commitText}
            onKeyDown={(e) => {
              if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
              if (e.key === 'Escape') setText(value.toFixed(decimals))
            }}
            inputMode="decimal"
            aria-label={label}
          />
        </div>
      </div>
      <input
        type="range"
        className="slider w-full"
        style={{ ['--fill' as string]: `${fill}%` }}
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(Number(e.target.value))}
        onPointerUp={(e) => onCommit(Number((e.target as HTMLInputElement).value))}
        onKeyUp={(e) => onCommit(Number((e.target as HTMLInputElement).value))}
        aria-label={`${label} (deslizador)`}
      />
      {help && <p className="mt-1 text-[10.5px] leading-snug text-ink-400">{help}</p>}
      {carValue !== undefined && dirty && (
        <div className="num mt-0.5 text-right text-[10px] text-ink-400">carrito: {carValue.toFixed(decimals)}</div>
      )}
    </div>
  )
}
