import { getLocalDb } from '@/lib/localDb/client';
import { newLocalId, nowIso } from '@/lib/localDb/ids';
import type { LocalTrainingSession, SyncStatus } from '@/features/sync/types/sync';
import {
  TRACK_CANCELLED_CLOSED_KEY, TRACK_LIFECYCLE_KEY, TRACK_LIFECYCLE_SOURCE_KEY, TRACK_LIFECYCLE_UPDATED_KEY, type TrackCancelSource, type TrackLifecycleStatus,
} from '@/features/tracking/store/trackRecovery';

// payload_json = neuer Wert (Parameter 1), aber ein vorhandener lokaler Lifecycle-Marker der
// Zeile wird übernommen (Parameter 2 = derselbe neue Wert, falls keiner vorhanden). Ungültiges
// altes JSON wird nie ausgewertet (json_valid-Schutz) — kein Fehler beim Finalisieren.
// Eine vorhandene Abbruch-Quelle (nur Diagnose) wird mit übernommen; ohne Quelle bleibt das
// Ergebnis identisch zu vorher (kein zusätzlicher Key). Parameter: 3× derselbe neue Wert.
const PRESERVE_LIFECYCLE_SQL =
  `case when json_valid(payload_json) and json_extract(payload_json, '$.${TRACK_LIFECYCLE_KEY}') is not null ` +
  `then case when json_extract(payload_json, '$.${TRACK_LIFECYCLE_SOURCE_KEY}') is not null ` +
  `then json_set(?, '$.${TRACK_LIFECYCLE_KEY}', json_extract(payload_json, '$.${TRACK_LIFECYCLE_KEY}'), ` +
  `'$.${TRACK_LIFECYCLE_UPDATED_KEY}', json_extract(payload_json, '$.${TRACK_LIFECYCLE_UPDATED_KEY}'), ` +
  `'$.${TRACK_LIFECYCLE_SOURCE_KEY}', json_extract(payload_json, '$.${TRACK_LIFECYCLE_SOURCE_KEY}')) ` +
  `else json_set(?, '$.${TRACK_LIFECYCLE_KEY}', json_extract(payload_json, '$.${TRACK_LIFECYCLE_KEY}'), ` +
  `'$.${TRACK_LIFECYCLE_UPDATED_KEY}', json_extract(payload_json, '$.${TRACK_LIFECYCLE_UPDATED_KEY}')) end else ? end`;
// Mantrailing (Spec 02): Angaben unter payload_json.mantrail überstehen das Lege-Finalize
// (vor dem Start erfasst: Geruchsträger, Umgebung, Wind). IGP-Fährten haben diesen Schlüssel
// nie → für sie bleibt das Ergebnis exakt PRESERVE_LIFECYCLE_SQL (dieselben drei Platzhalter, je Zweig einmal).
const PRESERVE_MANTRAIL_SQL =
  `case when json_valid(payload_json) and json_type(payload_json, '$.mantrail') = 'object' ` +
  `then json_set(${PRESERVE_LIFECYCLE_SQL}, '$.mantrail', json(json_extract(payload_json, '$.mantrail'))) ` +
  `else ${PRESERVE_LIFECYCLE_SQL} end`;

// Lokales Repository für Trainingseinheiten/Fährten-Sessions (SQLite = primäre Quelle).

export interface NewLocalTrainingSession {
  local_id?: string;   // führende UUID (clientseitig beim Start erzeugt); ohne → newLocalId()
  user_id: string;
  dog_id?: string | null;
  category?: string | null;
  type?: string;
  status?: string;
  title?: string | null;
  notes?: string | null;
  score?: number | null;
  visibility?: string | null;
  started_at?: string | null;
  ended_at?: string | null;
  duration_seconds?: number | null;
  location_name?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  temperature?: number | null;
  weather_condition?: string | null;
  wind_speed?: number | null;
  humidity?: number | null;
  surface_types?: string[] | null;
  terrain_conditions?: string[] | null;
}

