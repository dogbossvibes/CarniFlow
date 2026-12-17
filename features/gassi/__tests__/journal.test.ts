// Spaziergänge im Trainingsjournal, «Als Training zählen» und «immer ganze Strecke» (17.12.).

type Row = { type: string | null; user_id: string | null; deleted_at: string | null; payload_json: string | null };
type MockDb = { row: Row | null; runs: { sql: string; args: unknown[] }[]; changes: number; getFirstAsync: jest.Mock; runAsync: jest.Mock };
const mockDb: MockDb = {
  row: null as Row | null,
  runs: [] as { sql: string; args: unknown[] }[],
  changes: 1,
  getFirstAsync: jest.fn(async (): Promise<Row | null> => mockDb.row),
  runAsync: jest.fn(async (sql: string, ...args: unknown[]): Promise<{ changes: number }> => { mockDb.runs.push({ sql, args }); return { changes: mockDb.changes }; }),
};
const mockEnqueue = jest.fn(async () => undefined);
const mockCreateLocal = jest.fn(async (r: { local_id: string }) => r);
const mockMaybeSingle = jest.fn();
const mockQuery: { select: () => unknown; eq: () => unknown; maybeSingle: () => unknown } = {
  select: jest.fn(() => mockQuery), eq: jest.fn(() => mockQuery), maybeSingle: () => mockMaybeSingle(),
};
jest.mock('@/lib/supabase', () => ({ supabase: { from: jest.fn(() => mockQuery) } }));
jest.mock('@/lib/localDb/client', () => ({ getLocalDb: jest.fn(async () => mockDb) }));
jest.mock('@/features/training/repositories/localTrainingRepository', () => ({
  getLocalTrainingSessionById: jest.fn(async () => null),
  createLocalTrainingSession: (r: { local_id: string }) => mockCreateLocal(r),
  getLocalTrainingSessions: jest.fn(async () => []),
}));
jest.mock('@/features/sync/repositories/syncQueueRepository', () => ({ enqueueSyncOperation: (...a: unknown[]) => mockEnqueue(...(a as [])) }));
jest.mock('@react-native-async-storage/async-storage', () => {
  const store = new Map<string, string>();
  return { __esModule: true, default: {
    getItem: jest.fn(async (k: string) => store.get(k) ?? null),
    setItem: jest.fn(async (k: string, v: string) => { store.set(k, v); }),
    removeItem: jest.fn(async (k: string) => { store.delete(k); }),
    clear: jest.fn(async () => { store.clear(); }),
  } };
});

import AsyncStorage from '@react-native-async-storage/async-storage';
import { effectiveRouteMode, parseGassiData, parseGassiTraining, SETTABLE_ROUTE_MODES, DEFAULT_ROUTE_MODE, TRAINING_NOTE_MAX } from '../model';
import { countsAsTraining, forDogFilter, isWalkItem, mergeJournal, walkToFeedItem, WALK_FILTER } from '../journal';
import { setWalkTraining, summarizeLocalWalk, type WalkSummary } from '../repository';
import { trainingItemsFromFeed } from '../activity';
import { getRouteMode } from '../settings';
import { parseActiveWalk } from '../recorder';
import { gassiResources } from '../i18n';
import { buildFeed, gassiTrainingToFeedItem, type FeedItem } from '@/services/trainingFeed';
import type { TrainingSession } from '@/types';

const gassi = (extra: Record<string, unknown> = {}) => ({ version: 1, dogIds: ['a', 'b'], distanceM: 2400, durationS: 1800, routeMode: 'full', route: [], marks: [], homeCut: false, note: null, ...extra });
const session = (extra: Record<string, unknown> = {}, g: Record<string, unknown> = {}) => ({
  id: 'w1', owner_id: 'u1', dog_id: 'a', session_date: '2026-12-16', category: 'Gassi', title: 'Gassi', type: 'gassi',
  rating: null, notes: null, duration_minutes: 30, created_at: '2026-12-16T08:00:00Z', track_data: { gassi: gassi(g) }, ...extra,
}) as unknown as TrainingSession;
const walk = (extra: Partial<WalkSummary> = {}): WalkSummary => ({
  id: 'w1', startedAt: '2026-12-16T08:00:00.000Z', dogIds: ['a', 'b'], distanceM: 2400, durationS: 1800,
  marks: { pee: 0, poo: 0 }, source: 'local', ...extra,
});
const training = (id: string, date: string, dog = 'a'): FeedItem => ({ id, dog_id: dog, session_date: date, created_at: `${date}T10:00:00Z`, source: 'unit' } as unknown as FeedItem);

