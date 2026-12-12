import { supabase } from '@/lib/supabase';
import { getLocalDb } from '@/lib/localDb/client';
import {
  createLocalTrainingSession, getLocalTrainingSessionById, getLocalTrainingSessions,
} from '@/features/training/repositories/localTrainingRepository';
import { enqueueSyncOperation } from '@/features/sync/repositories/syncQueueRepository';
import type { RingSport } from './catalog';
import { RING_CATEGORY, durationS, parseRingData, type RingData } from './model';

// Abgeschlossene Obedience-/Mondioring-Trainings: lokale Tabelle local_training_sessions
// + bestehender Sync (training_session/create, idempotenter Upsert über die ID).
// Schutz: Diese Funktionen schreiben NUR Zeilen mit type = 'obedience' bzw.
// 'mondioring' und nur payload_json.<sport>. Fährten, Mantrails, Zughund- und
// Agility-Läufe werden nie verändert. Gleiches Muster wie features/agility/repository.ts.

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj | null => (v && typeof v === 'object' && !Array.isArray(v) ? v as Obj : null);
const parseJson = (s: string | null | undefined): Obj => { try { return obj(JSON.parse(s ?? '{}')) ?? {}; } catch { return {}; } };

export interface RingSession { id: string; data: RingData; source: 'local' | 'remote' }

export async function saveRingSession(input: { id: string; userId: string; data: RingData }): Promise<string> {
  const data = parseRingData(input.data);
  if (!data) throw new Error('RING_INVALID_DATA');
  const sport = data.sport;
  const finished: RingData = { ...data, endedAt: data.endedAt ?? new Date().toISOString() };
  const existing = await getLocalTrainingSessionById(input.id).catch(() => null);
  if (existing && (existing.type !== sport || existing.user_id !== input.userId)) throw new Error('RING_ID_TAKEN');
  const row = existing ?? await createLocalTrainingSession({
    local_id: input.id, user_id: input.userId, dog_id: data.dogId,
    type: sport, category: RING_CATEGORY[sport], title: RING_CATEGORY[sport], status: 'completed',
    started_at: data.startedAt, ended_at: finished.endedAt, duration_seconds: durationS(finished),
  });
  const db = await getLocalDb();
  await db.runAsync(
    `update local_training_sessions
       set payload_json = json_set(coalesce(case when json_valid(payload_json) then payload_json end, '{}'), ?, json(?)),
           updated_at = ?,
           sync_status = case when sync_status = 'synced' then 'pending' else sync_status end
     where local_id = ? and type = ? and user_id = ? and deleted_at is null`,
    `$.${sport}`, JSON.stringify(finished), new Date().toISOString(), row.local_id, sport, input.userId,
  );
  await enqueueSyncOperation({ entityType: 'training_session', entityLocalId: row.local_id, operation: 'create', priority: 1 });
  return row.local_id;
}

export function fromLocalRow(sport: RingSport, row: { local_id: string; type: string | null; deleted_at: string | null; payload_json: string | null }): RingSession | null {
  if (row.type !== sport || row.deleted_at) return null;
  const data = parseRingData(parseJson(row.payload_json)[sport]);
  return data && data.sport === sport ? { id: row.local_id, data, source: 'local' } : null;
}

export function fromRemoteRow(sport: RingSport, row: Obj): RingSession | null {
  if (row.type !== sport || typeof row.id !== 'string') return null;
  const data = parseRingData(obj(row.track_data)?.[sport]);
  return data && data.sport === sport ? { id: row.id, data, source: 'remote' } : null;
}

export function mergeSessions(local: readonly RingSession[], remote: readonly RingSession[], deletedIds: readonly string[] = []): RingSession[] {
  const byId = new Map<string, RingSession>();
  const gone = new Set(deletedIds);
  for (const r of remote) if (!gone.has(r.id)) byId.set(r.id, r);
  for (const l of local) byId.set(l.id, l);
  return [...byId.values()].sort((a, b) => b.data.startedAt.localeCompare(a.data.startedAt));
}

async function deletedIds(userId: string, sport: RingSport): Promise<string[]> {
  const db = await getLocalDb();
  const rows = await db.getAllAsync<{ local_id: string }>(
    'select local_id from local_training_sessions where user_id = ? and type = ? and deleted_at is not null', userId, sport);
  return rows.map(r => r.local_id);
}

/** Alle Trainings einer Sparte (optional eines Hundes), neueste zuerst. Offline: nur lokale. */
export async function listRingSessions(userId: string, sport: RingSport, dogId?: string | null): Promise<RingSession[]> {
  if (!userId) return [];
  const local = (await getLocalTrainingSessions(userId, { type: sport, ...(dogId ? { dogId } : {}) }).catch(() => []))
    .map(r => fromLocalRow(sport, r)).filter((s): s is RingSession => !!s);
  let remote: RingSession[] = [];
  try {
    let q = supabase.from('training_sessions').select('id, type, dog_id, track_data').eq('owner_id', userId).eq('type', sport);
    if (dogId) q = q.eq('dog_id', dogId);
    const { data, error } = await q.order('started_at', { ascending: false }).limit(300);
    if (!error && Array.isArray(data)) remote = data.map(r => fromRemoteRow(sport, r as unknown as Obj)).filter((s): s is RingSession => !!s);
  } catch { /* offline: nur lokal */ }
  const gone = remote.length ? await deletedIds(userId, sport).catch(() => []) : [];
  return mergeSessions(local, remote, gone).filter(s => !dogId || s.data.dogId === dogId);
}