export async function createLocalTrainingSession(input: NewLocalTrainingSession): Promise<LocalTrainingSession> {
  const db = await getLocalDb();
  const ts = nowIso();
  const row: LocalTrainingSession = {
    local_id: input.local_id ?? newLocalId(), remote_id: null,
    user_id: input.user_id, dog_id: input.dog_id ?? null, category: input.category ?? 'IGP',
    type: input.type ?? 'track', status: input.status ?? 'active', title: input.title ?? 'Fährte',
    notes: input.notes ?? null, score: input.score ?? null, visibility: input.visibility ?? null,
    started_at: input.started_at ?? ts, ended_at: input.ended_at ?? null, duration_seconds: input.duration_seconds ?? null,
    location_name: input.location_name ?? null, latitude: input.latitude ?? null, longitude: input.longitude ?? null,
    temperature: input.temperature ?? null, weather_condition: input.weather_condition ?? null,
    wind_speed: input.wind_speed ?? null, humidity: input.humidity ?? null,
    surface_types: input.surface_types ? JSON.stringify(input.surface_types) : null,
    terrain_conditions: input.terrain_conditions ? JSON.stringify(input.terrain_conditions) : null,
    created_at: ts, updated_at: ts, deleted_at: null,
    sync_status: 'pending', sync_attempts: 0, last_sync_error: null, last_synced_at: null,
    dirty_fields: null, payload_json: null,
  };
  await db.runAsync(
    // `or ignore`: bei identischer local_id (z. B. Doppeltipp-Start mit derselben
    // clientUuid) idempotent — kein Duplikat, kein Überschreiben.
    `insert or ignore into local_training_sessions (
      local_id, remote_id, user_id, dog_id, category, type, status, title, notes, score, visibility,
      started_at, ended_at, duration_seconds, location_name, latitude, longitude, temperature,
      weather_condition, wind_speed, humidity, surface_types, terrain_conditions, created_at, updated_at,
      deleted_at, sync_status, sync_attempts, last_sync_error, last_synced_at, dirty_fields, payload_json
    ) values (${Array(32).fill('?').join(',')})`,
    row.local_id, row.remote_id, row.user_id, row.dog_id, row.category, row.type, row.status, row.title, row.notes, row.score, row.visibility,
    row.started_at, row.ended_at, row.duration_seconds, row.location_name, row.latitude, row.longitude, row.temperature,
    row.weather_condition, row.wind_speed, row.humidity, row.surface_types, row.terrain_conditions, row.created_at, row.updated_at,
    row.deleted_at, row.sync_status, row.sync_attempts, row.last_sync_error, row.last_synced_at, row.dirty_fields, row.payload_json,
  );
  return row;
}

export async function updateLocalTrainingSession(localId: string, patch: Partial<NewLocalTrainingSession & { status: string; ended_at: string | null; duration_seconds: number | null; score: number | null; notes: string | null }>): Promise<void> {
  const db = await getLocalDb();
  const map: Record<string, any> = { ...patch };
  if ('surface_types' in patch) map.surface_types = patch.surface_types ? JSON.stringify(patch.surface_types) : null;
  if ('terrain_conditions' in patch) map.terrain_conditions = patch.terrain_conditions ? JSON.stringify(patch.terrain_conditions) : null;
  const keys = Object.keys(map);
  if (keys.length === 0) return;
  const sets = keys.map(k => `${k}=?`).join(', ');
  await db.runAsync(
    `update local_training_sessions set ${sets}, updated_at=?, sync_status=case when sync_status='synced' then 'pending' else sync_status end where local_id=?`,
    ...keys.map(k => map[k]), nowIso(), localId,
  );
}

