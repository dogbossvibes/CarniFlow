import { supabase } from '@/lib/supabase';
import { getLocalDb } from '@/lib/localDb/client';
import { createLocalTrainingSession, getLocalTrainingSessionById, getLocalTrainingSessions } from '@/features/training/repositories/localTrainingRepository';
import { enqueueSyncOperation } from '@/features/sync/repositories/syncQueueRepository';
import {
  countMarks, GASSI_CATEGORY, GASSI_SESSION_TYPE, parseDogIds, parseGassiData, parseMarks,
  ROUTE_MODES, parseGassiTraining, type GassiData, type GassiTraining, type MarkKind, type RouteMode, type RouteTuple, type WalkLite,
} from './model';
import { thinRoute } from './thumb';

// Speicher für Spaziergänge. Nutzt die bestehende Tabelle local_training_sessions und
// den bestehenden Sync (training_session/create, idempotenter Upsert), wie Zughund.
// Schutz: Diese Funktionen schreiben NUR Zeilen mit type = 'gassi' und nur
// payload_json.gassi / payload_json.distanceMeters. Fährten, Mantrails, Zughund-Läufe
// und Trainings werden nie verändert.

export interface SaveWalkInput {
  localId: string;      // = walkId aus der Aufnahme (idempotent bei Wiederholung)
  userId: string;
  title: string;
  startedAt: string;
  endedAt: string;
  data: GassiData;
  /** Nur saveManualWalk: Es wird ein bestehender Nachtrag geändert (nicht neu angelegt). */
  edit?: boolean;
}

/** Spaziergang abgeschlossen anlegen (idempotent je localId) und zum Upload vormerken. */
export async function saveLocalWalk(input: SaveWalkInput): Promise<string> {
  const data = parseGassiData(input.data);
  if (!data) throw new Error('GASSI_INVALID_DATA');
  const row = await createLocalTrainingSession({
    local_id: input.localId, user_id: input.userId, dog_id: data.dogIds[0] ?? null,
    type: GASSI_SESSION_TYPE, category: GASSI_CATEGORY, title: input.title.slice(0, 80), status: 'completed',
    started_at: input.startedAt, ended_at: input.endedAt, duration_seconds: data.durationS,
    temperature: data.tempC, notes: data.note,
  });
  const db = await getLocalDb();
  await db.runAsync(
    `update local_training_sessions
       set payload_json = json_set(json_set(coalesce(payload_json, '{}'), '$.gassi', json(?)), '$.distanceMeters', ?),
           updated_at = ?
     where local_id = ? and type = ? and deleted_at is null`,
    JSON.stringify(data), data.distanceM, new Date().toISOString(), row.local_id, GASSI_SESSION_TYPE,
  );
  await enqueueSyncOperation({ entityType: 'training_session', entityLocalId: row.local_id, operation: 'create', priority: 1 });
  return row.local_id;
}

/**
 * Nachgetragenen Spaziergang anlegen oder ändern (idempotent je localId) und zum Upload
 * vormerken. Schutz: ändert nur eigene Zeilen mit type = 'gassi', die selbst nachgetragen
 * sind. Aufgezeichnete Spaziergänge (mit GPS) und alle anderen Sitzungen bleiben unberührt.
 * Eine Zeile, die nur auf dem Server liegt (anderes Gerät), wird lokal unter derselben id
 * angelegt; der Upload ist ein Upsert auf dieselbe Zeile. Weil dieser Upload die ganze
 * Server-Zeile ersetzt, prüft die Funktion vorher selbst, dass dort ein eigener,
 * nachgetragener Spaziergang liegt (nicht nur der Bildschirm davor).
 */
