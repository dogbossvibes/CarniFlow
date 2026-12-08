import { getLocalDb } from '@/lib/localDb/client';
import { createLocalTrainingSession } from '@/features/training/repositories/localTrainingRepository';
import { enqueueSyncOperation } from '@/features/sync/repositories/syncQueueRepository';
import {
  parseDogCheck, parseZughundData, ZUGHUND_CATEGORY, ZUGHUND_SESSION_TYPE, type DogCheck, type ZughundData,
} from './model';

// Lokaler Speicher für Zughund-Läufe. Nutzt die bestehende Tabelle
// local_training_sessions und den bestehenden Sync (training_session/create, ein
// idempotenter Upsert). Schutz: Diese Funktionen schreiben NUR Zeilen mit
// type = 'zughund' und nur payload_json.zughund / payload_json.distanceMeters.
// Fährten und Mantrails werden nie verändert.

export interface SaveZughundRunInput {
  localId: string;          // = Lauf-ID aus der Aufnahme (idempotent bei Wiederholung)
  userId: string;
  title: string;            // Anzeigename der Disziplin
  startedAt: string;
  endedAt: string;
  data: ZughundData;
}

/** Lauf abgeschlossen anlegen (idempotent je localId) und zum Upload vormerken. */
export async function saveLocalZughundRun(input: SaveZughundRunInput): Promise<string> {
  const data = parseZughundData(input.data);
  if (!data) throw new Error('ZUGHUND_INVALID_DATA');
  const row = await createLocalTrainingSession({
    local_id: input.localId, user_id: input.userId, dog_id: data.dogIds[0] ?? null,
    type: ZUGHUND_SESSION_TYPE, category: ZUGHUND_CATEGORY, title: input.title.slice(0, 80), status: 'completed',
    started_at: input.startedAt, ended_at: input.endedAt, duration_seconds: data.durationS,
    temperature: data.heat?.tempC ?? null, humidity: data.heat?.humidity ?? null,
    surface_types: data.surfaces.length ? data.surfaces : null,
  });
  const db = await getLocalDb();
  await db.runAsync(
    `update local_training_sessions
       set payload_json = json_set(json_set(coalesce(payload_json, '{}'), '$.zughund', json(?)), '$.distanceMeters', ?),
           updated_at = ?
     where local_id = ? and type = ? and deleted_at is null`,
    JSON.stringify(data), data.distanceM, new Date().toISOString(), row.local_id, ZUGHUND_SESSION_TYPE,
  );
  await enqueueSyncOperation({ entityType: 'training_session', entityLocalId: row.local_id, operation: 'create', priority: 1 });
  return row.local_id;
}

/** Liest die Zughund-Angaben einer lokalen Sitzung (null bei anderem Typ). */
export async function getLocalZughundData(localId: string): Promise<ZughundData | null> {
  const db = await getLocalDb();
  const row = await db.getFirstAsync<{ type: string | null; payload_json: string | null }>(
    'select type, payload_json from local_training_sessions where local_id = ? and deleted_at is null', localId);
  if (!row || row.type !== ZUGHUND_SESSION_TYPE || !row.payload_json) return null;
  try { return parseZughundData(JSON.parse(row.payload_json)?.zughund); } catch { return null; }
}

/**
 * Hundecheck ersetzen (z. B. nachdem ein Eintrag in die Gesundheitsakte übernommen wurde).
 * Setzt nur $.zughund.checks, merkt die Zeile erneut zum Upload vor. Nur type = 'zughund'.
 */
export async function setLocalZughundChecks(localId: string, checks: readonly DogCheck[]): Promise<boolean> {
  const clean = checks.map(parseDogCheck).filter((c): c is DogCheck => !!c);
  const db = await getLocalDb();
  const result = await db.runAsync(
    `update local_training_sessions
       set payload_json = json_set(payload_json, '$.zughund.checks', json(?)),
           updated_at = ?,
           sync_status = case when sync_status = 'synced' then 'pending' else sync_status end
     where local_id = ? and type = ? and deleted_at is null
       and json_valid(payload_json) and json_type(payload_json, '$.zughund') = 'object'`,
    JSON.stringify(clean), new Date().toISOString(), localId, ZUGHUND_SESSION_TYPE,
  );
  const changed = (result?.changes ?? 0) > 0;
  if (changed) await enqueueSyncOperation({ entityType: 'training_session', entityLocalId: localId, operation: 'create', priority: 1 });
  return changed;
}

/**
 * Lauf auf ausdrücklichen Wunsch löschen. Nur eigene Zeilen mit type = 'zughund'.
 * Wie bei den übrigen Trainings: weich als gelöscht markieren (deleted_at), noch nicht
 * hochgeladene Stände dieses Laufs nicht mehr hochladen und die Löschung beim Server
 * vormerken. remote_id ist bei Trainings immer die lokale ID, darum wird sie gesetzt,
 * damit die Löschung auch nach einem verlorenen Upload-ACK beim Server ankommt.
 * Einträge in der Gesundheitsakte bleiben unberührt.
 */
export async function deleteLocalZughundRun(localId: string, userId: string): Promise<boolean> {
  const db = await getLocalDb();
  const row = await db.getFirstAsync<{ type: string | null; user_id: string | null; deleted_at: string | null }>(
    'select type, user_id, deleted_at from local_training_sessions where local_id = ?', localId);
  if (!row || row.type !== ZUGHUND_SESSION_TYPE || !userId || row.user_id !== userId) return false;
  if (row.deleted_at) return true;
  const now = new Date().toISOString();
  await db.runAsync(
    `update local_training_sessions
        set deleted_at = ?, sync_status = 'deleted_pending', remote_id = coalesce(remote_id, local_id), updated_at = ?
      where local_id = ? and type = ? and user_id = ? and deleted_at is null`,
    now, now, localId, ZUGHUND_SESSION_TYPE, userId);
  await db.runAsync(
    `update sync_queue set status = 'completed', last_error = 'superseded_by_delete', updated_at = ?
      where entity_type = 'training_session' and entity_local_id = ? and operation in ('create', 'update') and status in ('pending', 'failed')`,
    now, localId);
  await enqueueSyncOperation({ entityType: 'training_session', entityLocalId: localId, operation: 'delete', priority: 1 });
  return true;
}

/** IDs der auf diesem Gerät gelöschten Läufe (damit die Serverkopie bis zum Sync nicht wieder auftaucht). */
export async function getDeletedZughundIds(userId: string): Promise<string[]> {
  const db = await getLocalDb();
  const rows = await db.getAllAsync<{ local_id: string }>(
    'select local_id from local_training_sessions where user_id = ? and type = ? and deleted_at is not null', userId, ZUGHUND_SESSION_TYPE);
  return rows.map(r => r.local_id);
}
