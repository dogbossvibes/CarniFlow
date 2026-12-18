import AsyncStorage from '@react-native-async-storage/async-storage';
import { AppState } from 'react-native';

// Spaziergang-Aufnahme: gedrosseltes Sichern des Puffers (Akku), ohne Punkte zu verlieren.
let mockTask: ((body: unknown) => Promise<void>) | null = null;
let mockStarted = false;
jest.mock('expo-task-manager', () => ({ defineTask: (_name: string, fn: (body: unknown) => Promise<void>) => { mockTask = fn; } }));
jest.mock('expo-location', () => ({
  Accuracy: { High: 4 }, ActivityType: { Fitness: 3 },
  watchPositionAsync: async () => ({ remove: () => {} }),
  hasServicesEnabledAsync: async () => true,
  getBackgroundPermissionsAsync: async () => ({ status: 'granted' }),
  startLocationUpdatesAsync: async () => { mockStarted = true; },
  hasStartedLocationUpdatesAsync: async () => mockStarted,
  stopLocationUpdatesAsync: async () => { mockStarted = false; },
}));
// Beim Import meldet sich der Recorder für App-Wechsel an; den Zuhörer hier festhalten.
let mockAppStateListener: ((s: string) => void) | null = null;
jest.spyOn(AppState, 'addEventListener').mockImplementation(((_t: string, cb: (s: string) => void) => {
  mockAppStateListener = cb; return { remove: () => {} };
}) as never);

// eslint-disable-next-line @typescript-eslint/no-require-imports
const rec = require('../recorder') as typeof import('../recorder');
const { beginWalk, clearActiveWalk, finishWalk, flushActiveWalk, getActiveWalk, loadStoredWalk, startWalkWatchers } = rec;

const M = 111_195;
// 10 m Abstand, 10 s Zeitabstand: Gehtempo, wird angenommen.
const loc = (i: number) => ({ coords: { latitude: 47 + (i * 10) / M, longitude: 8, accuracy: 5, altitude: 400 }, timestamp: 1_000_000 + (i + 1) * 10_000 });
const meta = { walkId: 'w1', userId: 'u1', dogIds: ['d1'], routeMode: 'full' as const, tempC: null, startedAt: 1_000_000, routePlan: null };
const flush = async () => { for (let i = 0; i < 5; i++) await Promise.resolve(); };
const setItem = AsyncStorage.setItem as jest.Mock;

beforeEach(async () => {
  await clearActiveWalk();
  await AsyncStorage.clear();
  mockStarted = false;
});

it('Hintergrund-Punkte schreiben nicht jedes Mal die ganze Strecke, der Nachlauf sichert spätestens nach 10 s', async () => {
  jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] });
  try {
    await beginWalk(meta);
    await startWalkWatchers({ notificationTitle: 'x', notificationBody: 'y', allowBackground: true });
    const before = setItem.mock.calls.length;
    for (let i = 0; i < 4; i++) await mockTask!({ data: { locations: [loc(i)] }, error: null });
    await flush();
    expect(getActiveWalk()!.points).toHaveLength(4);
    expect(setItem.mock.calls.length - before).toBe(0);
    jest.advanceTimersByTime(10_000);
    await flush();
    expect(setItem.mock.calls.length - before).toBe(1);
    expect((await loadStoredWalk())!.points).toHaveLength(4);
  } finally { jest.useRealTimers(); }
});

it('beim Wechsel in den Hintergrund und beim Beenden wird sofort gesichert', async () => {
  await beginWalk(meta);
  await startWalkWatchers({ notificationTitle: 'x', notificationBody: 'y', allowBackground: true });
  await mockTask!({ data: { locations: [loc(0), loc(1)] }, error: null });
  await flush();
  expect((await loadStoredWalk())!.points).toHaveLength(0);
  mockAppStateListener!('background');
  await flush();
  expect((await loadStoredWalk())!.points).toHaveLength(2);
  await mockTask!({ data: { locations: [loc(2)] }, error: null });
  const done = await finishWalk();
  expect(done!.walk.points).toHaveLength(3);
  expect((await loadStoredWalk())!.points).toHaveLength(3);
});

it('nach dem Verwerfen schreibt der Nachlauf nichts mehr zurück', async () => {
  await beginWalk(meta);
  await startWalkWatchers({ notificationTitle: 'x', notificationBody: 'y', allowBackground: true });
  await mockTask!({ data: { locations: [loc(0)] }, error: null });
  await clearActiveWalk();
  await flushActiveWalk();
  expect(await loadStoredWalk()).toBeNull();
});
