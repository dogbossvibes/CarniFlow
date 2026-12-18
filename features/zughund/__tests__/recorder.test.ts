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
let mockAccuracyDeclined = false;
jest.mock('expo-location', () => ({
  Accuracy: { BestForNavigation: 6 }, ActivityType: { Fitness: 3 },
  watchPositionAsync: async (o: { mayShowUserSettingsDialog?: boolean }, cb: (loc: unknown) => void) => {
    if (mockAccuracyDeclined && o.mayShowUserSettingsDialog !== false) throw new Error('unsatisfied device settings');
    mockWatchCb = cb; return { remove: mockWatchRemove };
  },
  hasServicesEnabledAsync: async () => true,
  getBackgroundPermissionsAsync: async () => ({ status: mockBgStatus }),
  startLocationUpdatesAsync: async (...a: unknown[]) => { mockStarted = true; return mockStartUpdates(...a); },
  hasStartedLocationUpdatesAsync: async () => mockStarted,
  stopLocationUpdatesAsync: async (...a: unknown[]) => { mockStarted = false; return mockStopUpdates(...a); },
}));

import { AppState, Platform } from 'react-native';
// Beim Import meldet sich der Recorder für App-Wechsel an; den Zuhörer hier festhalten.
let mockAppStateListener: ((s: string) => void) | null = null;
jest.spyOn(AppState, 'addEventListener').mockImplementation(((_t: string, cb: (s: string) => void) => {
  mockAppStateListener = cb; return { remove: () => {} };
}) as never);
import type { ActiveRun } from '../recorder';

// Erst nach den Mock-Variablen laden (defineTask läuft beim Import).
// eslint-disable-next-line @typescript-eslint/no-require-imports
const rec = require('../recorder') as typeof import('../recorder');
const {
  beginRun, clearActiveRun, finishRun, getActiveRun, ingestFixes, loadStoredRun, parseActiveRun, pausedMsAt, setPaused,
  startWatchers, ZUGHUND_LOCATION_TASK, flushActiveRun,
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
  await flushActiveRun();
  const stored = await loadStoredRun();
  expect(stored!.points).toHaveLength(3);
});

it('Akku: Hintergrund-Punkte schreiben nicht jedes Mal die ganze Strecke, der Nachlauf sichert spätestens nach 5 s', async () => {
  jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] });
  try {
    await beginRun(meta);
    await startWatchers({ notificationTitle: 'x', notificationBody: 'y', allowBackground: true });
    const setItem = AsyncStorage.setItem as jest.Mock;
    const before = setItem.mock.calls.length;
    const writes = () => setItem.mock.calls.length - before;
    for (let i = 0; i < 4; i++) await mockTask!({ data: { locations: [loc(i, 1_001_000 + i * 1000)] }, error: null });
    await flush();
    expect(getActiveRun()!.points).toHaveLength(4);
    expect(writes()).toBe(0);          // früher: 4 Schreibvorgänge
    expect((await loadStoredRun())!.points).toHaveLength(0);
    jest.advanceTimersByTime(5000);
    await flush();
    expect(writes()).toBe(1);
    expect((await loadStoredRun())!.points).toHaveLength(4);
  } finally { jest.useRealTimers(); }
});

it('Akku: beim Wechsel in den Hintergrund wird sofort gesichert', async () => {
  await beginRun(meta);
  await startWatchers({ notificationTitle: 'x', notificationBody: 'y', allowBackground: true });
  await mockTask!({ data: { locations: [loc(0, 1_001_000), loc(1, 1_004_000)] }, error: null });
  await flush();
  expect((await loadStoredRun())!.points).toHaveLength(0);
  mockAppStateListener!('background');
  await flush();
  expect((await loadStoredRun())!.points).toHaveLength(2);
});

it('ohne Hintergrund-Freigabe nur Vordergrund', async () => {
  mockBgStatus = 'denied';
  await beginRun(meta);
  expect((await startWatchers({ notificationTitle: 'x', notificationBody: 'y', allowBackground: true })).background).toBe(false);
  expect(mockStartUpdates).not.toHaveBeenCalled();
});

