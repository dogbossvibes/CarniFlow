import { DatabaseSync } from 'node:sqlite';
import { MIGRATIONS } from '@/lib/localDb/migrations';

// Nachtragen mit echten lokalen Migrationen in In-Memory-SQLite (wie Agility/Zughund).
let mockDb: DatabaseSync;
const mockEnqueue = jest.fn(async (_op?: unknown) => undefined);
const mockRemote: { row: unknown; error: unknown } = { row: null, error: null };
jest.mock('expo-crypto', () => ({ randomUUID: () => '00000000-0000-4000-8000-000000000001' }));
jest.mock('@/features/tracking/storage/gpsCaptureScope', () => ({ invalidateGpsCaptures: jest.fn() }));
jest.mock('@/features/sync/repositories/syncQueueRepository', () => ({ enqueueSyncOperation: (op: unknown) => mockEnqueue(op) }));
jest.mock('@/lib/supabase', () => {
  const q: any = {};
  for (const k of ['select', 'eq', 'order', 'gte']) q[k] = () => q;
  q.limit = async () => ({ data: [], error: null });
  q.maybeSingle = async () => ({ data: mockRemote.error ? null : mockRemote.row, error: mockRemote.error });
  return { supabase: { from: () => q } };
});
jest.mock('expo-sqlite', () => ({ openDatabaseAsync: async () => ({
  execAsync: async (sql: string) => mockDb.exec(sql),
  getAllAsync: async (sql: string, ...args: any[]) => mockDb.prepare(sql).all(...args),
  getFirstAsync: async (sql: string, ...args: any[]) => mockDb.prepare(sql).get(...args),
  runAsync: async (sql: string, ...args: any[]) => mockDb.prepare(sql).run(...args),
}) }));

import { listWalks, loadManualWalk, saveLocalWalk, saveManualWalk } from '../repository';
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