// Gelegte Fährte lokal abschliessen (durabler Erfolg, unabhängig vom Remote-Save).
// Summary/Segmente wandern in payload_json (kein Schema-Change); sync_status bleibt
// unverändert (= 'pending'), damit P-SAVE2 die Session zum Upload aufgreift.
export async function finalizeLocalTrainingSession(localId: string, input: {
  endedAt: string;
  durationSeconds: number | null;
  distanceMeters?: number | null;
  articlesTotal?: number | null;
  cornersTotal?: number | null;
  gpsQualityAverage?: number | null;
  segments?: unknown;
  manualAngleGeometry?: unknown;
  layContinuity?: unknown;
  status?: string;
}): Promise<void> {
  const db = await getLocalDb();
  const payload = JSON.stringify({
    distanceMeters:    input.distanceMeters ?? null,
    articlesTotal:     input.articlesTotal ?? null,
    cornersTotal:      input.cornersTotal ?? null,
    gpsQualityAverage: input.gpsQualityAverage ?? null,
    segments:          input.segments ?? null,
    ...(input.layContinuity ? { layContinuity: input.layContinuity } : {}),
    ...(input.manualAngleGeometry ? { manualAngleGeometry: input.manualAngleGeometry } : {}),
  });
  // Ein inzwischen gesetzter lokaler Lifecycle-Marker (Abbruch / „Ohne App abgeschlossen")
  // darf durch diese Lay-Finalisierung nicht verloren gehen — finish() läuft asynchron und
  // kann NACH einem schnellen Abbruch schreiben. Die Übernahme passiert ATOMAR in derselben
  // UPDATE-Anweisung (kein Lese-/Schreibfenster). Sonst bleibt alles wie bisher: die
  // Lay-Summary wird vollständig gesetzt.
  await db.runAsync(
    `update local_training_sessions set status=?, ended_at=?, duration_seconds=?, payload_json=${PRESERVE_MANTRAIL_SQL}, updated_at=? where local_id=?`,
    input.status ?? 'completed', input.endedAt, input.durationSeconds ?? null, payload, payload, payload, payload, payload, payload, nowIso(), localId,
  );
}

// Absuche-/Run-Ergebnis lokal dauerhaft in payload_json.run ablegen (durabler Erfolg,
// unabhängig vom Remote-Save). Read-merge-write: die bestehende Lay-Summary
// (payload_json vom Legen-Finalize) bleibt erhalten. Kein Schema-Change.
export async function finalizeLocalTrackRun(sessionLocalId: string, run: Record<string, unknown>, assertScope?: () => void): Promise<void> {
  const db = await getLocalDb();
  const row = await db.getFirstAsync<{ payload_json: string | null }>(
    `select payload_json from local_training_sessions where local_id=?`, sessionLocalId,
  );
  assertScope?.();
  let payload: Record<string, unknown> = {};
  if (row?.payload_json) { try { payload = JSON.parse(row.payload_json) ?? {}; } catch { payload = {}; } }
  if (payload.trackTransferReceipt != null) {
    await db.runAsync(
      `update local_training_sessions set payload_json=json_set(payload_json, '$.run', json(?)), updated_at=?, sync_status=case when sync_status='synced' then 'pending' else sync_status end where local_id=?`,
      JSON.stringify(run), nowIso(), sessionLocalId,
    );
    return;
  }
  payload.run = run;
  // Eine bereits synchronisierte Session hat mit dem neuen Run frische lokale Daten →
  // zurück auf 'pending', damit RUN-SAVE2 sie erneut hochlädt (erst nach Run + Punkten
  // wieder 'synced'). Andere Zustände (pending/failed) bleiben unverändert.
  await db.runAsync(
    `update local_training_sessions set payload_json=?, updated_at=?, sync_status=case when sync_status='synced' then 'pending' else sync_status end where local_id=?`,
    JSON.stringify(payload), nowIso(), sessionLocalId,
  );
}

