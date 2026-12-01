import { liveQuery } from 'dexie'
import { useEffect, useMemo, useRef, useState } from 'react'
import type uPlot from 'uplot'
import { fmtMs } from '../../lib/format'
import { downloadText, safeFileName, samplesToCsv } from '../../lib/sessions/csv'
import { computeStats, db, deleteSession, loadSamples, saveSession, type SessionMeta } from '../../lib/sessions/db'
import { autoSessionName } from '../../lib/sessions/recorder'
import { startReplay } from '../../lib/sessions/replay'
import type { Sample } from '../../lib/telemetry/telemetryStore'
import { useAppStore } from '../../store/useAppStore'
import { Button } from '../layout/Button'
import { ConfirmDialog } from '../layout/ConfirmDialog'
import { Kbd } from '../layout/Controls'
import { IconDownload, IconEdit, IconPlay, IconTrash, IconUpload } from '../layout/Icons'
import { Menu } from '../layout/Menu'
import { Panel } from '../layout/Panel'
import { Tip } from '../layout/Tooltip'
import { fmtNum } from '../telemetry/chartKit'
import { COMPARE_COLORS } from '../telemetry/palette'
import { ChartLegend, StaticChart } from '../telemetry/StaticChart'

const TAGS = ['A', 'B'] as const
const MAX_COMPARE = 2
const PWM_RANGE: [number, number] = [0, 255]

const SOURCE_LABEL: Record<string, string> = {
  simulator: 'Simulador',
  bluetooth: 'Bluetooth',
  ble: 'Bluetooth LE',
  serial: 'Puerto serie',
}

const dateFmt = new Intl.DateTimeFormat('es-MX', { dateStyle: 'short', timeStyle: 'short' })

/** Subtítulo de una fila: si el nombre ya es la fecha (automático), no se repite */
function sessionSubtitle(m: SessionMeta) {
  const source = SOURCE_LABEL[m.source] ?? m.source
  const laps = m.laps?.length ? ` · ${m.laps.length === 1 ? '1 vuelta' : `${m.laps.length} vueltas`}` : ''
  return m.name === autoSessionName(m.createdAt) ? `${source}${laps}` : `${dateFmt.format(m.createdAt)} · ${source}${laps}`
}

/** Error de formato del archivo importado (mensaje ya en español para el aviso) */
class ImportFormatError extends Error {}

/** El JSON importado puede venir de cualquier lado: se revisa antes de guardarlo */
function parseSessionFile(text: string): { meta: SessionMeta; samples: Sample[] } {
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch {
    throw new ImportFormatError('El archivo no es JSON válido.')
  }
  const d = data as { format?: unknown; meta?: unknown; samples?: unknown } | null
  if (!d || d.format !== 'btelemetria-session') throw new ImportFormatError('No es una sesión exportada de BTelemetría.')
  if (!d.meta || typeof d.meta !== 'object') throw new ImportFormatError('Faltan los datos de la sesión (meta).')
  if (!Array.isArray(d.samples) || d.samples.length === 0) throw new ImportFormatError('La sesión no trae muestras de telemetría.')
  const meta = d.meta as Partial<SessionMeta>
  if (typeof meta.name !== 'string' || typeof meta.createdAt !== 'number') throw new ImportFormatError('Faltan el nombre o la fecha de la sesión.')
  const samples = d.samples as Sample[]
  if (!samples.every((s) => s && typeof s.t === 'number' && Array.isArray(s.sensors))) {
    throw new ImportFormatError('Las muestras de telemetría no tienen el formato esperado.')
  }
  return { meta: meta as SessionMeta, samples }
}