export async function saveManualWalk(input: SaveWalkInput): Promise<string> {
  const data = parseGassiData(input.data);
  if (!data || !data.manual) throw new Error('GASSI_INVALID_DATA');
  const db = await getLocalDb();
  const existing = await db.getFirstAsync<{ type: string | null; user_id: string | null; deleted_at: string | null; payload_json: string | null }>(
    'select type, user_id, deleted_at, payload_json from local_training_sessions where local_id = ?', input.localId);
  if (existing) {
    const old = parseGassiData(parseJson(existing.payload_json).gassi);
    if (existing.type !== GASSI_SESSION_TYPE || existing.user_id !== input.userId || existing.deleted_at || !old?.manual) {
      throw new Error('GASSI_NOT_EDITABLE');
    }
    // Auf einem anderen Gerät gelöscht (Löschvermerk im Konto) und hier nichts offen: nicht
    // per Upload neu entstehen lassen.
    if (await isDeletedElsewhere(input.userId, input.localId)) throw new Error('GASSI_DELETED_ELSEWHERE');
  } else {
    await assertRemoteManualOrAbsent(input.localId, input.userId, !!input.edit);
    await createLocalTrainingSession({
      local_id: input.localId, user_id: input.userId, dog_id: data.dogIds[0] ?? null,
      type: GASSI_SESSION_TYPE, category: GASSI_CATEGORY, title: input.title.slice(0, 80), status: 'completed',
      started_at: input.startedAt, ended_at: input.endedAt, duration_seconds: data.durationS, notes: data.note,
    });
  }
  const res = await db.runAsync(
    `update local_training_sessions
       set dog_id = ?, title = ?, started_at = ?, ended_at = ?, duration_seconds = ?, notes = ?,
           payload_json = json_set(json_set(coalesce(payload_json, '{}'), '$.gassi', json(?)), '$.distanceMeters', ?),
           sync_status = 'pending', updated_at = ?
     where local_id = ? and type = ? and user_id = ? and deleted_at is null`,
    data.dogIds[0] ?? null, input.title.slice(0, 80), input.startedAt, input.endedAt, data.durationS, data.note,
    JSON.stringify(data), data.distanceM, new Date().toISOString(), input.localId, GASSI_SESSION_TYPE, input.userId,
  );
  if (!res.changes) throw new Error('GASSI_NOT_EDITABLE');
  // Upload als idempotenter Upsert der ganzen Zeile (gleicher Weg wie beim Anlegen).
  await enqueueSyncOperation({ entityType: 'training_session', entityLocalId: input.localId, operation: 'create', priority: 1 });
  return input.localId;
}

/**
 * Schutz vor dem lokalen Anlegen unter einer id, die es lokal nicht gibt: Liegt auf dem
 * Server schon eine Zeile mit dieser id, muss sie ein eigener, nachgetragener Spaziergang
 * sein. Sonst würde der Upload eine fremde oder aufgezeichnete Sitzung (Fährte, Training,
 * Spaziergang mit GPS) samt Punkten ersetzen. Ist der Server nicht erreichbar, geht nur
 * das Neuanlegen (frische Zufalls-id); ein Bearbeiten wird abgelehnt.
 */
async function assertRemoteManualOrAbsent(localId: string, userId: string, edit: boolean): Promise<void> {
  let remote: Obj | null = null;
  let failed = false;
  try {
    const res = await supabase.from('training_sessions')
      .select('id, owner_id, type, gassi:track_data->gassi').eq('id', localId).maybeSingle();
    if (res.error) failed = true; else remote = (res.data as unknown as Obj | null) ?? null;
  } catch { failed = true; }
  if (failed) { if (edit) throw new Error('GASSI_NOT_EDITABLE'); return; }
  if (!remote) return;
  const data = parseGassiData(remote.gassi);
  if (remote.owner_id !== userId || remote.type !== GASSI_SESSION_TYPE || !data?.manual) throw new Error('GASSI_NOT_EDITABLE');
}

export interface ManualWalkForEdit { data: GassiData; startedAt: string }

/**
 * Ids der eigenen Gassi-Zeilen, bei denen lokal nichts mehr offen ist: hochgeladen
 * (sync_status = 'synced') und kein wartender oder fehlgeschlagener Upload in der
 * Warteschlange. Nur für diese Zeilen darf der Server-Stand den lokalen ersetzen.
 * Nur lesend.
 */
