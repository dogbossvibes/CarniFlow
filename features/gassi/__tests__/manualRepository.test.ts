import { DatabaseSync } from 'node:sqlite';
import { MIGRATIONS } from '@/lib/localDb/migrations';

// Nachtragen mit echten lokalen Migrationen in In-Memory-SQLite (wie Agility/Zughund).
let mockDb: DatabaseSync;
const mockEnqueue = jest.fn(async (_op?: unknown) => undefined);
const mockRemote: { row: unknown; error: unknown; list: unknown[]; tombstones: string[]; tombstoneError: unknown; tombstoneHang: boolean } = { row: null, error: null, list: [], tombstones: [], tombstoneError: null, tombstoneHang: false };
jest.mock('expo-crypto', () => ({ randomUUID: () => '00000000-0000-4000-8000-000000000001' }));
jest.mock('@/features/tracking/storage/gpsCaptureScope', () => ({ invalidateGpsCaptures: jest.fn() }));
jest.mock('@/features/sync/repositories/syncQueueRepository', () => ({ enqueueSyncOperation: (op: unknown) => mockEnqueue(op) }));
jest.mock('@/lib/supabase', () => {
  const q: any = {};
  for (const k of ['select', 'eq', 'order', 'gte']) q[k] = () => q;
  q.limit = async () => ({ data: mockRemote.list, error: null });
  q.maybeSingle = async () => ({ data: mockRemote.error ? null : mockRemote.row, error: mockRemote.error });
  // Löschvermerke: eigene Kette, Antwort nach .in(...).
  const t: any = {};
  for (const k of ['select', 'eq']) t[k] = () => t;
  t.in = async (_col: string, ids: string[]) => (mockRemote.tombstoneHang ? new Promise(() => {}) : mockRemote.tombstoneError
    ? { data: null, error: mockRemote.tombstoneError }
    : { data: mockRemote.tombstones.filter(id => ids.includes(id)).map(session_id => ({ session_id })), error: null });
  return { supabase: { from: (table: string) => (table === 'training_session_tombstones' ? t : q) } };
});
jest.mock('expo-sqlite', () => ({ openDatabaseAsync: async () => ({
  execAsync: async (sql: string) => mockDb.exec(sql),
  getAllAsync: async (sql: string, ...args: any[]) => mockDb.prepare(sql).all(...args),
  getFirstAsync: async (sql: string, ...args: any[]) => mockDb.prepare(sql).get(...args),
  runAsync: async (sql: string, ...args: any[]) => mockDb.prepare(sql).run(...args),
}) }));

import { listWalks, loadManualWalk, mergeWalks, saveLocalWalk, saveManualWalk, setWalkTraining, TOMBSTONE_WAIT_MS, type WalkSummary } from '../repository';
import { buildManualWalk } from '../model';

const NOW = new Date(2026, 11, 13, 21, 0).getTime();
const row = (id: string) => mockDb.prepare('select * from local_training_sessions where local_id=?').get(id) as any;
const built = (over: Partial<Parameters<typeof buildManualWalk>[0]> = {}) => {
  const r = buildManualWalk({ dogIds: ['dog-1'], startMs: new Date(2026, 11, 12, 18, 30).getTime(), durationMin: 45, km: 2.5, pee: 1, poo: 0, note: null, ...over }, NOW);
  if (!r.ok) throw new Error(r.error);
  return r;
};
const save = (id: string, r = built(), userId = 'owner') =>
  saveManualWalk({ localId: id, userId, title: 'Spaziergang (nachgetragen)', startedAt: r.startedAt, endedAt: r.endedAt, data: r.data });