beforeEach(() => {
  mockDb.row = null; mockDb.runs.length = 0; mockDb.changes = 1;
  mockEnqueue.mockClear(); mockCreateLocal.mockClear(); mockMaybeSingle.mockReset();
});

describe('«Als Training zählen»: gespeicherte Angabe', () => {
  it('nimmt Sparte und Notiz, kürzt zu lange Notizen und lehnt Leeres ab', () => {
    expect(parseGassiTraining({ discipline: ' Unterordnung ', note: ' Fuss ' })).toEqual({ discipline: 'Unterordnung', note: 'Fuss' });
    expect(parseGassiTraining({ discipline: 'UO', note: '' })).toEqual({ discipline: 'UO', note: null });
    expect(parseGassiTraining({ discipline: 'UO', note: 'x'.repeat(500) })?.note).toHaveLength(TRAINING_NOTE_MAX);
    expect(parseGassiTraining({ discipline: '  ' })).toBeNull();
    expect(parseGassiTraining(null)).toBeNull();
    expect(parseGassiTraining('UO')).toBeNull();
  });
  it('bleibt beim Lesen des Spaziergangs erhalten, alte Spaziergänge ohne Angabe bleiben gültig', () => {
    expect(parseGassiData(gassi({ training: { discipline: 'UO', note: null } }))?.training).toEqual({ discipline: 'UO', note: null });
    const old = parseGassiData(gassi());
    expect(old).not.toBeNull();
    expect(old?.training).toBeUndefined();
  });
});

describe('Trainingszahlen: nur Spaziergänge mit «Als Training zählen»', () => {
  it('die Zeitleiste übernimmt nur markierte Spaziergänge, mit Sparte, Notiz und allen Hunden', () => {
    expect(gassiTrainingToFeedItem(session())).toBeNull();
    const it = gassiTrainingToFeedItem(session({}, { training: { discipline: 'Unterordnung', note: 'Fuss' } }));
    expect(it).toMatchObject({ sessionType: 'gassi', notes: 'Fuss', duration_sec: 1800, distance_meters: 2400, walk: { dogIds: ['a', 'b'], training: true } });
    expect(it?.exercises?.[0]).toMatchObject({ discipline: 'Unterordnung', exercise_name: 'Fuss' });
    const feed = buildFeed([], [session(), session({ id: 'w2' }, { training: { discipline: 'UO', note: null } })]);
    expect(feed.map(f => f.id)).toEqual(['w2']);
  });
  it('Ringe: ein markierter Spaziergang zählt einmal je Hund, ein normaler gar nicht', () => {
    const marked = gassiTrainingToFeedItem(session({}, { training: { discipline: 'UO', note: null } }))!;
    const plain = { ...marked, walk: { dogIds: ['a', 'b'], training: false } };
    expect(trainingItemsFromFeed([marked])).toEqual([{ dogIds: ['a', 'b'], at: '2026-12-16', amount: 1 }]);
    expect(trainingItemsFromFeed([plain])).toEqual([]);
    expect(trainingItemsFromFeed([{ ...marked, walk: undefined }])).toEqual([]);
  });
});

