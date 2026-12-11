import { supabase } from '@/lib/supabase';
import { getLocalTrainingSessionById, getLocalTrainingSessions } from '@/features/training/repositories/localTrainingRepository';
import type { LocalTrainingSession } from '@/features/sync/types/sync';
import { getDeletedZughundIds } from './localRepository';
import {
  parseDogCheck, parseZughundData, PULL_DISCIPLINES, ZUGHUND_SESSION_TYPE,
  type DogCheck, type DogMode, type LoadRun, type PullDiscipline, type ZughundData,
} from './model';

// Verlauf und Auswertung der Zughund-Läufe. Nur lesend (Löschen: delete.ts).
// Lokal zuerst (auch noch nicht hochgeladene Läufe dieses Geräts), ergänzt um Läufe
// vom Server (z. B. von einem anderen Gerät). Gleiche ID = derselbe Lauf; dann gilt
// der lokale Stand. Nie eine Fährte oder ein Mantrail (type = 'zughund').

export interface ZughundSummary {
  id: string;
  startedAt: string | null;
  discipline: PullDiscipline | null;
  /** Eingespannt oder frei mitlaufend (ältere Läufe: 'pull'). */
  dogMode: DogMode;
  dogIds: string[];
  distanceM: number;
  durationS: number;
  checks: DogCheck[];
  source: 'local' | 'remote';
}

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj | null => (v && typeof v === 'object' && !Array.isArray(v) ? v as Obj : null);
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : 0);
const parseJson = (s: string | null | undefined): Obj => { try { return obj(JSON.parse(s ?? '{}')) ?? {}; } catch { return {}; } };

function fromData(id: string, startedAt: string | null, d: ZughundData | null, source: ZughundSummary['source'], dogId: string | null): ZughundSummary {
  return {
    id, startedAt, source,
    discipline: d?.discipline ?? null,
    dogMode: d?.dogMode ?? 'pull',
    dogIds: d?.dogIds.length ? d.dogIds : dogId ? [dogId] : [],
    distanceM: d?.distanceM ?? 0, durationS: d?.durationS ?? 0, checks: d?.checks ?? [],
  };
}

export function summarizeLocal(row: Pick<LocalTrainingSession, 'local_id' | 'dog_id' | 'started_at' | 'created_at' | 'payload_json' | 'type' | 'deleted_at'>): ZughundSummary | null {
  if (row.type !== ZUGHUND_SESSION_TYPE || row.deleted_at) return null;
  return fromData(row.local_id, row.started_at ?? row.created_at ?? null, parseZughundData(parseJson(row.payload_json).zughund), 'local', row.dog_id);
}

/** Serverzeile aus der schlanken Listenabfrage (ohne Route) → Zusammenfassung. */
export function summarizeRemoteRow(row: Obj): ZughundSummary | null {
  if (row.type !== ZUGHUND_SESSION_TYPE || typeof row.id !== 'string') return null;
  const discipline = PULL_DISCIPLINES.includes(row.discipline as PullDiscipline) ? row.discipline as PullDiscipline : null;
  const dogIds = Array.isArray(row.dog_ids) ? row.dog_ids.filter((x): x is string => typeof x === 'string') : [];
  return {
    id: row.id,
    startedAt: typeof row.started_at === 'string' ? row.started_at : typeof row.created_at === 'string' ? row.created_at : null,
    discipline,
    dogMode: row.dog_mode === 'free' ? 'free' : 'pull',
    dogIds: dogIds.length ? dogIds : typeof row.dog_id === 'string' ? [row.dog_id] : [],
    distanceM: num(row.distance_meters), durationS: num(row.duration_seconds),
    checks: Array.isArray(row.checks) ? row.checks.map(parseDogCheck).filter((c): c is DogCheck => !!c) : [],
    source: 'remote',
  };
}

export function mergeRuns(local: readonly ZughundSummary[], remote: readonly ZughundSummary[], deletedIds: readonly string[] = []): ZughundSummary[] {
  const byId = new Map<string, ZughundSummary>();
  const gone = new Set(deletedIds);
  for (const r of remote) if (!gone.has(r.id)) byId.set(r.id, r);
  for (const l of local) byId.set(l.id, l);
  return [...byId.values()].sort((a, b) => (b.startedAt ?? '').localeCompare(a.startedAt ?? ''));
}

export function toLoadRuns(list: readonly ZughundSummary[]): LoadRun[] {
  return list.map(r => ({ dogIds: r.dogIds, startedAt: r.startedAt, distanceM: r.distanceM }));
}

export async function listZughundRuns(userId: string): Promise<ZughundSummary[]> {
  if (!userId) return [];
  const local = (await getLocalTrainingSessions(userId, { type: ZUGHUND_SESSION_TYPE }).catch(() => []))
    .map(summarizeLocal).filter((s): s is ZughundSummary => !!s);
  let remote: ZughundSummary[] = [];
  try {
    const { data, error } = await supabase.from('training_sessions')
      .select('id, dog_id, type, started_at, created_at, distance_meters, duration_seconds, discipline:track_data->zughund->>discipline, dog_mode:track_data->zughund->>dogMode, dog_ids:track_data->zughund->dogIds, checks:track_data->zughund->checks')
      .eq('owner_id', userId).eq('type', ZUGHUND_SESSION_TYPE).order('started_at', { ascending: false }).limit(500);
    if (!error && Array.isArray(data)) remote = data.map(r => summarizeRemoteRow(r as unknown as Obj)).filter((s): s is ZughundSummary => !!s);
  } catch { /* offline: nur lokal */ }
  const deleted = remote.length ? await getDeletedZughundIds(userId).catch(() => []) : [];
  return mergeRuns(local, remote, deleted);
}

export interface ZughundDetail { id: string; startedAt: string | null; data: ZughundData; source: 'local' | 'remote' }

export async function loadZughundDetail(userId: string, id: string): Promise<ZughundDetail | null> {
  if (!userId || !id) return null;
  const local = await getLocalTrainingSessionById(id).catch(() => null);
  if (local?.deleted_at && local.type === ZUGHUND_SESSION_TYPE) return null;   // hier gelöscht, Server folgt
  if (local && local.user_id === userId && !local.deleted_at && local.type === ZUGHUND_SESSION_TYPE) {
    const data = parseZughundData(parseJson(local.payload_json).zughund);
    return data ? { id, startedAt: local.started_at ?? local.created_at ?? null, data, source: 'local' } : null;
  }
  try {
    const { data } = await supabase.from('training_sessions').select('id, owner_id, type, started_at, created_at, track_data').eq('id', id).maybeSingle();
    const row = obj(data);
    if (!row || row.owner_id !== userId || row.type !== ZUGHUND_SESSION_TYPE) return null;
    const parsed = parseZughundData(obj(row.track_data)?.zughund);
    if (!parsed) return null;
    return { id, startedAt: typeof row.started_at === 'string' ? row.started_at : typeof row.created_at === 'string' ? row.created_at : null, data: parsed, source: 'remote' };
  } catch { return null; }
}