beforeEach(() => {
  mockDb = new DatabaseSync(':memory:');
  mockDb.exec('create table local_schema_migrations(version integer primary key, applied_at text)');
  for (const m of MIGRATIONS) { mockDb.exec(m.sql); mockDb.prepare('insert into local_schema_migrations(version) values (?)').run(m.version); }
  mockDb.exec(`insert into local_training_sessions(local_id,user_id,dog_id,type,category,title,payload_json,sync_status,created_at,updated_at)
    values ('igp-1','owner','dog-1','track','IGP','Fährte','{"distanceMeters":300}','synced','t','t');`);
  mockEnqueue.mockClear();
  mockRemote.row = null;
  mockRemote.error = null;
  mockRemote.list = [];
  mockRemote.tombstones = [];
  mockRemote.tombstoneError = null;
  mockRemote.tombstoneHang = false;
});
afterEach(() => mockDb.close());

describe('Gassi nachtragen lokal', () => {
  it('legt einen gekennzeichneten Spaziergang an und merkt ihn zum Upload vor', async () => {
    await save('m-1');
    expect(row('m-1')).toMatchObject({ type: 'gassi', category: 'Gassi', status: 'completed', dog_id: 'dog-1', duration_seconds: 2700, sync_status: 'pending' });
    const p = JSON.parse(row('m-1').payload_json);
    expect(p.gassi).toMatchObject({ manual: true, distanceM: 2500, route: [] });
    expect(p.distanceMeters).toBe(2500);
    expect(mockEnqueue).toHaveBeenCalledWith({ entityType: 'training_session', entityLocalId: 'm-1', operation: 'create', priority: 1 });
    const list = await listWalks('owner');
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ id: 'm-1', manual: true, distanceM: 2500, durationS: 2700 });
  });

  it('Bearbeiten ändert dieselbe Zeile (Tag, Dauer, Hunde), kein Duplikat, Fährte unberührt', async () => {
    await save('m-1');
    const r = built({ startMs: new Date(2026, 11, 10, 7, 0).getTime(), durationMin: 60, km: null, dogIds: ['dog-2', 'dog-1'], note: 'Feld' });
    await save('m-1', r);
    expect(mockDb.prepare("select count(*) n from local_training_sessions where type='gassi'").get()).toEqual({ n: 1 });
    expect(row('m-1')).toMatchObject({ dog_id: 'dog-2', duration_seconds: 3600, started_at: r.startedAt, notes: 'Feld' });
    expect(JSON.parse(row('m-1').payload_json).gassi).toMatchObject({ distanceM: 0, dogIds: ['dog-2', 'dog-1'] });
    expect(row('igp-1')).toMatchObject({ payload_json: '{"distanceMeters":300}', sync_status: 'synced' });
    expect((await loadManualWalk('m-1', 'owner'))?.data.note).toBe('Feld');
  });

  it('überschreibt nie einen aufgezeichneten Spaziergang, eine Fährte oder eine fremde Zeile', async () => {
    await saveLocalWalk({
      localId: 'gps-1', userId: 'owner', title: 'Gassi', startedAt: '2026-12-12T10:00:00.000Z', endedAt: '2026-12-12T10:30:00.000Z',
      data: { version: 1, dogIds: ['dog-1'], distanceM: 1800, durationS: 1800, tempC: null, routeMode: 'none', route: [], homeCut: false, marks: [], note: null },
    });
    const before = row('gps-1').payload_json;
    await expect(save('gps-1')).rejects.toThrow('GASSI_NOT_EDITABLE');
    await expect(save('igp-1')).rejects.toThrow('GASSI_NOT_EDITABLE');
    await save('m-1');
    await expect(save('m-1', built(), 'someone-else')).rejects.toThrow('GASSI_NOT_EDITABLE');
    expect(row('gps-1').payload_json).toBe(before);
    expect(row('igp-1').payload_json).toBe('{"distanceMeters":300}');
    expect(await loadManualWalk('gps-1', 'owner')).toBeNull();
    expect(await loadManualWalk('m-1', 'someone-else')).toBeNull();
  });

  it('nur auf dem Server vorhanden: wird geladen und unter derselben id lokal angelegt', async () => {
    const r = built();
    mockRemote.row = { id: 'srv-1', owner_id: 'owner', type: 'gassi', started_at: r.startedAt, gassi: r.data };
    const loaded = await loadManualWalk('srv-1', 'owner');
    expect(loaded?.data.manual).toBe(true);
    await save('srv-1', built({ durationMin: 50 }));
    expect(row('srv-1')).toMatchObject({ type: 'gassi', duration_seconds: 3000, user_id: 'owner' });
    mockRemote.row = { id: 'srv-2', type: 'gassi', started_at: r.startedAt, gassi: { ...r.data, manual: undefined } };
    expect(await loadManualWalk('srv-2', 'owner')).toBeNull();
  });
});