describe('Journal: Spaziergänge als Einträge', () => {
  const names = { a: 'Malu', b: 'Rhea' };
  it('Spaziergang wird Eintrag mit beiden Hunden, Dauer, Strecke und Kennzeichen', () => {
    const it = walkToFeedItem(walk(), 'Spaziergang', names)!;
    expect(isWalkItem(it)).toBe(true);
    expect(it).toMatchObject({ id: 'w1', dog_id: 'a', duration_sec: 1800, distance_meters: 2400, dog: { name: 'Malu, Rhea' }, walk: { dogIds: ['a', 'b'], training: false } });
    expect(it.exercises?.[0].discipline).toBe('Spaziergang');
    expect(countsAsTraining(it)).toBe(false);
    const tr = walkToFeedItem(walk({ training: { discipline: 'Unterordnung', note: 'Fuss' } }), 'Spaziergang', names)!;
    expect(tr.exercises?.[0].discipline).toBe('Unterordnung');
    expect(countsAsTraining(tr)).toBe(true);
    expect(walkToFeedItem(walk({ startedAt: null }), 'Spaziergang', names)).toBeNull();
    expect(walkToFeedItem(walk({ manual: true }), 'x', {})?.walk.manual).toBe(true);
  });
  it('mischt nach Datum, zeigt markierte Spaziergänge nicht doppelt', () => {
    const w = walkToFeedItem(walk({ training: { discipline: 'UO', note: null } }), 'Spaziergang', names)!;
    const fromFeed = gassiTrainingToFeedItem(session({}, { training: { discipline: 'UO', note: null } }))!;
    const all = mergeJournal([training('t1', '2026-12-17'), fromFeed, training('t0', '2026-12-15')], [w]);
    expect(all.map(x => x.id)).toEqual(['t1', 'w1', 't0']);
    expect(all.filter(countsAsTraining).map(x => x.id)).toEqual(['t1', 'w1', 't0']);
    expect(countsAsTraining(training('t9', '2026-12-01'))).toBe(true);
  });
  it('Hundefilter: Spaziergang mit zwei Hunden erscheint bei beiden', () => {
    const w = walkToFeedItem(walk(), 'Spaziergang', names)!;
    expect(forDogFilter([w], 'b')[0].dog_id).toBe('b');
    expect(forDogFilter([w], 'a')[0]).toBe(w);
    expect(forDogFilter([w], null)).toEqual([w]);
    expect(WALK_FILTER).not.toBe('');
  });
  it('lokale Liste liest die Angabe aus dem Spaziergang', () => {
    const s = summarizeLocalWalk({ local_id: 'w1', user_id: 'u1', type: 'gassi', started_at: '2026-12-16T08:00:00Z', deleted_at: null,
      payload_json: JSON.stringify({ gassi: gassi({ training: { discipline: 'UO', note: 'x' } }) }) } as never);
    expect(s?.training).toEqual({ discipline: 'UO', note: 'x' });
  });
});

describe('setWalkTraining: nur eigener, nicht gelöschter Spaziergang', () => {
  const own: Row = { type: 'gassi', user_id: 'u1', deleted_at: null, payload_json: JSON.stringify({ gassi: gassi() }) };
  it('abgebrochenes Holen (lokale Zeile ohne Gassi-Daten): wird aus dem Konto ergänzt, nicht neu angelegt', async () => {
    mockDb.row = { ...own, payload_json: null };
    mockMaybeSingle.mockResolvedValue({ data: { id: 'w1', type: 'gassi', owner_id: 'u1', started_at: '2026-12-16T08:00:00Z', ended_at: null, gassi: gassi({ note: 'Wald' }) }, error: null });
    expect(await setWalkTraining('w1', 'u1', { discipline: 'UO', note: null })).toBe(true);
    expect(mockCreateLocal).not.toHaveBeenCalled();
    expect(JSON.parse(mockDb.runs[0].args[0] as string)).toMatchObject({ distanceM: 2400, note: 'Wald' });
  });
  it('ohne Gassi-Daten und ohne Konto-Stand: nichts schreiben, kein Upload', async () => {
    mockDb.row = { ...own, payload_json: null };
    mockMaybeSingle.mockResolvedValue({ data: null, error: { message: 'offline' } });
    expect(await setWalkTraining('w1', 'u1', { discipline: 'UO', note: null })).toBe(false);
    expect(mockDb.runs).toHaveLength(0); expect(mockEnqueue).not.toHaveBeenCalled();
  });
  it('setzt die Angabe und merkt den Upload vor', async () => {
    mockDb.row = own;
    expect(await setWalkTraining('w1', 'u1', { discipline: 'UO', note: null })).toBe(true);
    const last = mockDb.runs[mockDb.runs.length - 1];
    expect(last.sql).toContain("json_set(payload_json, '$.gassi.training'");
    expect(last.args[0]).toBe(JSON.stringify({ discipline: 'UO', note: null }));
    expect(mockEnqueue).toHaveBeenCalledTimes(1);
  });
  it('Ausschalten entfernt nur die Angabe, der Spaziergang bleibt', async () => {
    mockDb.row = own;
    expect(await setWalkTraining('w1', 'u1', null)).toBe(true);
    expect(mockDb.runs[0].sql).toContain("json_remove(payload_json, '$.gassi.training')");
    expect(mockDb.runs[0].sql).not.toMatch(/delete\s+from|deleted_at\s*=/i);
  });
  it('fremde, gelöschte oder andere Einträge werden nicht angefasst', async () => {
    for (const row of [{ ...own, user_id: 'u2' }, { ...own, deleted_at: '2026-12-01' }, { ...own, type: 'track' }]) {
      mockDb.row = row;
      expect(await setWalkTraining('w1', 'u1', { discipline: 'UO', note: null })).toBe(false);
    }
    expect(mockDb.runs).toHaveLength(0);
    expect(mockEnqueue).not.toHaveBeenCalled();
    mockDb.row = own;
    expect(await setWalkTraining('w1', 'u1', { discipline: ' ', note: null })).toBe(false);
  });
  it('ohne Änderung in der Datenbank kein Upload', async () => {
    mockDb.row = own; mockDb.changes = 0;
    expect(await setWalkTraining('w1', 'u1', { discipline: 'UO', note: null })).toBe(false);
    expect(mockEnqueue).not.toHaveBeenCalled();
  });
  it('Spaziergang nur im Konto: wird erst vollständig aufs Gerät geholt, dann markiert', async () => {
    mockMaybeSingle.mockResolvedValue({ data: { id: 'w1', type: 'gassi', owner_id: 'u1', started_at: '2026-12-16T08:00:00Z', ended_at: null, gassi: gassi({ note: 'Wald' }) }, error: null });
    expect(await setWalkTraining('w1', 'u1', { discipline: 'UO', note: null })).toBe(true);
    expect(mockCreateLocal).toHaveBeenCalledWith(expect.objectContaining({ local_id: 'w1', user_id: 'u1', type: 'gassi', notes: 'Wald' }));
    const copied = JSON.parse(mockDb.runs[0].args[0] as string);
    expect(copied).toMatchObject({ dogIds: ['a', 'b'], distanceM: 2400, note: 'Wald' });
    expect(mockEnqueue).toHaveBeenCalledTimes(1);
  });
});