// Endgültigen lokalen Lifecycle einer gelegten Fährte dauerhaft vermerken:
//   'cancelled'             bewusst abgebrochen
//   'completed_without_app' ohne ANYVO abgesucht („Ohne App abgeschlossen")
// Damit bietet die Recovery (trackRecovery.ts) sie nie wieder zum Fortsetzen an, auch
// wenn der Pending-Puffer fehlt. `status` bleibt unverändert ('completed' = Lege-Session
// gespeichert); json_set erhält ALLE übrigen payload-Felder (Lay-Summary/Run/Bewertung/
// Segmente); sync_status bleibt unberührt (der Remote-Sync liest diese Felder nicht).
// Atomar in EINER Anweisung, nur für genau diese Session UND diesen Hund; idempotent.
// false, wenn keine Zeile passt (Session fehlt oder anderer Hund).
// `source` (optional, nur Diagnose) hält fest, WODURCH der Abschluss gesetzt wurde.
export async function setLocalTrackLifecycle(sessionLocalId: string, dogId: string, status: TrackLifecycleStatus, source: string | null = null): Promise<boolean> {
  const db = await getLocalDb();
  const base = `case when json_valid(payload_json) then payload_json else '{}' end`;
  const res = source
    ? await db.runAsync(
      `update local_training_sessions set payload_json=json_set(${base}, '$.${TRACK_LIFECYCLE_KEY}', ?, '$.${TRACK_LIFECYCLE_UPDATED_KEY}', ?, '$.${TRACK_LIFECYCLE_SOURCE_KEY}', ?) where local_id=? and dog_id=?`,
      status, nowIso(), source, sessionLocalId, dogId,
    )
    : await db.runAsync(
      `update local_training_sessions set payload_json=json_set(${base}, '$.${TRACK_LIFECYCLE_KEY}', ?, '$.${TRACK_LIFECYCLE_UPDATED_KEY}', ?) where local_id=? and dog_id=?`,
      status, nowIso(), sessionLocalId, dogId,
    );
  return (res?.changes ?? 0) > 0;
}

// „Fährte wieder öffnen" (bewusste Nutzeraktion): entfernt AUSSCHLIESSLICH den Abbruch-Marker
// 'cancelled' (Status, Zeitpunkt, Quelle) dieser Session UND dieses Hundes. Ein anderer Abschluss
// (completed_without_app) bleibt unberührt; Punkte, Marker, Bewertung, Lay-Summary bleiben.
// Atomar in EINER Anweisung; false, wenn kein passender Abbruch vorliegt.
export async function clearLocalTrackCancelled(sessionLocalId: string, dogId: string): Promise<boolean> {
  const db = await getLocalDb();
  const res = await db.runAsync(
    `update local_training_sessions set payload_json=json_remove(payload_json, '$.${TRACK_LIFECYCLE_KEY}', '$.${TRACK_LIFECYCLE_UPDATED_KEY}', '$.${TRACK_LIFECYCLE_SOURCE_KEY}') ` +
    `where local_id=? and dog_id=? and json_valid(payload_json) and json_extract(payload_json, '$.${TRACK_LIFECYCLE_KEY}')='cancelled' ` +
    // Bewusst «abgeschlossen» (gültiger Abschluss nach dem Abbruch): nicht mehr wieder öffnen.
    // (NULL-sicher: ohne Abschluss-Schlüssel bleibt die Bedingung wahr.)
    `and (coalesce(json_type(payload_json, '$.${TRACK_CANCELLED_CLOSED_KEY}'), '') <> 'text' ` +
    `or json_extract(payload_json, '$.${TRACK_CANCELLED_CLOSED_KEY}') < coalesce(json_extract(payload_json, '$.${TRACK_LIFECYCLE_UPDATED_KEY}'), ''))`,
    sessionLocalId, dogId,
  );
  return (res?.changes ?? 0) > 0;
}