// Der Upload ersetzt die ganze Server-Zeile. Darum prüft die Schreibfunktion selbst, was
// unter der id auf dem Server liegt, bevor sie lokal eine Zeile anlegt.
describe('Gassi nachtragen: Schutz, wenn die Zeile nur auf dem Server liegt', () => {
  it('lehnt ab, wenn dort eine Fährte liegt, und legt lokal nichts an', async () => {
    mockRemote.row = { id: 'srv-track', owner_id: 'owner', type: 'track', gassi: null };
    await expect(saveManualWalk({ localId: 'srv-track', userId: 'owner', title: 'x', startedAt: built().startedAt, endedAt: built().endedAt, data: built().data, edit: true }))
      .rejects.toThrow('GASSI_NOT_EDITABLE');
    expect(row('srv-track')).toBeUndefined();
    expect(mockEnqueue).not.toHaveBeenCalled();
  });
  it('lehnt ab, wenn dort ein aufgezeichneter Spaziergang liegt', async () => {
    const r = built();
    mockRemote.row = { id: 'srv-gps', owner_id: 'owner', type: 'gassi', gassi: { ...r.data, manual: undefined } };
    await expect(save('srv-gps')).rejects.toThrow('GASSI_NOT_EDITABLE');
    expect(row('srv-gps')).toBeUndefined();
  });
  it('lehnt ab, wenn die Zeile einer anderen Person gehört', async () => {
    const r = built();
    mockRemote.row = { id: 'srv-other', owner_id: 'jemand-anders', type: 'gassi', gassi: r.data };
    await expect(save('srv-other')).rejects.toThrow('GASSI_NOT_EDITABLE');
    expect(row('srv-other')).toBeUndefined();
  });
  it('übernimmt einen eigenen Nachtrag vom Server zum Bearbeiten', async () => {
    const r = built();
    mockRemote.row = { id: 'srv-ok', owner_id: 'owner', type: 'gassi', gassi: r.data };
    await saveManualWalk({ localId: 'srv-ok', userId: 'owner', title: 'x', startedAt: r.startedAt, endedAt: r.endedAt, data: r.data, edit: true });
    expect(row('srv-ok')).toMatchObject({ type: 'gassi', sync_status: 'pending' });
  });
  it('ohne Netz: Neuanlegen geht, Bearbeiten einer nur auf dem Server liegenden Zeile nicht', async () => {
    mockRemote.error = { message: 'offline' };
    await save('neu-offline');
    expect(row('neu-offline')).toMatchObject({ type: 'gassi' });
    const r = built();
    await expect(saveManualWalk({ localId: 'srv-offline', userId: 'owner', title: 'x', startedAt: r.startedAt, endedAt: r.endedAt, data: r.data, edit: true }))
      .rejects.toThrow('GASSI_NOT_EDITABLE');
    expect(row('srv-offline')).toBeUndefined();
  });
});