async function settledWalkIds(userId: string, onlyId?: string): Promise<Set<string>> {
  const db = await getLocalDb();
  const rows = await db.getAllAsync<{ local_id: string }>(
    `select s.local_id from local_training_sessions s
      where s.user_id = ? and s.type = ? and s.deleted_at is null and s.sync_status = 'synced'
        and (? is null or s.local_id = ?)
        and not exists (
          select 1 from sync_queue q
           where q.entity_type = 'training_session' and q.entity_local_id = s.local_id
             and q.status in ('pending', 'processing', 'failed'))`,
    userId, GASSI_SESSION_TYPE, onlyId ?? null, onlyId ?? null);
  return new Set(rows.map(r => r.local_id));
}

async function loadRemoteManualWalk(localId: string, userId: string): Promise<ManualWalkForEdit | null> {
  const { data: remote, error } = await supabase.from('training_sessions')
    .select('id, type, started_at, gassi:track_data->gassi')
    .eq('id', localId).eq('owner_id', userId).eq('type', GASSI_SESSION_TYPE).maybeSingle();
  if (error || !remote) return null;
  const r = remote as unknown as Obj;
  const data = parseGassiData(r.gassi);
  return data?.manual && typeof r.started_at === 'string' ? { data, startedAt: r.started_at } : null;
}

/**
 * Nachgetragenen Spaziergang zum Bearbeiten laden. Nur lesend, nur eigene.
 * Zwei Geräte: Ist die lokale Zeile fertig hochgeladen (nichts offen), kann ein anderes
 * Gerät sie inzwischen geändert haben. Dann wird der Server-Stand geladen, damit das
 * Bearbeiten darauf aufbaut. Ohne Netz oder mit offenem Upload gilt der lokale Stand.
 */
export async function loadManualWalk(localId: string, userId: string): Promise<ManualWalkForEdit | null> {
  if (!localId || !userId) return null;
  const db = await getLocalDb();
  const row = await db.getFirstAsync<{ type: string | null; user_id: string | null; deleted_at: string | null; payload_json: string | null; started_at: string | null }>(
    'select type, user_id, deleted_at, payload_json, started_at from local_training_sessions where local_id = ?', localId);
  if (!row) return loadRemoteManualWalk(localId, userId);
  if (row.type !== GASSI_SESSION_TYPE || row.user_id !== userId || row.deleted_at || !row.started_at) return null;
  const data = parseGassiData(parseJson(row.payload_json).gassi);
  if (!data?.manual) return null;
  const local: ManualWalkForEdit = { data, startedAt: row.started_at };
  const settled = await settledWalkIds(userId, localId).then(ids => ids.has(localId)).catch(() => false);
  if (!settled) return local;
  const remote = await loadRemoteManualWalk(localId, userId).catch(() => null);
  if (remote) return remote;
  // Kein Server-Stand: Nur wenn das Konto einen Löschvermerk hat, gilt der Eintrag als gelöscht.
  if ((await remoteDeletedWalkIds(userId, [localId])).has(localId)) return null;
  return local;
}

/** Wie viele Ids höchstens in einer Abfrage der Löschvermerke stehen. */
const TOMBSTONE_CHUNK = 100;
/** So lange wartet eine Abfrage zum Löschvermerk höchstens; danach gilt «kein Vermerk». */
export const TOMBSTONE_WAIT_MS = 3500;

/** `work` mit Zeitgrenze: Dauert es zu lange oder scheitert es, gilt `fallback`. */
function withinMs<T>(work: Promise<T>, ms: number, fallback: T): Promise<T> {
  return new Promise<T>(resolve => {
    const timer = setTimeout(() => resolve(fallback), ms);
    work.then(v => { clearTimeout(timer); resolve(v); }, () => { clearTimeout(timer); resolve(fallback); });
  });
}

/**
 * Löschvermerke aus dem Konto für die genannten eigenen Gassi-Sitzungen. Ein Vermerk heisst:
 * Diese Sitzung wurde auf dem Server gelöscht (z. B. auf einem anderen Gerät) und seither
 * nicht wieder angelegt. Ohne Netz, bei einem Fehler oder wenn es die Tabelle noch nicht
 * gibt: leer, dann bleibt alles wie bisher sichtbar. Nur lesend.
 */