// «Abschliessen» einer abgebrochenen Fährte (bewusste Nutzeraktion): ergänzt AUSSCHLIESSLICH den
// Zeitpunkt TRACK_CANCELLED_CLOSED_KEY. Der Abbruch-Marker (Status/Zeitpunkt/Quelle) bleibt, ebenso
// Punkte, Marker, Gegenstände, Absuche, Bewertung und alle übrigen payload-Felder (json_set).
// Nur bei gültigem JSON (nie durch '{}' ersetzen), nur für einen vorhandenen Abbruch dieser Session
// UND dieses Hundes, nur nach abgeschlossenem Legen (ended_at gesetzt — das Lege-Finalize schreibt
// payload_json danach nicht mehr neu). sync_status bleibt unberührt (der Remote-Sync liest den
// Schlüssel nicht); offline-fähig. Idempotent (ein erneuter Aufruf setzt nur den Zeitpunkt neu).
export async function closeLocalCancelledTrack(sessionLocalId: string, dogId: string): Promise<boolean> {
  const db = await getLocalDb();
  const res = await db.runAsync(
    `update local_training_sessions set payload_json=json_set(payload_json, '$.${TRACK_CANCELLED_CLOSED_KEY}', ?) ` +
    `where local_id=? and dog_id=? and ended_at is not null and deleted_at is null and json_valid(payload_json) ` +
    `and json_extract(payload_json, '$.${TRACK_LIFECYCLE_KEY}')='cancelled'`,
    nowIso(), sessionLocalId, dogId,
  );
  return (res?.changes ?? 0) > 0;
}

export function markLocalTrackCancelled(sessionLocalId: string, dogId: string, source: TrackCancelSource | null = null): Promise<boolean> {
  return setLocalTrackLifecycle(sessionLocalId, dogId, 'cancelled', source);
}

/** Remove only the automatic search detection, never the laid reference marker. */
export async function dismissLocalAutoDwellDetection(sessionLocalId: string, objectId: string): Promise<boolean> {
  const db = await getLocalDb();
  const row = await db.getFirstAsync<{ payload_json: string | null }>(
    `select payload_json from local_training_sessions where local_id=?`, sessionLocalId,
  );
  if (!row?.payload_json) return false;
  let payload: Record<string, any>;
  try { payload = JSON.parse(row.payload_json); } catch { return false; }
  const run = payload.run;
  if (!run || !Array.isArray(run.object_detections)) return false;
  const detection = run.object_detections.find((d: any) => d?.id === objectId && d?.source === 'auto_dwell');
  if (!detection) return false;
  detection.user_override = true;
  if (payload.trackTransferReceipt) {
    const index = run.object_detections.indexOf(detection);
    const result = await db.runAsync(
      `update local_training_sessions set payload_json=json_set(payload_json, ?, json('true')), updated_at=?, sync_status='pending' where local_id=? and json_extract(payload_json, ?) = ?`,
      `$.run.object_detections[${index}].user_override`, nowIso(), sessionLocalId, `$.run.object_detections[${index}].id`, objectId,
    );
    return (result?.changes ?? 0) > 0;
  }
  await db.runAsync(
    `update local_training_sessions set payload_json=?, updated_at=?, sync_status=case when sync_status='synced' then 'pending' else sync_status end where local_id=?`,
    JSON.stringify(payload), nowIso(), sessionLocalId,
  );
  return true;
}

export async function updateLocalTrackEvaluation(localId: string, input: {
  score: number;
  notes: string | null;
  legs?: { name: string; score: number; max: number }[];
}): Promise<void> {
  const db = await getLocalDb();
  const row = await db.getFirstAsync<{ payload_json: string | null }>(
    `select payload_json from local_training_sessions where local_id=?`, localId,
  );
  let payload: Record<string, unknown> = {};
  if (row?.payload_json) { try { payload = JSON.parse(row.payload_json) ?? {}; } catch { payload = {}; } }
  payload.score = input.score;
  if (input.legs) payload.legs = input.legs;
  payload.evaluated_at = nowIso();
  await db.runAsync(
    `update local_training_sessions set score=?, notes=?, payload_json=?, updated_at=?, sync_status=case when sync_status='synced' then 'pending' else sync_status end where local_id=?`,
    input.score, input.notes, JSON.stringify(payload), nowIso(), localId,
  );
}