// Zwei Geräte (Review #599, S2): Gerät B hat denselben Nachtrag geändert. Gerät A zeigt und
// bearbeitet den Server-Stand, aber nur, wenn bei A nichts mehr offen ist.
describe('Gassi nachtragen: zwei Geräte', () => {
  const markSynced = (id: string) => mockDb.prepare("update local_training_sessions set sync_status='synced' where local_id=?").run(id);
  const queue = (id: string, status: string) => mockDb.prepare(
    "insert into sync_queue(id,entity_type,entity_local_id,operation,priority,created_at,updated_at,attempts,status) values(?,'training_session',?,'create',1,'t','t',0,?)").run(`q-${id}-${status}`, id, status);
  // Stand von Gerät B: 60 statt 45 Minuten, 3 statt 2,5 km, anderer Tag.
  const other = () => built({ startMs: new Date(2026, 11, 11, 8, 0).getTime(), durationMin: 60, km: 3, note: 'von B' });
  const serverList = (id: string, r: ReturnType<typeof built>, manual: boolean = true) => ({
    id, dog_id: 'dog-1', type: 'gassi', started_at: r.startedAt, created_at: r.startedAt,
    distance_meters: r.data.distanceM, duration_seconds: r.data.durationS, dog_ids: r.data.dogIds, marks: r.data.marks, ...(manual ? { manual: true } : {}),
  });
  const serverRow = (id: string, r: ReturnType<typeof built>) => ({ id, owner_id: 'owner', type: 'gassi', started_at: r.startedAt, gassi: r.data });

  it('fertig hochgeladen: Liste und Bearbeiten zeigen den Stand vom anderen Gerät, Speichern baut darauf auf', async () => {
    await save('m-1');
    markSynced('m-1');
    const b = other();
    mockRemote.list = [serverList('m-1', b)];
    mockRemote.row = serverRow('m-1', b);
    const list = await listWalks('owner');
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ id: 'm-1', source: 'remote', manual: true, durationS: 3600, distanceM: 3000, startedAt: b.startedAt });
    const loaded = await loadManualWalk('m-1', 'owner');
    expect(loaded).toMatchObject({ startedAt: b.startedAt, data: { durationS: 3600, distanceM: 3000, note: 'von B' } });
    // Lesen ändert lokal nichts.
    expect(row('m-1')).toMatchObject({ duration_seconds: 2700, sync_status: 'synced' });
    // A ändert nur die Dauer und speichert: die Zeile trägt danach den Stand von B plus die Änderung.
    const a = built({ startMs: new Date(2026, 11, 11, 8, 0).getTime(), durationMin: 70, km: 3, note: 'von B' });
    await saveManualWalk({ localId: 'm-1', userId: 'owner', title: 'x', startedAt: a.startedAt, endedAt: a.endedAt, data: a.data, edit: true });
    expect(row('m-1')).toMatchObject({ duration_seconds: 4200, started_at: b.startedAt, notes: 'von B', sync_status: 'pending' });
    // Jetzt ist wieder etwas offen: lokal gewinnt.
    expect((await listWalks('owner'))[0]).toMatchObject({ source: 'local', durationS: 4200 });
    expect((await loadManualWalk('m-1', 'owner'))?.data.durationS).toBe(4200);
  });

  it('offener Upload (wartend oder fehlgeschlagen): der lokale Stand gewinnt, nichts Ungesichertes geht verloren', async () => {
    const b = other();
    mockRemote.list = [serverList('m-1', b)];
    mockRemote.row = serverRow('m-1', b);
    await save('m-1');   // sync_status = pending
    expect((await listWalks('owner'))[0]).toMatchObject({ source: 'local', durationS: 2700 });
    expect((await loadManualWalk('m-1', 'owner'))?.data.durationS).toBe(2700);
    mockDb.prepare("update local_training_sessions set sync_status='failed' where local_id='m-1'").run();
    expect((await listWalks('owner'))[0]).toMatchObject({ source: 'local', durationS: 2700 });
    expect((await loadManualWalk('m-1', 'owner'))?.data.durationS).toBe(2700);
    // Als «synced» markiert, aber ein zweiter Upload wartet noch in der Warteschlange.
    for (const status of ['pending', 'processing', 'failed']) {
      markSynced('m-1');
      mockDb.exec('delete from sync_queue');
      queue('m-1', status);
      expect((await listWalks('owner'))[0]).toMatchObject({ source: 'local', durationS: 2700 });
      expect((await loadManualWalk('m-1', 'owner'))?.data.durationS).toBe(2700);
    }
    // Erledigte Einträge in der Warteschlange zählen nicht als offen.
    mockDb.exec('delete from sync_queue');
    queue('m-1', 'completed');
    expect((await listWalks('owner'))[0]).toMatchObject({ source: 'remote', durationS: 3600 });
  });

  it('ohne Netz oder ohne Server-Zeile: Bearbeiten lädt den lokalen Stand', async () => {
    await save('m-1');
    markSynced('m-1');
    mockRemote.error = { message: 'offline' };
    expect((await loadManualWalk('m-1', 'owner'))?.data.durationS).toBe(2700);
    mockRemote.error = null;
    mockRemote.row = null;
    expect((await loadManualWalk('m-1', 'owner'))?.data.durationS).toBe(2700);
    expect((await listWalks('owner'))[0]).toMatchObject({ source: 'local', durationS: 2700 });
  });

  it('aufgezeichneter Spaziergang (GPS): bleibt wie bisher, die lokale Zeile gewinnt auch nach dem Upload', async () => {
    await saveLocalWalk({
      localId: 'gps-1', userId: 'owner', title: 'Gassi', startedAt: '2026-12-12T10:00:00.000Z', endedAt: '2026-12-12T10:30:00.000Z',
      data: { version: 1, dogIds: ['dog-1'], distanceM: 1800, durationS: 1800, tempC: null, routeMode: 'none', route: [], homeCut: false, marks: [], note: null },
    });
    markSynced('gps-1');
    const b = other();
    // Selbst wenn der Server (fälschlich) «manual» meldet: lokal aufgezeichnet bleibt lokal.
    mockRemote.list = [serverList('gps-1', b, false), serverList('gps-1', b, true)];
    const list = await listWalks('owner');
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ id: 'gps-1', source: 'local', distanceM: 1800, durationS: 1800 });
    expect(list[0].manual).toBeUndefined();
  });

  it('mergeWalks: ohne die Liste «fertig hochgeladen» gewinnt lokal wie bisher', () => {
    const l: WalkSummary = { id: 'a', startedAt: '2026-12-12T10:00:00.000Z', source: 'local', dogIds: ['d'], distanceM: 1, durationS: 60, marks: { pee: 0, poo: 0 }, manual: true };
    const r: WalkSummary = { ...l, source: 'remote', durationS: 120 };
    expect(mergeWalks([l], [r])[0].source).toBe('local');
    expect(mergeWalks([l], [r], [], new Set(['a']))[0]).toMatchObject({ source: 'remote', durationS: 120 });
    // Server-Zeile ohne Kennzeichen (z. B. alter Stand): lokal gewinnt.
    expect(mergeWalks([l], [{ ...r, manual: undefined }], [], new Set(['a']))[0].source).toBe('local');
    // Fehlt die Server-Zeile, bleibt die lokale stehen.
    expect(mergeWalks([l], [], [], new Set(['a']))).toHaveLength(1);
  });
});