async function remoteDeletedWalkIds(userId: string, ids: readonly string[]): Promise<Set<string>> {
  if (!userId || !ids.length) return new Set();
  // Mit Zeitgrenze: Bei schlechtem Empfang darf weder die Liste noch das Speichern hängen.
  return withinMs(readDeletedWalkIds(userId, ids), TOMBSTONE_WAIT_MS, new Set<string>());
}

async function readDeletedWalkIds(userId: string, ids: readonly string[]): Promise<Set<string>> {
  const out = new Set<string>();
  try {
    for (let i = 0; i < ids.length; i += TOMBSTONE_CHUNK) {
      const { data, error } = await supabase.from('training_session_tombstones')
        .select('session_id').eq('owner_id', userId).eq('kind', GASSI_SESSION_TYPE).in('session_id', ids.slice(i, i + TOMBSTONE_CHUNK));
      if (error || !Array.isArray(data)) return new Set();
      for (const r of data as { session_id?: unknown }[]) if (typeof r.session_id === 'string') out.add(r.session_id);
    }
  } catch { return new Set(); }
  return out;
}

/**
 * Fertig hochgeladen, lokal nichts offen, im Konto als gelöscht vermerkt UND auf dem Server
 * nachweislich nicht mehr vorhanden (wie in Liste und Laden). Jede Unsicherheit (ohne Netz,
 * Fehler, Zeitgrenze) heisst «nicht gelöscht»: Dann wird wie bisher lokal gespeichert.
 */
async function isDeletedElsewhere(userId: string, localId: string): Promise<boolean> {
  const settled = await settledWalkIds(userId, localId).then(ids => ids.has(localId)).catch(() => false);
  if (!settled) return false;
  if (!(await remoteDeletedWalkIds(userId, [localId])).has(localId)) return false;
  return withinMs(serverRowAbsent(localId), TOMBSTONE_WAIT_MS, false);
}

/** true nur, wenn der Server ohne Fehler antwortet und die Sitzung dort nicht (mehr) steht. */
async function serverRowAbsent(id: string): Promise<boolean> {
  const { data, error } = await supabase.from('training_sessions').select('id').eq('id', id).maybeSingle();
  return !error && !data;
}

/**
 * Spaziergang auf ausdrücklichen Wunsch löschen. Nur eigene Zeilen mit type = 'gassi'.
 * Wie bei den übrigen Sitzungen weich (deleted_at), Löschung beim Server vormerken.
 */
export async function deleteLocalWalk(localId: string, userId: string): Promise<boolean> {
  const db = await getLocalDb();
  const row = await db.getFirstAsync<{ type: string | null; user_id: string | null; deleted_at: string | null }>(
    'select type, user_id, deleted_at from local_training_sessions where local_id = ?', localId);
  const now = new Date().toISOString();
  if (row) {
    if (row.type !== GASSI_SESSION_TYPE || !userId || row.user_id !== userId) return false;
    if (row.deleted_at) return true;
    await db.runAsync(
      `update local_training_sessions
          set deleted_at = ?, sync_status = 'deleted_pending', remote_id = coalesce(remote_id, local_id), updated_at = ?
        where local_id = ? and type = ? and user_id = ? and deleted_at is null`,
      now, now, localId, GASSI_SESSION_TYPE, userId);
    await db.runAsync(
      `update sync_queue set status = 'completed', last_error = 'superseded_by_delete', updated_at = ?
        where entity_type = 'training_session' and entity_local_id = ? and operation in ('create', 'update') and status in ('pending', 'failed')`,
      now, localId);
    await enqueueSyncOperation({ entityType: 'training_session', entityLocalId: localId, operation: 'delete', priority: 1 });
    return true;
  }
  // Nur auf dem Server (z. B. von einem anderen Gerät): direkt dort löschen, nur eigene Gassi-Zeile.
  const { error, count } = await supabase.from('training_sessions')
    .delete({ count: 'exact' }).eq('id', localId).eq('owner_id', userId).eq('type', GASSI_SESSION_TYPE);
  return !error && (count ?? 0) > 0;
}

