import AsyncStorage from '@react-native-async-storage/async-storage';

// Aufnahme: eigener Hintergrund-Task, Puffer in AsyncStorage bis zum Speichern.
let mockTask: ((body: unknown) => Promise<void>) | null = null;
let mockTaskName: string | null = null;
const mockWatchRemove = jest.fn();
let mockWatchCb: ((loc: unknown) => void) | null = null;
let mockBgStatus = 'granted';
const mockStartUpdates = jest.fn(async (..._a: unknown[]) => undefined);
const mockStopUpdates = jest.fn(async (..._a: unknown[]) => undefined);
let mockStarted = false;
jest.mock('expo-task-manager', () => ({ defineTask: (name: string, fn: (body: unknown) => Promise<void>) => { mockTaskName = name; mockTask = fn; } }));
jest.mock('expo-location', () => ({
  Accuracy: { BestForNavigation: 6 }, ActivityType: { Fitness: 3 },
  watchPositionAsync: async (_o: unknown, cb: (loc: unknown) => void) => { mockWatchCb = cb; return { remove: mockWatchRemove }; },
  getBackgroundPermissionsAsync: async () => ({ status: mockBgStatus }),
  startLocationUpdatesAsync: async (...a: unknown[]) => { mockStarted = true; return mockStartUpdates(...a); },
  hasStartedLocationUpdatesAsync: async () => mockStarted,
  stopLocationUpdatesAsync: async (...a: unknown[]) => { mockStarted = false; return mockStopUpdates(...a); },
}));

import type { ActiveRun } from '../recorder';

// Erst nach den Mock-Variablen laden (defineTask läuft beim Import).
// eslint-disable-next-line @typescript-eslint/no-require-imports
const rec = require('../recorder') as typeof import('../recorder');
const {
  beginRun, clearActiveRun, finishRun, getActiveRun, ingestFixes, loadStoredRun, parseActiveRun, pausedMsAt, setPaused,
  startWatchers, ZUGHUND_LOCATION_TASK,
} = rec;

const M = 111_195;
const loc = (i: number, t: number, accuracy = 5) => ({ coords: { latitude: 47 + (i * 10) / M, longitude: 8, accuracy, altitude: 400 }, timestamp: t });
const meta = { sessionId: 'run-1', userId: 'u1', discipline: 'canicross' as const, dogIds: ['d1'], gear: [], surfaces: [], heat: null, voice: false, startedAt: 1_000_000 };
const flush = async () => { for (let i = 0; i < 5; i++) await Promise.resolve(); };

beforeEach(async () => {
  await clearActiveRun();
  await AsyncStorage.clear();
  mockBgStatus = 'granted'; mockStarted = false;
  mockStartUpdates.mockClear(); mockStopUpdates.mockClear(); mockWatchRemove.mockClear();
});

it('registriert einen eigenen Task, nie den der Fährte', () => {
  expect(mockTaskName).toBe(ZUGHUND_LOCATION_TASK);
  expect(ZUGHUND_LOCATION_TASK).not.toBe('anyvo-faehrte-bg');
});

it('nimmt Punkte aus Vordergrund und Hintergrund auf, verwirft Doppelte und sichert sie', async () => {
  await beginRun(meta);
  const r = await startWatchers({ notificationTitle: 'x', notificationBody: 'y', allowBackground: true });
  expect(r.background).toBe(true);
  expect(mockStartUpdates).toHaveBeenCalledWith(ZUGHUND_LOCATION_TASK, expect.objectContaining({ foregroundService: expect.objectContaining({ notificationTitle: 'x' }) }));
  mockWatchCb!(loc(0, 1_001_000));
  await mockTask!({ data: { locations: [loc(0, 1_001_000), loc(1, 1_004_000), loc(2, 1_007_000)] }, error: null });
  await flush();
  expect(getActiveRun()!.points).toHaveLength(3);
  const stored = await loadStoredRun();
  expect(stored!.points).toHaveLength(3);
});

it('ohne Hintergrund-Freigabe nur Vordergrund', async () => {
  mockBgStatus = 'denied';
  await beginRun(meta);
  expect((await startWatchers({ notificationTitle: 'x', notificationBody: 'y', allowBackground: true })).background).toBe(false);
  expect(mockStartUpdates).not.toHaveBeenCalled();
});

it('während der Pause werden keine Punkte gezählt; Pausenzeit wird festgehalten', async () => {
  await beginRun(meta);
  await mockTask!({ data: { locations: [loc(0, 1_001_000)] }, error: null });
  await setPaused(true);
  await mockTask!({ data: { locations: [loc(5, 1_010_000)] }, error: null });
  expect(getActiveRun()!.points).toHaveLength(1);
  await setPaused(false);
  expect(getActiveRun()!.pausedAt).toBeNull();
  expect(getActiveRun()!.pausedMs).toBeGreaterThanOrEqual(0);
});

it('finishRun stoppt die Quellen, der Lauf bleibt bis clearActiveRun gespeichert', async () => {
  await beginRun(meta);
  await startWatchers({ notificationTitle: 'x', notificationBody: 'y', allowBackground: true });
  await mockTask!({ data: { locations: [loc(0, 1_001_000), loc(1, 1_004_000)] }, error: null });
  const done = await finishRun();
  expect(done!.points).toHaveLength(2);
  expect(mockWatchRemove).toHaveBeenCalled();
  expect(mockStopUpdates).toHaveBeenCalledWith(ZUGHUND_LOCATION_TASK);
  expect(await loadStoredRun()).not.toBeNull();
  await clearActiveRun();
  expect(await loadStoredRun()).toBeNull();
  expect(getActiveRun()).toBeNull();
});

it('Hintergrund-Punkte ohne laufenden Lauf werden ignoriert', async () => {
  await mockTask!({ data: { locations: [loc(0, 1_001_000)] }, error: null });
  expect(getActiveRun()).toBeNull();
});

describe('reine Hilfen', () => {
  const base: ActiveRun = { ...meta, version: 1, points: [], pausedAt: null, pausedMs: 0, lastAccuracy: null };
  it('parseActiveRun lehnt Kaputtes ab und liest Gültiges', () => {
    expect(parseActiveRun(null)).toBeNull();
    expect(parseActiveRun({ ...base, discipline: 'x' })).toBeNull();
    expect(parseActiveRun({ ...base, points: [{ lat: 47, lng: 8, t: 1 }, { lat: 'a' }] })!.points).toEqual([{ lat: 47, lng: 8, t: 1, accuracy: null, altitude: null }]);
  });
  it('ingestFixes merkt sich die Genauigkeit auch bei verworfenen Punkten', () => {
    const r = ingestFixes(base, [{ lat: 47, lng: 8, t: 1_001_000, accuracy: 80, altitude: null }]);
    expect(r.accepted).toBe(0);
    expect(r.run.lastAccuracy).toBe(80);
  });
  it('pausedMsAt zählt die laufende Pause mit', () => {
    expect(pausedMsAt({ pausedAt: 1000, pausedMs: 500 }, 3000)).toBe(2500);
    expect(pausedMsAt({ pausedAt: null, pausedMs: 500 }, 3000)).toBe(500);
  });
});
