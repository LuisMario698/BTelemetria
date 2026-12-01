import { liveQuery } from 'dexie'
import { useEffect, useMemo, useRef, useState } from 'react'
import type uPlot from 'uplot'
import { fmtMs } from '../../lib/format'
import { downloadText, safeFileName, samplesToCsv } from '../../lib/sessions/csv'
import { computeStats, db, deleteSession, loadSamples, saveSession, type SessionMeta } from '../../lib/sessions/db'
import { startReplay } from '../../lib/sessions/replay'
import type { Sample } from '../../lib/telemetry/telemetryStore'
import { useAppStore } from '../../store/useAppStore'
import { Button } from '../layout/Button'
import { IconDownload, IconEdit, IconPlay, IconTrash, IconUpload } from '../layout/Icons'
import { TiltCard } from '../layout/TiltCard'
import { StaticChart } from '../telemetry/StaticChart'

const COMPARE_COLORS = ['#22d3ee', '#ff6b5e']

export function SessionsView() {
  const [sessions, setSessions] = useState<SessionMeta[]>([])
  const [selected, setSelected] = useState<number[]>([])
  const [compare, setCompare] = useState<{ meta: SessionMeta; samples: Sample[] }[]>([])
  const fileInput = useRef<HTMLInputElement>(null)
  const toast = useAppStore((s) => s.toast)
  const connected = useAppStore((s) => s.status === 'connected')

  useEffect(() => {
    const sub = liveQuery(() => db.sessions.orderBy('createdAt').reverse().toArray()).subscribe({
      next: setSessions,
      error: (e) => toast('error', `No se pudo leer IndexedDB: ${String(e)}`),
    })
    return () => sub.unsubscribe()
  }, [toast])

  useEffect(() => {
    let cancelled = false
    Promise.all(
      selected.map(async (id) => ({ meta: sessions.find((s) => s.id === id)!, samples: await loadSamples(id) })),
    ).then((r) => {
      if (!cancelled) setCompare(r.filter((x) => x.meta))
    })
    return () => {
      cancelled = true
    }
  }, [selected, sessions])

  const toggle = (id: number) =>
    setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s.slice(-1), id]))

  const exportCsv = async (m: SessionMeta) => {
    downloadText(safeFileName(m, 'csv'), samplesToCsv(await loadSamples(m.id!)), 'text/csv')
  }
  const exportJson = async (m: SessionMeta) => {
    const samples = await loadSamples(m.id!)
    downloadText(safeFileName(m, 'json'), JSON.stringify({ format: 'btelemetria-session', version: 1, meta: m, samples }), 'application/json')
  }
  const rename = async (m: SessionMeta) => {
    const name = prompt('Nombre de la sesión', m.name)
    if (name && name.trim()) await db.sessions.update(m.id!, { name: name.trim() })
  }
  const remove = async (m: SessionMeta) => {
    if (!confirm(`¿Borrar "${m.name}"? No se puede deshacer.`)) return
    await deleteSession(m.id!)
    setSelected((s) => s.filter((x) => x !== m.id))
  }
  const importJson = async (file: File) => {
    try {
      const data = JSON.parse(await file.text())
      if (data?.format !== 'btelemetria-session' || !Array.isArray(data.samples)) throw new Error('formato no reconocido')
      const { id: _drop, ...meta } = data.meta as SessionMeta
      void _drop
      await saveSession({ ...meta, name: `${meta.name} (importada)`, stats: computeStats(data.samples, meta.laps ?? []) }, data.samples)
      toast('success', 'Sesión importada')
    } catch (e) {
      toast('error', `No se pudo importar: ${e instanceof Error ? e.message : String(e)}`)
    }
  }

  const chart = useMemo(() => buildCompare(compare), [compare])

  return (
    <div className="grid h-full min-h-0 grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] gap-3 p-3">
      <TiltCard
        title="Carreras grabadas"
        subtitle={`${sessions.length} sesiones · guardadas en este navegador`}
        tilt={0}
        bodyClassName="flex flex-col"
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
            <Button size="sm" onClick={() => fileInput.current?.click()} icon={<IconUpload width={13} />}>
              Importar
            </Button>
          </>
        }
      >
        {sessions.length === 0 ? (
          <div className="grid flex-1 place-items-center text-center text-sm text-ink-400">
            <div>
              <p className="mb-1 text-ink-100">Aún no hay carreras.</p>
              <p>Conéctate y pulsa <b className="text-pcb-soft">● REC</b> (o la tecla R) para grabar una.</p>
            </div>
          </div>
        ) : (
          <ul className="scroll-thin -mr-2 flex-1 space-y-2 overflow-y-auto pr-2">
            {sessions.map((m) => {
              const sel = selected.indexOf(m.id!)
              return (
                <li
                  key={m.id}
                  className={`rounded-xl border p-3 transition ${
                    sel >= 0 ? 'border-tele/50 bg-tele/[0.06]' : 'border-white/8 bg-white/[0.02] hover:bg-white/[0.04]'
                  }`}
                >
                  <div className="flex items-start gap-3">
                    <input
                      type="checkbox"
                      className="mt-1 accent-tele"
                      checked={sel >= 0}
                      onChange={() => toggle(m.id!)}
                      aria-label={`Comparar ${m.name}`}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        {sel >= 0 && <span className="h-2 w-2 rounded-full" style={{ background: COMPARE_COLORS[sel] }} />}
                        <span className="truncate text-sm font-semibold">{m.name}</span>
                      </div>
                      <div className="num mt-0.5 text-[11px] text-ink-400">
                        {m.durationS.toFixed(1)} s · {m.frameCount} tramas · {m.source}
                        {m.params && ` · Kp ${m.params.kp} Kd ${m.params.kd} · recta ${m.params.vrecta} curva ${m.params.vcurva}`}
                      </div>
                      <div className="mt-2 grid grid-cols-4 gap-2 text-[11px]">
                        <Metric label="|err| prom" value={m.stats.meanAbsErr.toFixed(0)} />
                        <Metric label="|err| máx" value={m.stats.maxAbsErr.toFixed(0)} />
                        <Metric label="Perdida" value={`${m.stats.lostPct.toFixed(1)}%`} />
                        <Metric label="Mejor vuelta" value={m.stats.bestLapMs ? fmtMs(m.stats.bestLapMs) : '—'} />
                      </div>
                    </div>
                  </div>
                  <div className="mt-2.5 flex flex-wrap gap-1.5 pl-7">
                    <Button
                      size="sm"
                      variant="primary"
                      disabled={connected}
                      title={connected ? 'Desconecta el carrito para reproducir' : 'Reproducir en el dashboard 3D'}
                      onClick={() => void startReplay(m)}
                      icon={<IconPlay width={11} />}
                    >
                      Reproducir
                    </Button>
                    <Button size="sm" onClick={() => void exportCsv(m)} icon={<IconDownload width={13} />}>
                      CSV
                    </Button>
                    <Button size="sm" onClick={() => void exportJson(m)} icon={<IconDownload width={13} />}>
                      JSON
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => void rename(m)} icon={<IconEdit width={13} />}>
                      Renombrar
                    </Button>
                    <Button size="sm" variant="ghost" className="hover:!text-bad" onClick={() => void remove(m)} icon={<IconTrash width={13} />}>
                      Borrar
                    </Button>
                  </div>
                </li>
              )
            })}
          </ul>
        )}
      </TiltCard>

      <TiltCard
        title="Comparar carreras"
        subtitle="Marca hasta 2 sesiones para superponer su error"
        tilt={0}
        bodyClassName="flex flex-col gap-4"
      >
        {compare.length === 0 ? (
          <div className="grid flex-1 place-items-center text-sm text-ink-400">Selecciona sesiones en la lista.</div>
        ) : (
          <>
            <div>
              <div className="label mb-1">Error de línea vs tiempo</div>
              <StaticChart data={chart.err} series={chart.series} height={220} />
            </div>
            <div>
              <div className="label mb-1">Velocidad promedio (PWM) vs tiempo</div>
              <StaticChart data={chart.pwm} series={chart.series} height={160} />
            </div>
            <table className="w-full text-xs">
              <thead>
                <tr className="text-left text-ink-400">
                  <th className="py-1 font-medium">Sesión</th>
                  <th className="font-medium">Kp / Kd</th>
                  <th className="font-medium">Recta / Curva</th>
                  <th className="font-medium">|err| prom</th>
                  <th className="font-medium">PWM prom</th>
                  <th className="font-medium">Mejor vuelta</th>
                </tr>
              </thead>
              <tbody className="num">
                {compare.map((c, i) => (
                  <tr key={c.meta.id} className="border-t border-white/5">
                    <td className="py-1.5 font-sans">
                      <span className="mr-1.5 inline-block h-2 w-2 rounded-full" style={{ background: COMPARE_COLORS[i] }} />
                      {c.meta.name}
                    </td>
                    <td>{c.meta.params ? `${c.meta.params.kp} / ${c.meta.params.kd}` : '—'}</td>
                    <td>{c.meta.params ? `${c.meta.params.vrecta} / ${c.meta.params.vcurva}` : '—'}</td>
                    <td>{c.meta.stats.meanAbsErr.toFixed(0)}</td>
                    <td>{c.meta.stats.avgPwm.toFixed(0)}</td>
                    <td>{c.meta.stats.bestLapMs ? fmtMs(c.meta.stats.bestLapMs) : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )}
      </TiltCard>
    </div>
  )
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-md bg-black/25 px-2 py-1">
      <div className="text-[9px] tracking-wider text-ink-400 uppercase">{label}</div>
      <div className="num text-ink-100">{value}</div>
    </div>
  )
}

/** Junta las series de varias sesiones en un eje X común (con huecos). */
function buildCompare(list: { meta: SessionMeta; samples: Sample[] }[]) {
  const series = list.map((c, i) => ({ label: c.meta.name, color: COMPARE_COLORS[i] }))
  if (!list.length) return { err: [[]] as uPlot.AlignedData, pwm: [[]] as uPlot.AlignedData, series }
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
  return { err: [xs, ...err] as uPlot.AlignedData, pwm: [xs, ...pwm] as uPlot.AlignedData, series }
}