// Auf einem anderen Gerät gelöscht: Der Server löscht ganz. Nur ein Löschvermerk im Konto
// sagt sicher «gelöscht»; fehlt er, bleibt die lokale Zeile stehen.
describe('Nachtrag auf einem anderen Gerät gelöscht (Löschvermerk)', () => {
  const synced = (id: string) => mockDb.prepare("update local_training_sessions set sync_status='synced' where local_id=?").run(id);
  const edit = (id: string, r = built({ durationMin: 50 })) =>
    saveManualWalk({ localId: id, userId: 'owner', title: 'x', startedAt: r.startedAt, endedAt: r.endedAt, data: r.data, edit: true });

  it('mit Vermerk: nicht mehr in der Liste, nicht ladbar, Bearbeiten legt nichts neu an', async () => {
    await save('m-1');
    synced('m-1');
    mockEnqueue.mockClear();
    mockRemote.tombstones = ['m-1'];
    expect(await listWalks('owner')).toHaveLength(0);
    expect(await loadManualWalk('m-1', 'owner')).toBeNull();
    await expect(edit('m-1')).rejects.toThrow('GASSI_DELETED_ELSEWHERE');
    expect(mockEnqueue).not.toHaveBeenCalled();
    // Die lokale Zeile wird nicht angefasst (kein Löschen, kein Ändern).
    expect(row('m-1')).toMatchObject({ duration_seconds: 2700, sync_status: 'synced', deleted_at: null });
  });

  it('mit Vermerk: «Als Training zählen» legt den gelöschten Spaziergang nicht neu an', async () => {
    await save('m-1');
    synced('m-1');
    mockEnqueue.mockClear();
    mockRemote.tombstones = ['m-1'];
    const before = row('m-1');
    expect(await setWalkTraining('m-1', 'owner', { discipline: 'UO', note: null })).toBe(false);
    expect(mockEnqueue).not.toHaveBeenCalled();
    expect(row('m-1')).toEqual(before);
  });

  it('«Als Training zählen» ein und aus: alle übrigen Daten bleiben Wort für Wort gleich', async () => {
    await save('m-1', built({ note: 'Wald' }));
    const before = row('m-1');
    expect(await setWalkTraining('m-1', 'owner', { discipline: 'UO', note: 'Fuss' })).toBe(true);
    const on = JSON.parse(row('m-1').payload_json);
    expect(on.gassi.training).toEqual({ discipline: 'UO', note: 'Fuss' });
    expect(await setWalkTraining('m-1', 'owner', null)).toBe(true);
    const after = row('m-1');
    expect(JSON.parse(after.payload_json)).toEqual(JSON.parse(before.payload_json));
    for (const k of ['title', 'notes', 'started_at', 'ended_at', 'duration_seconds', 'dog_id']) expect(after[k]).toEqual(before[k]);
  });

  it('ohne Vermerk: die lokale Zeile bleibt sichtbar und bearbeitbar (z. B. Server-Liste leer)', async () => {
    await save('m-1');
    synced('m-1');
    expect(await listWalks('owner')).toHaveLength(1);
    expect((await loadManualWalk('m-1', 'owner'))?.data.durationS).toBe(2700);
    await expect(edit('m-1')).resolves.toBe('m-1');
  });

  it('Vermerke nicht lesbar (ohne Netz, Tabelle fehlt noch): alles bleibt wie bisher', async () => {
    await save('m-1');
    synced('m-1');
    mockRemote.tombstones = ['m-1'];
    mockRemote.tombstoneError = { code: '42P01', message: 'relation does not exist' };
    expect(await listWalks('owner')).toHaveLength(1);
    expect((await loadManualWalk('m-1', 'owner'))?.data.durationS).toBe(2700);
    await expect(edit('m-1')).resolves.toBe('m-1');
  });

  it('lokal noch etwas offen: der lokale Stand gewinnt trotz Vermerk', async () => {
    await save('m-1');   // sync_status = pending
    mockRemote.tombstones = ['m-1'];
    expect(await listWalks('owner')).toHaveLength(1);
    expect((await loadManualWalk('m-1', 'owner'))?.data.durationS).toBe(2700);
    await expect(edit('m-1')).resolves.toBe('m-1');
  });

  it('steht der Eintrag noch auf dem Server, zählt ein alter Vermerk nicht', async () => {
    await save('m-1');
    synced('m-1');
    const r = built();
    mockRemote.list = [{ id: 'm-1', dog_id: 'dog-1', type: 'gassi', started_at: r.startedAt, created_at: r.startedAt, distance_meters: 2500, duration_seconds: 2700, dog_ids: ['dog-1'], marks: [], manual: true }];
    mockRemote.tombstones = ['m-1'];
    expect(await listWalks('owner')).toHaveLength(1);
  });

  it('aufgezeichnete Spaziergänge und andere Sitzungen sind nicht betroffen', async () => {
    await saveLocalWalk({
      localId: 'gps-1', userId: 'owner', title: 'Gassi', startedAt: '2026-12-12T10:00:00.000Z', endedAt: '2026-12-12T10:30:00.000Z',
      data: { version: 1, dogIds: ['dog-1'], distanceM: 1800, durationS: 1800, tempC: null, routeMode: 'none', route: [], homeCut: false, marks: [], note: null },
    });
    synced('gps-1');
    mockRemote.tombstones = ['gps-1', 'igp-1'];
    expect((await listWalks('owner')).map(w => w.id)).toEqual(['gps-1']);
    expect(row('igp-1')).toMatchObject({ sync_status: 'synced', deleted_at: null });
  });

  it('Bearbeiten: veralteter Vermerk, die Sitzung steht aber noch auf dem Server → wird gespeichert', async () => {
    await save('m-1');
    synced('m-1');
    const r = built();
    mockRemote.tombstones = ['m-1'];
    mockRemote.row = { id: 'm-1', owner_id: 'owner', type: 'gassi', started_at: r.startedAt, gassi: r.data };
    await expect(edit('m-1')).resolves.toBe('m-1');
    expect(row('m-1')).toMatchObject({ duration_seconds: 3000 });
  });

  it('Bearbeiten: Server-Zeile nicht lesbar (Fehler) → wird gespeichert, nichts geht verloren', async () => {
    await save('m-1');
    synced('m-1');
    mockRemote.tombstones = ['m-1'];
    mockRemote.error = { message: 'network' };
    await expect(edit('m-1')).resolves.toBe('m-1');
    expect(row('m-1')).toMatchObject({ duration_seconds: 3000 });
  });

  it('Bearbeiten bei hängender Verbindung: nach der Zeitgrenze wird lokal gespeichert', async () => {
    await save('m-1');
    synced('m-1');
    mockRemote.tombstones = ['m-1'];
    mockRemote.tombstoneHang = true;
    jest.useFakeTimers();
    try {
      const p = edit('m-1');
      await jest.advanceTimersByTimeAsync(TOMBSTONE_WAIT_MS + 10);
      await expect(p).resolves.toBe('m-1');
    } finally { jest.useRealTimers(); }
    expect(row('m-1')).toMatchObject({ duration_seconds: 3000 });
  });

  it('Liste bei hängender Verbindung: nach der Zeitgrenze bleibt der Eintrag sichtbar', async () => {
    await save('m-1');
    synced('m-1');
    mockRemote.tombstones = ['m-1'];
    mockRemote.tombstoneHang = true;
    jest.useFakeTimers();
    try {
      const p = listWalks('owner');
      await jest.advanceTimersByTimeAsync(TOMBSTONE_WAIT_MS + 10);
      expect(await p).toHaveLength(1);
    } finally { jest.useRealTimers(); }
  });

  it('mergeWalks: Vermerk wirkt nur bei nachgetragen, fertig hochgeladen und nicht auf dem Server', () => {
    const l: WalkSummary = { id: 'a', startedAt: '2026-12-12T10:00:00.000Z', source: 'local', dogIds: ['d'], distanceM: 1, durationS: 60, marks: { pee: 0, poo: 0 }, manual: true };
    const gone = new Set(['a']);
    expect(mergeWalks([l], [], [], new Set(['a']), gone)).toHaveLength(0);
    expect(mergeWalks([l], [], [], new Set(), gone)).toHaveLength(1);
    expect(mergeWalks([{ ...l, manual: undefined }], [], [], new Set(['a']), gone)).toHaveLength(1);
    expect(mergeWalks([l], [], [], new Set(['a']))).toHaveLength(1);
  });
});
