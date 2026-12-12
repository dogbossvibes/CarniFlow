import { DatabaseSync } from 'node:sqlite';
import { MIGRATIONS } from '@/lib/localDb/migrations';

// Echte lokale Migrationen in In-Memory-SQLite (wie die Zughund-Tests).
let mockDb: DatabaseSync;
const mockEnqueue = jest.fn(async (_op?: unknown) => undefined);
const mockRemote: { data: unknown[] | null } = { data: [] };
jest.mock('expo-crypto', () => ({ randomUUID: () => '00000000-0000-4000-8000-000000000001' }));
jest.mock('@/features/tracking/storage/gpsCaptureScope', () => ({ invalidateGpsCaptures: jest.fn() }));
jest.mock('@/features/sync/repositories/syncQueueRepository', () => ({ enqueueSyncOperation: (op: unknown) => mockEnqueue(op) }));
jest.mock('@/lib/supabase', () => {
  const q: any = {};
  for (const k of ['select', 'eq', 'order']) q[k] = () => q;
  q.limit = async () => ({ data: mockRemote.data, error: null });
  q.maybeSingle = async () => ({ data: null, error: null });
  return { supabase: { from: () => q } };
});
jest.mock('expo-sqlite', () => ({ openDatabaseAsync: async () => ({
  execAsync: async (sql: string) => mockDb.exec(sql),
  getAllAsync: async (sql: string, ...args: any[]) => mockDb.prepare(sql).all(...args),
  getFirstAsync: async (sql: string, ...args: any[]) => mockDb.prepare(sql).get(...args),
  runAsync: async (sql: string, ...args: any[]) => mockDb.prepare(sql).run(...args),
}) }));

import { listAgilitySessions, loadAgilitySession, mergeSessions, saveAgilitySession } from '../repository';
import { newRun, type AgilityData } from '../model';

const row = (id: string) => mockDb.prepare('select * from local_training_sessions where local_id=?').get(id) as any;
const data: AgilityData = {
  v: 1, dogId: 'dog-1', startedAt: '2026-12-12T10:00:00.000Z', endedAt: '2026-12-12T10:20:00.000Z',
  runs: [{ ...newRun('r1', 'course', '2026-12-12T10:05:00.000Z'), timeMs: 31900 }],
};

beforeEach(() => {
  mockDb = new DatabaseSync(':memory:');
  mockDb.exec('create table local_schema_migrations(version integer primary key, applied_at text)');
  for (const m of MIGRATIONS) { mockDb.exec(m.sql); mockDb.prepare('insert into local_schema_migrations(version) values (?)').run(m.version); }
  mockDb.exec(`insert into local_training_sessions(local_id,user_id,dog_id,type,category,title,payload_json,sync_status,created_at,updated_at)
    values ('igp-1','owner','dog-1','track','IGP','Fährte','{"distanceMeters":300}','synced','t','t'),
           ('z-1','owner','dog-1','zughund','Zughundesport','Canicross','{"zughund":{"version":1}}','synced','t','t');`);
  mockEnqueue.mockClear();
  mockRemote.data = [];
});
afterEach(() => mockDb.close());

describe('Agility lokal', () => {
  it('legt ein abgeschlossenes Training type=agility an und merkt es zum Upload vor', async () => {
    expect(await saveAgilitySession({ id: 'a-1', userId: 'owner', data })).toBe('a-1');
    expect(row('a-1')).toMatchObject({ type: 'agility', category: 'Agility', status: 'completed', dog_id: 'dog-1', duration_seconds: 1200, sync_status: 'pending' });
    expect(JSON.parse(row('a-1').payload_json).agility.runs[0]).toMatchObject({ id: 'r1', timeMs: 31900 });
    expect(mockEnqueue).toHaveBeenCalledWith({ entityType: 'training_session', entityLocalId: 'a-1', operation: 'create', priority: 1 });
  });

  it('erneutes Speichern ist idempotent und lässt Fährte und Zughund unverändert', async () => {
    await saveAgilitySession({ id: 'a-1', userId: 'owner', data });
    await saveAgilitySession({ id: 'a-1', userId: 'owner', data: { ...data, runs: [...data.runs, { ...data.runs[0], id: 'r2' }] } });
    expect(mockDb.prepare("select count(*) n from local_training_sessions where type='agility'").get()).toEqual({ n: 1 });
    expect(JSON.parse(row('a-1').payload_json).agility.runs).toHaveLength(2);
    expect(row('igp-1')).toMatchObject({ payload_json: '{"distanceMeters":300}', sync_status: 'synced' });
    expect(row('z-1')).toMatchObject({ payload_json: '{"zughund":{"version":1}}', sync_status: 'synced' });
  });

  it('überschreibt nie eine fremde Zeile mit derselben ID', async () => {
    await expect(saveAgilitySession({ id: 'igp-1', userId: 'owner', data })).rejects.toThrow('AGILITY_ID_TAKEN');
    await expect(saveAgilitySession({ id: 'z-1', userId: 'owner', data })).rejects.toThrow('AGILITY_ID_TAKEN');
    expect(row('igp-1').type).toBe('track');
  });

  it('Liste: lokal vor Server, nur dieser Hund, keine anderen Typen', async () => {
    await saveAgilitySession({ id: 'a-1', userId: 'owner', data });
    mockRemote.data = [
      { id: 'a-1', type: 'agility', dog_id: 'dog-1', track_data: { agility: { ...data, runs: [] } } },
      { id: 'a-2', type: 'agility', dog_id: 'dog-1', track_data: { agility: { ...data, startedAt: '2026-12-01T10:00:00.000Z' } } },
      { id: 'x', type: 'zughund', dog_id: 'dog-1', track_data: { zughund: {} } },
    ];
    const list = await listAgilitySessions('owner', 'dog-1');
    expect(list.map(s => [s.id, s.source, s.data.runs.length])).toEqual([['a-1', 'local', 1], ['a-2', 'remote', 1]]);
    expect(await listAgilitySessions('owner', 'dog-2')).toEqual([]);
    expect((await loadAgilitySession('owner', 'a-1'))?.source).toBe('local');
    expect(await loadAgilitySession('other', 'a-1')).toBeNull();
    expect(await loadAgilitySession('owner', 'igp-1')).toBeNull();
  });

  it('mergeSessions blendet hier gelöschte Server-Trainings aus', () => {
    const s = (id: string, startedAt: string) => ({ id, source: 'remote' as const, data: { ...data, startedAt } });
    expect(mergeSessions([], [s('a', '2026-01-01'), s('b', '2026-02-01')], ['a']).map(x => x.id)).toEqual(['b']);
  });
});
