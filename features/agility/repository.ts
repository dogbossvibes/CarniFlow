import { supabase } from '@/lib/supabase';
import { getLocalDb } from '@/lib/localDb/client';
import {
  createLocalTrainingSession, getLocalTrainingSessionById, getLocalTrainingSessions,
} from '@/features/training/repositories/localTrainingRepository';
import { enqueueSyncOperation } from '@/features/sync/repositories/syncQueueRepository';
import {
  AGILITY_CATEGORY, AGILITY_SESSION_TYPE, parseAgilityData, sessionDurationS, type AgilityData,
} from './model';

// Abgeschlossene Agility-Trainings: lokale Tabelle local_training_sessions + bestehender
// Sync (training_session/create, idempotenter Upsert über die ID). Schutz: Diese
// Funktionen schreiben NUR Zeilen mit type = 'agility' und nur payload_json.agility.
// Fährten, Mantrails und Zughund-Läufe werden nie verändert. Gelesen wird lokal zuerst,
// ergänzt um Server-Zeilen (z. B. von einem anderen Gerät); gleiche ID = lokaler Stand.

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj | null => (v && typeof v === 'object' && !Array.isArray(v) ? v as Obj : null);
const parseJson = (s: string | null | undefined): Obj => { try { return obj(JSON.parse(s ?? '{}')) ?? {}; } catch { return {}; } };

export interface AgilitySession { id: string; data: AgilityData; source: 'local' | 'remote' }

/** Training abschliessen: Sitzung anlegen (idempotent je ID) und zum Upload vormerken. */
export async function saveAgilitySession(input: { id: string; userId: string; data: AgilityData }): Promise<string> {
  const data = parseAgilityData(input.data);
  if (!data) throw new Error('AGILITY_INVALID_DATA');
  const endedAt = data.endedAt ?? new Date().toISOString();
  const finished: AgilityData = { ...data, endedAt };
  const existing = await getLocalTrainingSessionById(input.id).catch(() => null);
  if (existing && (existing.type !== AGILITY_SESSION_TYPE || existing.user_id !== input.userId)) throw new Error('AGILITY_ID_TAKEN');
  const row = existing ?? await createLocalTrainingSession({
    local_id: input.id, user_id: input.userId, dog_id: data.dogId,
    type: AGILITY_SESSION_TYPE, category: AGILITY_CATEGORY, title: AGILITY_CATEGORY, status: 'completed',
    started_at: data.startedAt, ended_at: endedAt, duration_seconds: sessionDurationS(finished),
  });
  const db = await getLocalDb();
  await db.runAsync(
    `update local_training_sessions
       set payload_json = json_set(coalesce(case when json_valid(payload_json) then payload_json end, '{}'), '$.agility', json(?)),
           updated_at = ?,
           sync_status = case when sync_status = 'synced' then 'pending' else sync_status end
     where local_id = ? and type = ? and user_id = ? and deleted_at is null`,
    JSON.stringify(finished), new Date().toISOString(), row.local_id, AGILITY_SESSION_TYPE, input.userId,
  );
  await enqueueSyncOperation({ entityType: 'training_session', entityLocalId: row.local_id, operation: 'create', priority: 1 });
  return row.local_id;
}

export function fromLocalRow(row: { local_id: string; type: string | null; deleted_at: string | null; payload_json: string | null }): AgilitySession | null {
  if (row.type !== AGILITY_SESSION_TYPE || row.deleted_at) return null;
  const data = parseAgilityData(parseJson(row.payload_json).agility);
  return data ? { id: row.local_id, data, source: 'local' } : null;
}

export function fromRemoteRow(row: Obj): AgilitySession | null {
  if (row.type !== AGILITY_SESSION_TYPE || typeof row.id !== 'string') return null;
  const data = parseAgilityData(obj(row.track_data)?.agility);
  return data ? { id: row.id, data, source: 'remote' } : null;
}

export function mergeSessions(local: readonly AgilitySession[], remote: readonly AgilitySession[], deletedIds: readonly string[] = []): AgilitySession[] {
  const byId = new Map<string, AgilitySession>();
  const gone = new Set(deletedIds);
  for (const r of remote) if (!gone.has(r.id)) byId.set(r.id, r);
  for (const l of local) byId.set(l.id, l);
  return [...byId.values()].sort((a, b) => b.data.startedAt.localeCompare(a.data.startedAt));
}

async function deletedIds(userId: string): Promise<string[]> {
  const db = await getLocalDb();
  const rows = await db.getAllAsync<{ local_id: string }>(
    'select local_id from local_training_sessions where user_id = ? and type = ? and deleted_at is not null', userId, AGILITY_SESSION_TYPE);
  return rows.map(r => r.local_id);
}

/** Alle Agility-Trainings (optional eines Hundes), neueste zuerst. Offline: nur lokale. */
export async function listAgilitySessions(userId: string, dogId?: string | null): Promise<AgilitySession[]> {
  if (!userId) return [];
  const local = (await getLocalTrainingSessions(userId, { type: AGILITY_SESSION_TYPE, ...(dogId ? { dogId } : {}) }).catch(() => []))
    .map(fromLocalRow).filter((s): s is AgilitySession => !!s);
  let remote: AgilitySession[] = [];
  try {
    let q = supabase.from('training_sessions').select('id, type, dog_id, track_data')
      .eq('owner_id', userId).eq('type', AGILITY_SESSION_TYPE);
    if (dogId) q = q.eq('dog_id', dogId);
    const { data, error } = await q.order('started_at', { ascending: false }).limit(300);
    if (!error && Array.isArray(data)) remote = data.map(r => fromRemoteRow(r as unknown as Obj)).filter((s): s is AgilitySession => !!s);
  } catch { /* offline: nur lokal */ }
  const gone = remote.length ? await deletedIds(userId).catch(() => []) : [];
  return mergeSessions(local, remote, gone).filter(s => !dogId || s.data.dogId === dogId);
}

export async function loadAgilitySession(userId: string, id: string): Promise<AgilitySession | null> {
  if (!userId || !id) return null;
  const local = await getLocalTrainingSessionById(id).catch(() => null);
  if (local && local.type === AGILITY_SESSION_TYPE) {
    if (local.deleted_at || local.user_id !== userId) return null;
    const found = fromLocalRow(local);
    if (found) return found;
  }
  try {
    const { data } = await supabase.from('training_sessions').select('id, owner_id, type, track_data').eq('id', id).maybeSingle();
    const row = obj(data);
    if (!row || row.owner_id !== userId) return null;
    return fromRemoteRow(row);
  } catch { return null; }
}
