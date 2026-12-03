// «Abschliessen» einer abgebrochenen Fährte gegen eine ECHTE SQLite (node:sqlite, In-Memory):
// die exakten Repository-Statements laufen unverändert. Belegt: nur ein zusätzlicher Zeitpunkt,
// nichts gelöscht/überschrieben, Abbruch bleibt, Wiederöffnen danach gesperrt, Altdaten/kaputtes
// JSON unverändert, sync_status unberührt, Hund-/Session-Bindung.
import { DatabaseSync } from 'node:sqlite';
import {
  clearLocalTrackCancelled, closeLocalCancelledTrack, finalizeLocalTrainingSession, finalizeLocalTrackRun, markLocalTrackCancelled,
  setLocalTrackLifecycle, updateLocalTrackEvaluation,
} from '@/features/training/repositories/localTrainingRepository';
import { cancelledClosedAt, durableLifecycle, TRACK_CANCELLED_CLOSED_KEY } from '@/features/tracking/store/trackRecovery';

let mockDb: DatabaseSync;
jest.mock('@/lib/localDb/client', () => ({
  getLocalDb: async () => ({
    runAsync: async (sql: string, ...params: unknown[]) => mockDb.prepare(sql).run(...(params as never[])),
    getFirstAsync: async (sql: string, ...params: unknown[]) => mockDb.prepare(sql).get(...(params as never[])) ?? null,
  }),
}));
let mockClock = 0;
jest.mock('@/lib/localDb/ids', () => ({
  newLocalId: () => 'gen-id',
  nowIso: () => new Date(Date.UTC(2026, 10, 27, 18, 0, mockClock++)).toISOString(),
}));

const LAY = { endedAt: '2026-11-27T17:30:00.000Z', durationSeconds: 300, distanceMeters: 812, articlesTotal: 3, cornersTotal: 4, gpsQualityAverage: 4, segments: [{ id: 's1' }] };
const row = () => mockDb.prepare('select status, sync_status, ended_at, payload_json from local_training_sessions where local_id=?').get('sess-A') as
  { status: string; sync_status: string; ended_at: string | null; payload_json: string | null };
const payload = () => JSON.parse(row().payload_json ?? 'null');

beforeEach(() => {
  mockClock = 0;
  mockDb = new DatabaseSync(':memory:');
  mockDb.exec(`create table local_training_sessions (local_id text primary key, dog_id text, status text, ended_at text,
    duration_seconds integer, payload_json text, updated_at text, sync_status text, deleted_at text, score real, notes text)`);
  mockDb.prepare(`insert into local_training_sessions (local_id, dog_id, status, sync_status) values ('sess-A', 'dog-A', 'active', 'synced')`).run();
});
afterEach(() => mockDb.close());