export async function markTrainingAsDeleted(localId: string): Promise<void> {
  // Fence only the new diagnostic sidecar; source training/GPS deletion stays unchanged.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { beginSupportProvenanceDeletion } = require('@/features/tracking/utils/supportProvenanceStore') as typeof import('@/features/tracking/utils/supportProvenanceStore');
  const provenance = beginSupportProvenanceDeletion([localId]);
  try {
    // Capture identity before any async work, including opening the primary DB.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { gpsCaptureScope } = require('@/features/tracking/storage/gpsCaptureScope') as typeof import('@/features/tracking/storage/gpsCaptureScope');
    const scope = gpsCaptureScope();
    const check = () => {
      const current = gpsCaptureScope();
      if (current.userId !== scope.userId || current.epoch !== scope.epoch) throw new Error('RAW_ACCOUNT_CHANGED');
    };
    const db = await getLocalDb();
    check();
    const parent = await db.getFirstAsync<{ user_id: string | null; remote_id: string | null }>(
      'select user_id,remote_id from local_training_sessions where local_id=?', localId);
    check();
    if (!parent) return;
    if (parent.user_id) {
      if (scope.userId !== parent.user_id) throw new Error('RAW_ACCOUNT_CHANGED');
      // Keep the parent visible and retryable if cleanup fails. Raw tombstones are
      // idempotent; a later primary-write failure can safely retry this same action.
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { deleteGpsCaptures } = require('@/features/tracking/storage/gpsCapture') as typeof import('@/features/tracking/storage/gpsCapture');
      await deleteGpsCaptures(localId);
      check();
      if (parent.remote_id && parent.remote_id !== localId) await deleteGpsCaptures(parent.remote_id);
      check();
    }
    await db.runAsync(`update local_training_sessions set deleted_at=?, sync_status='deleted_pending', updated_at=? where local_id=? and user_id is ?`, nowIso(), nowIso(), localId, parent.user_id);
    check();
    await provenance.commit();
  } finally { provenance.cancel(); }
}

export async function getLocalTrainingSessions(userId: string, opts: { type?: string; dogId?: string } = {}): Promise<LocalTrainingSession[]> {
  const db = await getLocalDb();
  let sql = `select * from local_training_sessions where user_id=? and deleted_at is null`;
  const args: any[] = [userId];
  if (opts.type) { sql += ` and type=?`; args.push(opts.type); }
  if (opts.dogId) { sql += ` and dog_id=?`; args.push(opts.dogId); }
  sql += ` order by coalesce(started_at, created_at) desc`;
  return db.getAllAsync<LocalTrainingSession>(sql, ...args);
}

export async function getLocalTrainingSessionById(localId: string): Promise<LocalTrainingSession | null> {
  const db = await getLocalDb();
  return (await db.getFirstAsync<LocalTrainingSession>(`select * from local_training_sessions where local_id=?`, localId)) ?? null;
}

export async function updateTrainingSyncStatus(localId: string, status: SyncStatus, error?: string | null): Promise<void> {
  const db = await getLocalDb();
  await db.runAsync(
    `update local_training_sessions set sync_status=?, last_sync_error=?, sync_attempts=sync_attempts+(case when ?='failed' then 1 else 0 end),
       last_synced_at=case when ?='synced' then ? else last_synced_at end where local_id=?`,
    status, error ?? null, status, status, nowIso(), localId,
  );
}

export async function setTrainingRemoteId(localId: string, remoteId: string): Promise<void> {
  const db = await getLocalDb();
  await db.runAsync(`update local_training_sessions set remote_id=?, sync_status='synced', last_synced_at=? where local_id=?`, remoteId, nowIso(), localId);
  // Kind-Datensätze mit der neuen remote_id verknüpfen.
  await db.runAsync(`update local_track_points set session_remote_id=? where session_local_id=?`, remoteId, localId);
  await db.runAsync(`update local_track_markers set session_remote_id=? where session_local_id=?`, remoteId, localId);
  await db.runAsync(`update local_media_files set session_remote_id=? where session_local_id=?`, remoteId, localId);
}