export function SessionsView() {
  const [sessions, setSessions] = useState<SessionMeta[]>([])
  const [loaded, setLoaded] = useState(false)
  const [selected, setSelected] = useState<number[]>([])
  const [compare, setCompare] = useState<{ meta: SessionMeta; samples: Sample[] }[]>([])
  const [renaming, setRenaming] = useState<number | null>(null)
  const [toDelete, setToDelete] = useState<SessionMeta | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const toast = useAppStore((s) => s.toast)
  const connected = useAppStore((s) => s.status === 'connected')

  useEffect(() => {
    const sub = liveQuery(() => db.sessions.orderBy('createdAt').reverse().toArray()).subscribe({
      next: (list) => {
        setSessions(list)
        setLoaded(true)
      },
      error: (e) => toast('error', `No se pudo leer el historial del navegador: ${String(e)}`),
    })
    return () => sub.unsubscribe()
  }, [toast])

  useEffect(() => {
    let cancelled = false
    Promise.all(selected.map(async (id) => ({ meta: sessions.find((s) => s.id === id)!, samples: await loadSamples(id) }))).then((r) => {
      if (!cancelled) setCompare(r.filter((x) => x.meta))
    })
    return () => {
      cancelled = true
    }
  }, [selected, sessions])

  const toggle = (id: number) =>
    setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : s.length >= MAX_COMPARE ? s : [...s, id]))

  const exportCsv = async (m: SessionMeta) => {
    downloadText(safeFileName(m, 'csv'), samplesToCsv(await loadSamples(m.id!)), 'text/csv')
  }
  const exportJson = async (m: SessionMeta) => {
    const samples = await loadSamples(m.id!)
    downloadText(safeFileName(m, 'json'), JSON.stringify({ format: 'btelemetria-session', version: 1, meta: m, samples }), 'application/json')
  }
  const rename = async (m: SessionMeta, name: string) => {
    setRenaming(null)
    const n = name.trim()
    if (n && n !== m.name) await db.sessions.update(m.id!, { name: n })
  }
  const remove = async (m: SessionMeta) => {
    setToDelete(null)
    await deleteSession(m.id!)
    setSelected((s) => s.filter((x) => x !== m.id))
    toast('success', `Se borró "${m.name}"`)
  }
  const importJson = async (file: File) => {
    try {
      const { meta: raw, samples } = parseSessionFile(await file.text())
      const { id: _drop, ...meta } = raw
      void _drop
      const laps = Array.isArray(meta.laps) ? meta.laps : []
      await saveSession(
        {
          ...meta,
          name: `${meta.name} (importada)`,
          durationS: samples[samples.length - 1].t,
          frameCount: samples.length,
          source: meta.source ?? 'desconocido',
          params: meta.params ?? null,
          laps,
          stats: computeStats(samples, laps),
        },
        samples,
      )
      toast('success', 'Sesión importada')
    } catch (e) {
      toast('error', `No se pudo importar. ${e instanceof ImportFormatError ? e.message : 'El navegador no pudo guardar la sesión.'}`)
    }
  }

  const chart = useMemo(() => buildCompare(compare), [compare])
  const count = sessions.length
  const full = selected.length >= MAX_COMPARE

  return (
    <div className="grid h-full min-h-[560px] grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-3 p-3 max-md:h-auto max-md:grid-cols-1 max-md:[&>section]:min-h-[420px]">
      <Panel
        title="Carreras grabadas"
        meta={loaded ? `${count} ${count === 1 ? 'sesión' : 'sesiones'} en este navegador` : undefined}
        body="flush"
        actions={
          <>
            <input
              ref={fileInput}
              type="file"
              accept="application/json,.json"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0]
                if (f) void importJson(f)
                e.target.value = ''
              }}
            />
            <Button size="sm" onClick={() => fileInput.current?.click()} icon={<IconUpload width={14} height={14} />}>
              Importar
            </Button>
          </>
        }
      >
        {loaded && count === 0 ? (
          <div className="grid h-full place-items-center p-6 text-center">
            <div className="max-w-[320px]">
              <p className="text-[14px] font-medium text-fg">Aún no hay carreras grabadas</p>
              <p className="mt-1 text-[13px] text-fg-2">
                Conecta el carrito y pulsa <span className="font-medium text-fg">Grabar</span> en la barra superior, o la tecla <Kbd>R</Kbd>.
                También puedes importar un archivo JSON.
              </p>
            </div>
          </div>
        ) : (
          <div className="scroll-thin h-full overflow-y-auto">
            <table className="w-full table-fixed border-collapse text-[12px]">
              <colgroup>
                <col className="w-10" />
                <col />
                <col className="w-[64px]" />
                <col className="w-[72px]" />
                <col className="w-[92px]" />
                <col className="w-[84px]" />
                <col className="w-[72px]" />
              </colgroup>
              <thead className="sticky top-0 z-10 bg-surface">
                <tr className="h-8 border-b border-border text-left text-[11px] text-fg-2">
                  <th className="pl-3 font-medium">
                    <span className="sr-only">Comparar</span>
                  </th>
                  <th className="font-medium">Sesión</th>
                  <th className="pr-3 text-right font-medium">Duración</th>
                  <th className="pr-3 text-right font-medium">
                    <Tip content="Promedio del error absoluto de línea (pos.). Menos es mejor.">
                      <span tabIndex={0}>Error prom.</span>
                    </Tip>
                  </th>
                  <th className="pr-3 text-right font-medium">
                    <Tip content="Porcentaje del tiempo con la línea perdida.">
                      <span tabIndex={0}>Línea perdida</span>
                    </Tip>
                  </th>
                  <th className="pr-3 text-right font-medium">Mejor vuelta</th>
                  <th className="pr-3 text-right font-medium">
                    <span className="sr-only">Acciones</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {sessions.map((m) => {
                  const sel = selected.indexOf(m.id!)
                  const disabled = sel < 0 && full
                  return (
                    <tr key={m.id} className={`h-14 border-b border-border ${sel >= 0 ? 'bg-surface-2' : 'hover:bg-surface-2/50'}`}>
                      <td className="pl-3">
                        <input
                          type="checkbox"
                          className="h-4 w-4 accent-accent disabled:cursor-not-allowed"
                          checked={sel >= 0}
                          disabled={disabled}
                          title={disabled ? `Se comparan hasta ${MAX_COMPARE}; desmarca una primero` : undefined}
                          onChange={() => toggle(m.id!)}
                          aria-label={`Comparar ${m.name}`}
                        />
                      </td>
                      <td className="min-w-0 py-2 pr-3">
                        <div className="flex min-w-0 items-center gap-2">
                          {sel >= 0 && <SeriesTag i={sel} />}
                          {renaming === m.id ? (
                            <RenameInput initial={m.name} onDone={(n) => void rename(m, n)} onCancel={() => setRenaming(null)} />
                          ) : (
                            <span className="truncate text-[13px] font-medium text-fg" title={m.name}>
                              {m.name}
                            </span>
                          )}
                        </div>
                        <div className="mt-0.5 truncate text-[12px] text-fg-2">{sessionSubtitle(m)}</div>
                      </td>
                      <td className="num pr-3 text-right text-fg">{m.durationS.toFixed(1)} s</td>
                      <td className="num pr-3 text-right text-fg">{m.stats.meanAbsErr.toFixed(0)}</td>
                      <td className="num pr-3 text-right text-fg">{m.stats.lostPct.toFixed(1)} %</td>
                      <td className="num pr-3 text-right text-fg">{m.stats.bestLapMs ? fmtMs(m.stats.bestLapMs) : <span className="text-fg-3">—</span>}</td>
                      <td className="pr-2">
                        <div className="flex items-center justify-end gap-0.5">
                          <Tip content={connected ? 'Desconecta el carrito para reproducir' : 'Reproducir en el tablero'}>
                            <Button
                              size="sm"
                              variant="ghost"
                              iconOnly
                              className="disabled:pointer-events-none"
                              disabled={connected}
                              onClick={() => void startReplay(m)}
                              aria-label={`Reproducir ${m.name}`}
                              icon={<IconPlay width={14} height={14} />}
                            />
                          </Tip>
                          <Menu
                            label={`Acciones de ${m.name}`}
                            items={[
                              { label: 'Exportar CSV', icon: <IconDownload width={14} height={14} />, onSelect: () => void exportCsv(m) },
                              { label: 'Exportar JSON', icon: <IconDownload width={14} height={14} />, onSelect: () => void exportJson(m) },
                              { label: 'Renombrar', icon: <IconEdit width={14} height={14} />, onSelect: () => setRenaming(m.id!) },
                              { label: 'Borrar…', icon: <IconTrash width={14} height={14} />, danger: true, onSelect: () => setToDelete(m) },
                            ]}
                          />
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      <Panel
        title="Comparar"
        meta={compare.length ? `${compare.length} de ${MAX_COMPARE}` : undefined}
        actions={
          selected.length > 0 ? (
            <Button size="sm" variant="ghost" onClick={() => setSelected([])}>
              Quitar selección
            </Button>
          ) : undefined
        }
        bodyClassName="flex flex-col gap-3"
      >
        {compare.length === 0 ? (
          <div className="grid flex-1 place-items-center text-center">
            <div className="max-w-[320px]">
              <p className="text-[14px] font-medium text-fg">{count === 0 ? 'Nada que comparar todavía' : 'Elige carreras para comparar'}</p>
              <p className="mt-1 text-[13px] text-fg-2">
                {count === 0
                  ? 'Cuando grabes carreras podrás superponer su error de línea y su velocidad.'
                  : `Marca hasta ${MAX_COMPARE} carreras en la lista para superponer su error de línea y su velocidad.`}
              </p>
            </div>
          </div>
        ) : (
          <>
            <ChartLegend series={chart.series} className="shrink-0" />
            <StaticChart
              className="min-h-[140px] flex-[1.2]"
              title="Error de línea"
              unit="pos."
              data={chart.err}
              series={chart.series}
              range={chart.errRange}
              splits={chart.errSplits}
              legend={false}
            />
            <StaticChart
              className="min-h-[120px] flex-1"
              title="Velocidad promedio de las ruedas"
              unit="PWM"
              data={chart.pwm}
              series={chart.series}
              range={PWM_RANGE}
              legend={false}
            />
            <table className="w-full shrink-0 table-fixed border-collapse text-[12px]">
              <colgroup>
                <col />
                <col className="w-[52px]" />
                <col className="w-[44px]" />
                <col className="w-[92px]" />
                <col className="w-[76px]" />
                <col className="w-[72px]" />
                <col className="w-[88px]" />
              </colgroup>
              <thead>
                <tr className="h-8 border-b border-border text-left text-[11px] text-fg-2">
                  <th className="font-medium">Sesión</th>
                  <th className="text-right font-medium">Kp</th>
                  <th className="text-right font-medium">Kd</th>
                  <th className="text-right font-medium">Recta / curva</th>
                  <th className="text-right font-medium">Error prom.</th>
                  <th className="text-right font-medium">PWM prom.</th>
                  <th className="text-right font-medium">Mejor vuelta</th>
                </tr>
              </thead>
              <tbody className="num">
                {compare.map((c, i) => (
                  <tr key={c.meta.id} className="h-8 border-b border-border last:border-b-0">
                    <td className="pr-3 font-sans">
                      <div className="flex min-w-0 items-center gap-2">
                        <SeriesTag i={i} />
                        <span className="truncate text-fg" title={c.meta.name}>
                          {c.meta.name}
                        </span>
                      </div>
                    </td>
                    <td className="text-right">{c.meta.params?.kp ?? '—'}</td>
                    <td className="text-right">{c.meta.params?.kd ?? '—'}</td>
                    <td className="text-right">{c.meta.params ? `${c.meta.params.vrecta} / ${c.meta.params.vcurva}` : '—'}</td>
                    <td className="text-right">{c.meta.stats.meanAbsErr.toFixed(0)}</td>
                    <td className="text-right">{fmtNum(c.meta.stats.avgPwm)}</td>
                    <td className="text-right">{c.meta.stats.bestLapMs ? fmtMs(c.meta.stats.bestLapMs) : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )}
      </Panel>

      <ConfirmDialog
        open={!!toDelete}
        title="¿Borrar esta carrera?"
        confirmLabel="Borrar"
        danger
        onCancel={() => setToDelete(null)}
        onConfirm={() => toDelete && void remove(toDelete)}
      >
        Se borrará “{toDelete?.name}” de este navegador. No se puede deshacer; si la quieres conservar, expórtala antes como JSON.
      </ConfirmDialog>
    </div>
  )
}

/** Marca A/B: color de la serie + letra (codificación secundaria). */
function SeriesTag({ i }: { i: number }) {
  return (
    <span className="inline-flex h-[18px] shrink-0 items-center gap-1 rounded-[4px] border border-border-strong px-1 font-mono text-[11px] text-fg">
      <span aria-hidden className="h-2 w-2 rounded-[2px]" style={{ background: COMPARE_COLORS[i] }} />
      {TAGS[i]}
    </span>
  )
}

function RenameInput({ initial, onDone, onCancel }: { initial: string; onDone: (v: string) => void; onCancel: () => void }) {
  const [v, setV] = useState(initial)
  const done = useRef(false)
  return (
    <input
      autoFocus
      value={v}
      onChange={(e) => setV(e.target.value)}
      onFocus={(e) => e.currentTarget.select()}
      onBlur={() => {
        if (!done.current) onDone(v)
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          done.current = true
          onDone(v)
        }
        if (e.key === 'Escape') {
          done.current = true
          onCancel()
        }
      }}
      aria-label="Nuevo nombre de la sesión"
      className="h-7 min-w-0 flex-1 rounded-[4px] border border-border-strong bg-bg px-2 text-[13px] text-fg"
    />
  )
}

/**
 * Escala del error para comparar: ±max(|error|)·1.2 redondeado a 500, con un
 * mínimo de ±500 (con ±3500 fijo las curvas de un buen ajuste salen planas).
 */
function errScale(list: { samples: Sample[] }[]): { range: [number, number]; splits: number[] } {
  let max = 0
  for (const c of list) for (const s of c.samples) max = Math.max(max, Math.abs(s.err))
  const r = Math.min(3500, Math.max(500, Math.ceil((max * 1.2) / 500) * 500))
  return { range: [-r, r], splits: [-r, -r / 2, 0, r / 2, r] }
}

/** Junta las series de varias sesiones en un eje X común (con huecos). */
function buildCompare(list: { meta: SessionMeta; samples: Sample[] }[]) {
  const series = list.map((c, i) => ({ label: c.meta.name, color: COMPARE_COLORS[i], tag: TAGS[i] }))
  const { range: errRange, splits: errSplits } = errScale(list)
  if (!list.length) return { err: [[]] as uPlot.AlignedData, pwm: [[]] as uPlot.AlignedData, series, errRange, errSplits }
  const step = 0.05
  const maxT = Math.max(...list.map((c) => c.samples[c.samples.length - 1]?.t ?? 0))
  const n = Math.floor(maxT / step) + 1
  const xs = Array.from({ length: n }, (_, i) => +(i * step).toFixed(2))
  const err: (number | null)[][] = []
  const pwm: (number | null)[][] = []
  for (const c of list) {
    const e = new Array<number | null>(n).fill(null)
    const p = new Array<number | null>(n).fill(null)
    for (const s of c.samples) {
      const i = Math.round(s.t / step)
      if (i < n) {
        e[i] = s.err
        p[i] = (s.pwmL + s.pwmR) / 2
      }
    }
    err.push(e)
    pwm.push(p)
  }
  return { err: [xs, ...err] as uPlot.AlignedData, pwm: [xs, ...pwm] as uPlot.AlignedData, series, errRange, errSplits }
}