it('Android, Standortgenauigkeit abgelehnt: der Lauf wird trotzdem aufgezeichnet', async () => {
  const os = Platform.OS;
  Object.defineProperty(Platform, 'OS', { value: 'android', configurable: true });
  mockAccuracyDeclined = true;
  try {
    await beginRun(meta);
    await startWatchers({ notificationTitle: 'x', notificationBody: 'y', allowBackground: false });
    mockWatchCb!(loc(0, 1_001_000));
    await flush();
    expect(getActiveRun()!.points).toHaveLength(1);
  } finally {
    mockAccuracyDeclined = false;
    Object.defineProperty(Platform, 'OS', { value: os, configurable: true });
  }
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
  // Muster aus der Bildschirmaufnahme 07.12.: ~50 km/h angenommen, dann schneller als 60 km/h,
  // danach blieb die Distanz für immer stehen, obwohl weiter GPS-Punkte kamen.
  const M = 111_320;
  const fixAt = (m: number, s: number) => ({ lat: 47 + m / M, lng: 8, t: 1_000_000 + s * 1000, accuracy: 5, altitude: null });
  const drive = (fromM: number, fromS: number, toS: number, kmh: number) =>
    Array.from({ length: toS - fromS }, (_, i) => fixAt(fromM + (kmh / 3.6) * (i + 1), fromS + i + 1));
  it('bleibt nach einem Abschnitt über dem Tempolimit nicht für immer stehen', () => {
    const slow = drive(0, 0, 10, 50);                 // 10 s mit 50 km/h: angenommen
    // 10 s mit 80 km/h, Punkte nur alle 2 s (44 m je Schritt): verworfen
    const fast = [1, 2, 3, 4, 5].map(i => fixAt((50 / 3.6) * 10 + (80 / 3.6) * 2 * i, 10 + 2 * i));
    const endFast = (50 / 3.6) * 10 + (80 / 3.6) * 10;
    const after = drive(endFast, 20, 40, 15);         // danach 15 km/h: muss wieder zählen
    let r = ingestFixes(base, [fixAt(0, 0), ...slow]).run;
    expect(r.points).toHaveLength(11);
    r = ingestFixes(r, fast).run;
    expect(r.points).toHaveLength(11);               // über 60 km/h zählt weiterhin nicht
    for (const f of after) r = ingestFixes(r, [f]).run;   // einzeln wie im Vordergrund
    expect(r.points.length).toBeGreaterThan(11 + 15);
    expect(r.points[r.points.length - 1]).toEqual(after[after.length - 1]);
    expect(r.jumpCandidates).toEqual([]);
  });
  it('verwirft einen einzelnen GPS-Ausreisser weiterhin', () => {
    const walk = drive(0, 0, 5, 10);
    let r = ingestFixes(base, [fixAt(0, 0), ...walk]).run;
    const lastM = (10 / 3.6) * 5;
    r = ingestFixes(r, [fixAt(lastM + 400, 6)]).run;   // 400 m in 1 s
    r = ingestFixes(r, drive(lastM, 6, 12, 10)).run;
    expect(r.points.some(p => p.t === 1_006_000)).toBe(false);
    expect(r.points).toHaveLength(12);
  });
  it('liest gesammelte Sprünge aus dem Speicher, ältere Puffer ohne Feld bleiben gültig', () => {
    expect(parseActiveRun(base)!.jumpCandidates).toEqual([]);
    expect(parseActiveRun({ ...base, jumpCandidates: [fixAt(0, 0), { lat: 'x' }] })!.jumpCandidates).toEqual([fixAt(0, 0)]);
  });
  it('pausedMsAt zählt die laufende Pause mit', () => {
    expect(pausedMsAt({ pausedAt: 1000, pausedMs: 500 }, 3000)).toBe(2500);
    expect(pausedMsAt({ pausedAt: null, pausedMs: 500 }, 3000)).toBe(500);
  });
});
