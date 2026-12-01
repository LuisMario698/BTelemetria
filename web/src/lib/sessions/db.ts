import Dexie, { type Table } from 'dexie'
import { RUNNING_STATES } from '../protocol/frames'
import type { Params } from '../params'
import type { Sample } from '../telemetry/telemetryStore'
import type { Lap } from '../../store/useAppStore'

export interface SessionStats {
  meanAbsErr: number
  maxAbsErr: number
  avgPwm: number
  lostPct: number
  runPct: number
  bestLapMs: number | null
}

export interface SessionMeta {
  id?: number
  name: string
  createdAt: number
  durationS: number
  frameCount: number
  source: string
  params: Params | null
  laps: Lap[]
  stats: SessionStats
}

export interface SessionData {
  id: number
  samples: Sample[]
}

class BTelemetriaDB extends Dexie {
  sessions!: Table<SessionMeta, number>
  sessionData!: Table<SessionData, number>

  constructor() {
    super('btelemetria')
    this.version(1).stores({
      sessions: '++id, createdAt, name',
      sessionData: 'id',
    })
  }
}

export const db = new BTelemetriaDB()

export async function saveSession(meta: Omit<SessionMeta, 'id'>, samples: Sample[]): Promise<number> {
  return db.transaction('rw', db.sessions, db.sessionData, async () => {
    const id = await db.sessions.add(meta as SessionMeta)
    await db.sessionData.put({ id, samples })
    return id
  })
}

export async function deleteSession(id: number) {
  await db.transaction('rw', db.sessions, db.sessionData, async () => {
    await db.sessions.delete(id)
    await db.sessionData.delete(id)
  })
}

export async function loadSamples(id: number): Promise<Sample[]> {
  return (await db.sessionData.get(id))?.samples ?? []
}

export function computeStats(samples: Sample[], laps: Lap[]): SessionStats {
  let sumAbs = 0
  let maxAbs = 0
  let sumPwm = 0
  let lost = 0
  let run = 0
  for (const s of samples) {
    const a = Math.abs(s.err)
    sumAbs += a
    if (a > maxAbs) maxAbs = a
    sumPwm += (s.pwmL + s.pwmR) / 2
    if (s.state === 'LOST' || s.state === 'HALT') lost++
    if (RUNNING_STATES.includes(s.state)) run++
  }
  const n = samples.length || 1
  return {
    meanAbsErr: sumAbs / n,
    maxAbsErr: maxAbs,
    avgPwm: sumPwm / n,
    lostPct: (lost / n) * 100,
    runPct: (run / n) * 100,
    bestLapMs: laps.length ? Math.min(...laps.map((l) => l.ms)) : null,
  }
}
