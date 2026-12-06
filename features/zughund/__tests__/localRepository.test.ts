import { DatabaseSync } from 'node:sqlite';
import { MIGRATIONS } from '@/lib/localDb/migrations';

// Echte lokale Migrationen in In-Memory-SQLite (wie die Mantrailing-Tests).
let mockDb: DatabaseSync;
const mockEnqueue = jest.fn(async (_op?: unknown) => undefined);
jest.mock('expo-crypto', () => ({ randomUUID: () => '00000000-0000-4000-8000-000000000001' }));
jest.mock('@/features/tracking/storage/gpsCaptureScope', () => ({ invalidateGpsCaptures: jest.fn() }));
jest.mock('@/features/sync/repositories/syncQueueRepository', () => ({ enqueueSyncOperation: (op: unknown) => mockEnqueue(op) }));
jest.mock('expo-sqlite', () => ({ openDatabaseAsync: async () => ({
  execAsync: async (sql: string) => mockDb.exec(sql),
  getAllAsync: async (sql: string, ...args: any[]) => mockDb.prepare(sql).all(...args),
  getFirstAsync: async (sql: string, ...args: any[]) => mockDb.prepare(sql).get(...args),
  runAsync: async (sql: string, ...args: any[]) => mockDb.prepare(sql).run(...args),
}) }));

import { getLocalZughundData, saveLocalZughundRun, setLocalZughundChecks } from '../localRepository';
import { emptyCheck, type ZughundData } from '../model';

const row = (id: string) => mockDb.prepare('select * from local_training_sessions where local_id=?').get(id) as any;
const data: ZughundData = {
  version: 1, discipline: 'bikejoring', dogIds: ['dog-1'], gear: ['bungee'], surfaces: ['gravel'],
  heat: { tempC: 6, humidity: 70, level: 'good' }, distanceM: 8200, durationS: 1500, movingS: 1450, elevationGainM: 80,
  splitsS: [180, 175], route: [[47, 8, 0, 400]], checks: [{ ...emptyCheck('dog-1'), paws: 'red' }],
  technique: null, maxSpeedKmh: null, pauseCount: null, pauseS: null,
};
const input = { localId: 'z-1', userId: 'owner', title: 'Bikejöring', startedAt: '2026-12-04T15:00:00.000Z', endedAt: '2026-12-04T15:25:00.000Z', data };

beforeEach(() => {
  mockDb = new DatabaseSync(':memory:');
  mockDb.exec('create table local_schema_migrations(version integer primary key, applied_at text)');
  for (const m of MIGRATIONS) { mockDb.exec(m.sql); mockDb.prepare('insert into local_schema_migrations(version) values (?)').run(m.version); }
  mockDb.exec(`insert into local_training_sessions(local_id,user_id,dog_id,type,category,title,payload_json,sync_status,created_at,updated_at)
    values ('igp-1','owner','dog-1','track','IGP','Fährte','{"distanceMeters":300,"segments":[]}','synced','t','t'),
           ('m-1','owner','dog-1','mantrail','Mantrailing','Mantrailing','{"mantrail":{"version":1}}','synced','t','t');`);
  mockEnqueue.mockClear();
});
afterEach(() => mockDb.close());

describe('Zughund lokal', () => {
  it('legt einen abgeschlossenen Lauf type=zughund an und merkt ihn zum Upload vor', async () => {
    expect(await saveLocalZughundRun(input)).toBe('z-1');
    expect(row('z-1')).toMatchObject({ type: 'zughund', category: 'Zughundesport', title: 'Bikejöring', status: 'completed', dog_id: 'dog-1', duration_seconds: 1500, sync_status: 'pending' });
    const payload = JSON.parse(row('z-1').payload_json);
    expect(payload.distanceMeters).toBe(8200);
    expect(await getLocalZughundData('z-1')).toEqual(data);
    expect(mockEnqueue).toHaveBeenCalledWith({ entityType: 'training_session', entityLocalId: 'z-1', operation: 'create', priority: 1 });
  });

  it('ist idempotent: zweites Speichern derselben ID erzeugt keine zweite Zeile', async () => {
    await saveLocalZughundRun(input);
    await saveLocalZughundRun(input);
    expect((mockDb.prepare("select count(*) n from local_training_sessions where type='zughund'").get() as any).n).toBe(1);
  });

  it('ändert den Hundecheck nur am Zughund-Lauf, Fährte und Mantrail bleiben unverändert', async () => {
    await saveLocalZughundRun(input);
    mockDb.exec("update local_training_sessions set sync_status='synced' where local_id='z-1'");
    const before = [row('igp-1'), row('m-1')];
    expect(await setLocalZughundChecks('z-1', [{ ...emptyCheck('dog-1'), paws: 'red', healthConditionId: 'hc-1' }])).toBe(true);
    expect((await getLocalZughundData('z-1'))!.checks[0].healthConditionId).toBe('hc-1');
    expect(row('z-1').sync_status).toBe('pending');
    expect(await setLocalZughundChecks('igp-1', [])).toBe(false);
    expect(await setLocalZughundChecks('m-1', [])).toBe(false);
    expect([row('igp-1'), row('m-1')]).toEqual(before);
  });

  it('liest bei anderem Typ nichts', async () => {
    expect(await getLocalZughundData('igp-1')).toBeNull();
    expect(await getLocalZughundData('fehlt')).toBeNull();
  });
});
