/**
 * Journal zeigt Fährten, die nur auf diesem Gerät liegen (Befund 29.11.2026: Android-Kundin,
 * 10 fehlgeschlagene Synchronisierungen, heutige Fährte fehlte im Journal, weil das Journal
 * nur Server-Zeilen las). Echte SQLite (node:sqlite) mit den App-Migrationen.
 * Belegt: nur lesen (keine Zeile ändert sich), eigene abgeschlossene, nicht hochgeladene
 * Fährten erscheinen; schon hochgeladene, fremde, gelöschte, laufende und Transfer-Einträge nicht;
 * Altformat-payload bleibt lesbar.
 */
import { DatabaseSync } from 'node:sqlite';
import { MIGRATIONS } from '@/lib/localDb/migrations';
import { readPendingLocalTracks } from '@/features/training/journal/localPendingTracks';
import { trackRowToFeedItem } from '@/services/trainingFeed';

let mockDb: DatabaseSync;
jest.mock('@/lib/localDb/client', () => ({
  getLocalDb: async () => ({
    getAllAsync: async (sql: string, ...params: unknown[]) => mockDb.prepare(sql).all(...(params as never[])),
  }),
}));

const OWNER = 'owner-1';
function seed(id: string, o: { owner?: string; sync?: string; status?: string; type?: string; deleted?: string | null; payload?: string | null; remote?: string | null; started?: string } = {}) {
  mockDb.prepare(`insert into local_training_sessions (local_id, remote_id, user_id, dog_id, type, status, title, notes, started_at, ended_at, duration_seconds,
      created_at, updated_at, deleted_at, sync_status, payload_json, surface_types, latitude, longitude)
    values (?, ?, ?, 'ghost-dog', ?, ?, 'Fährte', 'Notiz', ?, '2026-11-29T09:20:00.000Z', 1200, '2026-11-29T08:59:00.000Z', 'u', ?, ?, ?, '["Wiese"]', 47.1, 8.2)`)
    .run(id, o.remote ?? null, o.owner ?? OWNER, o.type ?? 'track', o.status ?? 'completed', o.started ?? '2026-11-29T09:00:00.000Z',
      o.deleted ?? null, o.sync ?? 'failed', o.payload === undefined ? JSON.stringify({ distanceMeters: 412.4, run: { duration_seconds: 600 } }) : o.payload);
}
const dump = () => mockDb.prepare('select * from local_training_sessions order by local_id').all();

beforeEach(() => {
  mockDb = new DatabaseSync(':memory:');
  for (const m of MIGRATIONS) mockDb.exec(m.sql);
});
afterEach(() => mockDb.close());

it('eigene abgeschlossene, nicht hochgeladene Fährte erscheint mit Datum, Länge, Hund und Kennzeichnung', async () => {
  seed('t1');
  const rows = await readPendingLocalTracks(OWNER, new Set());
  expect(rows).toHaveLength(1);
  const item = trackRowToFeedItem({ ...rows[0], localOnly: true });
  expect(item).toMatchObject({
    id: 't1', source: 'track', dog_id: 'ghost-dog', session_date: '2026-11-29', distance_meters: 412.4,
    duration_sec: 600, notes: 'Notiz', localOnly: true, place: { lat: 47.1, lng: 8.2 },
  });
  expect(item.exercises?.[0]?.exercise_name).toBe('Fährte · Wiese');
});

it('ausstehende (offline) und fehlgeschlagene erscheinen; hochgeladene, fremde, gelöschte, laufende, Mantrail und Transfer nicht', async () => {
  seed('pending', { sync: 'pending' });
  seed('failed', { sync: 'failed' });
  seed('synced', { sync: 'synced' });
  seed('foreign', { owner: 'other' });
  seed('deleted', { deleted: '2026-11-29T10:00:00.000Z', sync: 'deleted_pending' });
  seed('active', { status: 'active' });
  seed('mantrail', { type: 'mantrail' });
  seed('transfer', { payload: JSON.stringify({ trackTransferReceipt: { id: 'r' } }) });
  const ids = (await readPendingLocalTracks(OWNER, new Set())).map(r => r.id).sort();
  expect(ids).toEqual(['failed', 'pending']);
});

it('schon auf dem Server (gleiche id oder remote_id) → nicht doppelt', async () => {
  seed('t1'); seed('t2', { remote: 'srv-2' }); seed('t3');
  const ids = (await readPendingLocalTracks(OWNER, new Set(['t1', 'srv-2']))).map(r => r.id);
  expect(ids).toEqual(['t3']);
});

it('Altformat: payload leer/ungültig → Fährte erscheint trotzdem, ohne Länge', async () => {
  seed('old1', { payload: null }); seed('old2', { payload: '{kaputt' }); seed('old3', { payload: '[]' });
  const rows = await readPendingLocalTracks(OWNER, new Set());
  expect(rows.map(r => [r.id, r.distance_meters])).toEqual(expect.arrayContaining([['old1', null], ['old2', null], ['old3', null]]));
});

it('nur lesen: keine lokale Zeile ändert sich', async () => {
  seed('t1'); seed('t2', { sync: 'pending' });
  const before = dump();
  await readPendingLocalTracks(OWNER, new Set());
  expect(dump()).toEqual(before);
});

it('lokale DB nicht lesbar → leer (Journal zeigt wie bisher nur Server-Fährten)', async () => {
  mockDb.close();
  mockDb = new DatabaseSync(':memory:');   // ohne Tabellen
  await expect(readPendingLocalTracks(OWNER, new Set())).resolves.toEqual([]);
});