export interface WalkSummary extends WalkLite {
  marks: Record<MarkKind, number>;
  source: 'local' | 'remote';
  /** Wie viel Route gespeichert wurde (fehlt bei sehr alten Serverzeilen). */
  routeMode?: RouteMode;
  /** Ausgedünnte Route für die kleine Vorschau in der Liste (nur, wenn sie auf dem Gerät liegt). */
  preview?: RouteTuple[][];
  /** «Als Training zählen» (17.12.): Sparte und was geübt wurde. */
  training?: GassiTraining;
}

/** Höchstens so viele Punkte je Vorschau in der Liste. */
export const PREVIEW_POINTS = 60;

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj | null => (v && typeof v === 'object' && !Array.isArray(v) ? v as Obj : null);
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : typeof v === 'string' && Number.isFinite(Number(v)) && Number(v) >= 0 ? Number(v) : 0);
const parseJson = (s: string | null | undefined): Obj => { try { return obj(JSON.parse(s ?? '{}')) ?? {}; } catch { return {}; } };

export function summarizeLocalWalk(row: { local_id: string; dog_id: string | null; started_at: string | null; created_at: string | null; payload_json: string | null; type: string | null; deleted_at: string | null }): WalkSummary | null {
  if (row.type !== GASSI_SESSION_TYPE || row.deleted_at) return null;
  const d = parseGassiData(parseJson(row.payload_json).gassi);
  return {
    id: row.local_id, startedAt: row.started_at ?? row.created_at ?? null, source: 'local',
    dogIds: d?.dogIds.length ? d.dogIds : row.dog_id ? [row.dog_id] : [],
    distanceM: d?.distanceM ?? 0, durationS: d?.durationS ?? 0, marks: countMarks(d?.marks ?? []),
    ...(d?.manual ? { manual: true } : {}),
    ...(d ? { routeMode: d.routeMode } : {}),
    ...(d?.route.some(seg => seg.length >= 2) ? { preview: thinRoute(d.route, PREVIEW_POINTS) } : {}),
    ...(d?.training ? { training: d.training } : {}),
  };
}

/** Serverzeile aus der schlanken Listenabfrage (ohne Route) → Zusammenfassung. */
export function summarizeRemoteWalk(row: Obj): WalkSummary | null {
  if (row.type !== GASSI_SESSION_TYPE || typeof row.id !== 'string') return null;
  const dogIds = parseDogIds(row.dog_ids);
  return {
    id: row.id, source: 'remote',
    startedAt: typeof row.started_at === 'string' ? row.started_at : typeof row.created_at === 'string' ? row.created_at : null,
    dogIds: dogIds.length ? dogIds : typeof row.dog_id === 'string' ? [row.dog_id] : [],
    distanceM: num(row.distance_meters), durationS: num(row.duration_seconds), marks: countMarks(parseMarks(row.marks)),
    ...(row.manual === true ? { manual: true } : {}),
    ...(ROUTE_MODES.includes(row.route_mode as RouteMode) ? { routeMode: row.route_mode as RouteMode } : {}),
    ...(() => { const training = parseGassiTraining(row.training); return training ? { training } : {}; })(),
  };
}

/**
 * Lokale und Server-Liste zusammenführen. Grundsatz: die lokale Zeile gewinnt (sie kann
 * Ungesichertes enthalten). Ausnahme nur für nachgetragene Spaziergänge, die bearbeitbar
 * sind: Steht die id in `settledIds` (lokal nichts offen), gilt der Server-Stand, damit
 * eine Änderung vom anderen Gerät sichtbar wird. Aufgezeichnete Spaziergänge: wie bisher.
 * `deletedElsewhere`: Ids mit Löschvermerk im Konto. Ein nachgetragener Spaziergang, bei dem
 * lokal nichts offen ist und der dort steht, wird nicht mehr gezeigt (die lokale Zeile bleibt
 * unangetastet). Ohne Vermerk bleibt eine lokale Zeile immer stehen.
 */