describe('Immer ganze Strecke (Entscheid 17.12.)', () => {
  it('nur «Ganz» und «Nur Zeit + km» sind wählbar, Standard ist «Ganz»', () => {
    expect(SETTABLE_ROUTE_MODES).toEqual(['full', 'none']);
    expect(DEFAULT_ROUTE_MODE).toBe('full');
    expect(effectiveRouteMode('noHome')).toBe('full');
    expect(effectiveRouteMode('none')).toBe('none');
    expect(effectiveRouteMode(undefined)).toBe('full');
  });
  it('alte Einstellung «Ohne Heimzone» gilt als «Ganz», «Nur Zeit + km» bleibt', async () => {
    await AsyncStorage.clear();
    expect(await getRouteMode('u1')).toBe('full');
    await AsyncStorage.setItem('anyvo.gassi.routeMode.v1.u1', 'noHome');
    expect(await getRouteMode('u1')).toBe('full');
    await AsyncStorage.setItem('anyvo.gassi.routeMode.v1.u1', 'none');
    expect(await getRouteMode('u1')).toBe('none');
  });
  it('eine vor dem Update gestartete Aufnahme speichert ebenfalls ganz', () => {
    const base = { version: 1, walkId: 'w1', userId: 'u1', dogIds: ['a'], tempC: null, startedAt: 1_000_000, points: [], marks: [], pausedAt: null, pausedMs: 0, lastAccuracy: null, jumpCandidates: [] };
    expect(parseActiveWalk({ ...base, routeMode: 'noHome' })?.routeMode).toBe('full');
    expect(parseActiveWalk({ ...base, routeMode: 'none' })?.routeMode).toBe('none');
  });
  it('gespeicherte ältere Spaziergänge behalten ihren Wert (fehlendes Heimzonen-Stück bleibt erklärt)', () => {
    expect(parseGassiData(gassi({ routeMode: 'noHome', homeCut: true }))?.routeMode).toBe('noHome');
  });
});

describe('Neue Texte in allen Sprachen', () => {
  const keys = ['journalWalkTag', 'journalTrainingTag', 'countAsTraining', 'countAsTrainingHint', 'trainingSparte', 'trainingWhat', 'trainingWhatPlaceholder', 'trainingSave', 'trainingSaved', 'trainingFailed', 'routeFullHint', 'notTraining'] as const;
  it.each(Object.entries(gassiResources))('%s', (_lang, dict) => {
    for (const k of keys) expect((dict as Record<string, string>)[k]?.trim()).toBeTruthy();
    expect((dict as Record<string, string>).journalTrainingTag).toContain('{discipline}');
  });
});