describe('closeLocalCancelledTrack («Abschliessen»)', () => {
  it('ergänzt nur den Zeitpunkt: Abbruch, Quelle, Lay-Summary, Segmente, Status und sync_status bleiben', async () => {
    await finalizeLocalTrainingSession('sess-A', LAY);
    await markLocalTrackCancelled('sess-A', 'dog-A', 'resting_abort');
    const before = payload();
    const beforeRow = row();
    expect(await closeLocalCancelledTrack('sess-A', 'dog-A')).toBe(true);
    const after = payload();
    const { [TRACK_CANCELLED_CLOSED_KEY]: closedAt, ...rest } = after;
    expect(rest).toEqual(before);                       // nichts entfernt oder verändert
    expect(typeof closedAt).toBe('string');
    expect(durableLifecycle(row())).toBe('cancelled');  // bleibt «abgebrochen»
    expect(cancelledClosedAt(row())).toBe(closedAt);
    expect(row().status).toBe(beforeRow.status);
    expect(row().ended_at).toBe(beforeRow.ended_at);
    expect(row().sync_status).toBe(beforeRow.sync_status);   // kein Upload ausgelöst, kein Sync-Verlust
  });

  it('danach ist «Wieder öffnen» gesperrt: Abbruch-Marker bleibt bestehen', async () => {
    await finalizeLocalTrainingSession('sess-A', LAY);
    await markLocalTrackCancelled('sess-A', 'dog-A', 'resting_abort');
    await closeLocalCancelledTrack('sess-A', 'dog-A');
    const before = row().payload_json;
    expect(await clearLocalTrackCancelled('sess-A', 'dog-A')).toBe(false);
    expect(row().payload_json).toBe(before);
  });

  it('ohne Abschluss bleibt «Wieder öffnen» wie bisher möglich', async () => {
    await finalizeLocalTrainingSession('sess-A', LAY);
    await markLocalTrackCancelled('sess-A', 'dog-A', 'resting_abort');
    expect(await clearLocalTrackCancelled('sess-A', 'dog-A')).toBe(true);
    expect(durableLifecycle(row())).toBeNull();
  });

  it('nur für abgebrochene Fährten dieses Hundes und dieser Session, nur nach dem Legen', async () => {
    expect(await closeLocalCancelledTrack('sess-A', 'dog-A')).toBe(false);   // kein Abbruch, noch nicht gelegt
    await markLocalTrackCancelled('sess-A', 'dog-A');
    expect(await closeLocalCancelledTrack('sess-A', 'dog-A')).toBe(false);   // Legen nicht finalisiert (ended_at fehlt)
    await finalizeLocalTrainingSession('sess-A', LAY);
    expect(await closeLocalCancelledTrack('sess-A', 'dog-B')).toBe(false);
    expect(await closeLocalCancelledTrack('sess-X', 'dog-A')).toBe(false);
    expect(payload()[TRACK_CANCELLED_CLOSED_KEY]).toBeUndefined();
    expect(await closeLocalCancelledTrack('sess-A', 'dog-A')).toBe(true);
  });

  it('«Ohne App abgeschlossen» und gelöschte Einträge bleiben unberührt', async () => {
    await finalizeLocalTrainingSession('sess-A', LAY);
    await setLocalTrackLifecycle('sess-A', 'dog-A', 'completed_without_app');
    expect(await closeLocalCancelledTrack('sess-A', 'dog-A')).toBe(false);
    await markLocalTrackCancelled('sess-A', 'dog-A');
    mockDb.prepare(`update local_training_sessions set deleted_at='2026-11-28' where local_id='sess-A'`).run();
    expect(await closeLocalCancelledTrack('sess-A', 'dog-A')).toBe(false);
  });

  it('kaputtes JSON (Altdaten) wird nie ersetzt → false, Inhalt unverändert', async () => {
    await finalizeLocalTrainingSession('sess-A', LAY);
    mockDb.prepare(`update local_training_sessions set payload_json='{kaputt' where local_id='sess-A'`).run();
    expect(await closeLocalCancelledTrack('sess-A', 'dog-A')).toBe(false);
    expect(row().payload_json).toBe('{kaputt');
  });

  it('spätere Schreibvorgänge (Bewertung, Absuche) erhalten den Abschluss (Read-merge-write)', async () => {
    await finalizeLocalTrainingSession('sess-A', LAY);
    await markLocalTrackCancelled('sess-A', 'dog-A');
    await closeLocalCancelledTrack('sess-A', 'dog-A');
    const closedAt = payload()[TRACK_CANCELLED_CLOSED_KEY];
    await updateLocalTrackEvaluation('sess-A', { score: 80, notes: null });
    await finalizeLocalTrackRun('sess-A', { distance: 1 });
    expect(payload()[TRACK_CANCELLED_CLOSED_KEY]).toBe(closedAt);
    expect(payload()).toMatchObject({ distanceMeters: 812, score: 80, run: { distance: 1 } });
  });

  it('erneuter Abbruch nach dem Abschluss (älterer App-Stand hat wieder geöffnet) → alter Abschluss gilt nicht mehr', async () => {
    await finalizeLocalTrainingSession('sess-A', LAY);
    await markLocalTrackCancelled('sess-A', 'dog-A');
    await closeLocalCancelledTrack('sess-A', 'dog-A');
    // Ältere App entfernt beim Wiederöffnen nur die drei Abbruch-Schlüssel, nicht den Abschluss:
    mockDb.prepare(`update local_training_sessions set payload_json=json_remove(payload_json, '$.trackLifecycleStatus', '$.trackLifecycleUpdatedAt') where local_id='sess-A'`).run();
    expect(cancelledClosedAt(row())).toBeNull();   // ohne Abbruch zählt der Schlüssel nicht
    await markLocalTrackCancelled('sess-A', 'dog-A', 'resting_abort');   // neuer Abbruch, späterer Zeitpunkt
    expect(cancelledClosedAt(row())).toBeNull();   // Karte erscheint wieder
    expect(await clearLocalTrackCancelled('sess-A', 'dog-A')).toBe(true);   // wieder öffnen möglich
  });
});