export function mergeWalks(
  local: readonly WalkSummary[], remote: readonly WalkSummary[], deletedIds: readonly string[] = [],
  settledIds: ReadonlySet<string> = new Set(), deletedElsewhere: ReadonlySet<string> = new Set(),
): WalkSummary[] {
  const byId = new Map<string, WalkSummary>();
  const gone = new Set(deletedIds);
  for (const r of remote) if (!gone.has(r.id)) byId.set(r.id, r);
  for (const l of local) {
    const r = byId.get(l.id);
    if (r?.manual && l.manual && settledIds.has(l.id)) continue;
    if (!r && l.manual && settledIds.has(l.id) && deletedElsewhere.has(l.id)) continue;
    byId.set(l.id, l);
  }
  return [...byId.values()].sort((a, b) => (b.startedAt ?? '').localeCompare(a.startedAt ?? ''));
}

async function deletedWalkIds(userId: string): Promise<string[]> {
  const db = await getLocalDb();
  const rows = await db.getAllAsync<{ local_id: string }>(
    'select local_id from local_training_sessions where user_id = ? and type = ? and deleted_at is not null', userId, GASSI_SESSION_TYPE);
  return rows.map(r => r.local_id);
}

/** Spaziergänge der letzten `days` Tage: lokal zuerst, ergänzt um den Server. Nur lesend. */
export async function listWalks(userId: string, days = 400): Promise<WalkSummary[]> {
  if (!userId) return [];
  const local = (await getLocalTrainingSessions(userId, { type: GASSI_SESSION_TYPE }).catch(() => []))
    .map(summarizeLocalWalk).filter((s): s is WalkSummary => !!s);
  // Vor der Server-Abfrage lesen: Was hier schon «fertig hochgeladen» ist, steht sicher in der Antwort.
  const settled = local.some(l => l.manual) ? await settledWalkIds(userId).catch(() => new Set<string>()) : new Set<string>();
  let remote: WalkSummary[] = [];
  try {
    const since = new Date(Date.now() - days * 86_400_000).toISOString();
    const { data, error } = await supabase.from('training_sessions')
      .select('id, dog_id, type, started_at, created_at, distance_meters, duration_seconds, dog_ids:track_data->gassi->dogIds, marks:track_data->gassi->marks, manual:track_data->gassi->manual, route_mode:track_data->gassi->routeMode, training:track_data->gassi->training')
      .eq('owner_id', userId).eq('type', GASSI_SESSION_TYPE).gte('started_at', since)
      .order('started_at', { ascending: false }).limit(1000);
    if (!error && Array.isArray(data)) remote = data.map(r => summarizeRemoteWalk(r as unknown as Obj)).filter((s): s is WalkSummary => !!s);
  } catch { /* offline: nur lokal */ }
  const deleted = remote.length ? await deletedWalkIds(userId).catch(() => []) : [];
  // Fertig hochgeladene Nachträge, die in der Server-Liste fehlen: im Konto nachsehen, ob sie
  // dort gelöscht wurden (Löschvermerk). Nur dann werden sie nicht mehr gezeigt.
  const onServer = new Set(remote.map(r => r.id));
  const missing = local.filter(l => l.manual && settled.has(l.id) && !onServer.has(l.id)).map(l => l.id);
  const deletedElsewhere = missing.length ? await remoteDeletedWalkIds(userId, missing) : new Set<string>();
  return mergeWalks(local, remote, deleted, settled, deletedElsewhere);
}

export interface WalkDetail {
  id: string;
  startedAt: string | null;
  endedAt: string | null;
  data: GassiData;
  source: 'local' | 'remote';
}

/**
 * Einen eigenen Spaziergang mit Route zum Ansehen laden (17.12.). Nur lesend.
 * Lokal zuerst (kann Ungesichertes enthalten), sonst aus dem Konto (z. B. anderes Gerät).
 * Lokal gelöscht → null (der Server folgt). Fremde oder andere Sitzungen → null.
 */
export async function loadWalkDetail(userId: string, id: string): Promise<WalkDetail | null> {
  if (!userId || !id) return null;
  const local = await getLocalTrainingSessionById(id).catch(() => null);
  if (local && local.type === GASSI_SESSION_TYPE && local.deleted_at) return null;
  if (local && local.type === GASSI_SESSION_TYPE && local.user_id === userId) {
    const data = parseGassiData(parseJson(local.payload_json).gassi);
    if (data) return { id, startedAt: local.started_at ?? local.created_at ?? null, endedAt: local.ended_at ?? null, data, source: 'local' };
  }
  try {
    const { data, error } = await supabase.from('training_sessions')
      .select('id, owner_id, type, started_at, ended_at, created_at, gassi:track_data->gassi')
      .eq('id', id).eq('owner_id', userId).eq('type', GASSI_SESSION_TYPE).maybeSingle();
    const row = obj(data);
    if (error || !row) return null;
    const parsed = parseGassiData(row.gassi);
    if (!parsed) return null;
    const str = (v: unknown) => (typeof v === 'string' ? v : null);
    return { id, startedAt: str(row.started_at) ?? str(row.created_at), endedAt: str(row.ended_at), data: parsed, source: 'remote' };
  } catch { return null; }
}

/**
 * «Als Training zählen» setzen oder entfernen (17.12.). Ändert NUR das Feld
 * payload_json.gassi.training einer eigenen Zeile mit type = 'gassi' und merkt den
 * Upload vor (idempotenter Upsert der ganzen Zeile, wie beim Speichern). Route, Zeiten,
 * Pipi/Kot und alle anderen Sitzungen bleiben unverändert.
 * Liegt der Spaziergang nur im Konto (anderes Gerät), wird er unter derselben id mit den
 * frisch geladenen Daten lokal angelegt, damit der Upload nichts verliert.
 */
export async function setWalkTraining(localId: string, userId: string, training: GassiTraining | null): Promise<boolean> {
  if (!localId || !userId) return false;
  const clean = training ? parseGassiTraining(training) : null;
  if (training && !clean) return false;
  const db = await getLocalDb();
  const row = await db.getFirstAsync<{ type: string | null; user_id: string | null; deleted_at: string | null; payload_json: string | null }>(
    'select type, user_id, deleted_at, payload_json from local_training_sessions where local_id = ?', localId);
  if (row && (row.type !== GASSI_SESSION_TYPE || row.user_id !== userId || row.deleted_at)) return false;
  // Auf einem anderen Gerät gelöscht und hier nichts offen: nicht per Upload neu entstehen lassen.
  if (row && await isDeletedElsewhere(userId, localId)) return false;
  // Ohne lesbare Gassi-Daten (nur im Konto, oder ein früheres Holen brach ab): Stand aus dem Konto holen.
  if (!row || !parseGassiData(parseJson(row.payload_json).gassi)) {
    const remote = await loadWalkDetail(userId, localId);
    if (!remote || remote.source !== 'remote') return false;
    if (!row) await createLocalTrainingSession({
      local_id: localId, user_id: userId, dog_id: remote.data.dogIds[0] ?? null,
      type: GASSI_SESSION_TYPE, category: GASSI_CATEGORY, title: 'Gassi', status: 'completed',
      started_at: remote.startedAt ?? new Date().toISOString(), ended_at: remote.endedAt, duration_seconds: remote.data.durationS,
      temperature: remote.data.tempC, notes: remote.data.note,
    });
    await db.runAsync(
      `update local_training_sessions
          set payload_json = json_set(json_set(case when json_valid(payload_json) then payload_json else '{}' end, '$.gassi', json(?)), '$.distanceMeters', ?)
        where local_id = ? and type = ? and user_id = ? and deleted_at is null`,
      JSON.stringify(remote.data), remote.data.distanceM, localId, GASSI_SESSION_TYPE, userId);
  }
  const res = await db.runAsync(
    `update local_training_sessions
        set payload_json = ${clean ? "json_set(payload_json, '$.gassi.training', json(?))" : "json_remove(payload_json, '$.gassi.training')"},
            sync_status = 'pending', updated_at = ?
      where local_id = ? and type = ? and user_id = ? and deleted_at is null
        and json_valid(payload_json) and json_type(payload_json, '$.gassi') = 'object'`,
    ...(clean ? [JSON.stringify(clean)] : []), new Date().toISOString(), localId, GASSI_SESSION_TYPE, userId);
  if (!res.changes) return false;
  await enqueueSyncOperation({ entityType: 'training_session', entityLocalId: localId, operation: 'create', priority: 1 });
  return true;
}
