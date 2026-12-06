import type React from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { Text } from 'react-native';
import { emptyCheck, type ZughundData } from '@/features/zughund/model';

// Bildschirme Zughundesport mit nachgebildeten Daten und Aufnahme.
const mockPush = jest.fn();
// Wie die echte Navigation: replace wird verhindert, solange die Sperre aktiv ist.
let mockPreventing = false;
const mockReplace = jest.fn((_href: string) => { if (mockPreventing) throw new Error('replace blockiert durch usePreventRemove'); });
let mockParams: Record<string, string> = {};
jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush, back: jest.fn(), replace: mockReplace, canGoBack: () => true }),
  useLocalSearchParams: () => mockParams,
  usePreventRemove: (on: boolean) => { mockPreventing = on; },
  useFocusEffect: (cb: () => void) => { const { useEffect } = jest.requireActual('react'); useEffect(cb, [cb]); },
}));
jest.mock('@expo/vector-icons', () => ({ Ionicons: 'Ionicons' }));
jest.mock('react-native-safe-area-context', () => {
  const { View } = jest.requireActual('react-native');
  return {
    SafeAreaView: ({ children }: { children?: React.ReactNode }) => <View>{children}</View>,
    useSafeAreaInsets: () => ({ top: 47, bottom: 34, left: 0, right: 0 }),
  };
});
jest.mock('expo-status-bar', () => ({ StatusBar: () => null }));
jest.mock('@/components/ui/Glass', () => ({ Glass: () => null }));
jest.mock('@/features/zughund/LiveMap', () => ({ ZughundLiveMap: () => null }));
const mockLive = { start: jest.fn(async (..._a: unknown[]) => undefined), update: jest.fn(async (..._a: unknown[]) => undefined), stop: jest.fn(async () => undefined) };
jest.mock('@/features/zughund/liveStatus', () => ({
  startLiveStatus: (...a: unknown[]) => mockLive.start(...a),
  updateLiveStatus: (...a: unknown[]) => mockLive.update(...a),
  stopLiveStatus: () => mockLive.stop(),
}));
jest.mock('@/i18n', () => { const v = { t: (k: string) => k, locale: 'de' }; return { useT: () => v }; });
jest.mock('@/features/zughund/i18n', () => { const f = (k: string, p?: Record<string, unknown>) => (p ? `${k}:${JSON.stringify(p)}` : k); return { useZughundT: () => f }; });
jest.mock('@/hooks/useSession', () => { const v = { session: { user: { id: 'u1' } } }; return { useSession: () => v }; });
// Absichtlich jedes Mal ein neues Array (wie useDogs beim Laden): darf keine Render-Schleife auslösen.
jest.mock('@/hooks/useDogs', () => ({ useDogs: () => ({ dogs: [{ id: 'dog-1', name: 'Malu' }] }) }));
jest.mock('@/features/tracking/components/TrackingMap', () => ({ TrackingMap: () => null }));
jest.mock('@/features/tracking/components/HoldToStopButton', () => ({ HoldToStopButton: () => null }));
jest.mock('@/features/tracking/hooks/useTrackVoiceGuidance', () => ({ speechLanguage: () => 'de-CH' }));
jest.mock('@/features/tracking/utils/haptics', () => ({ hapticSuccess: jest.fn(), hapticTap: jest.fn(), hapticMarker: jest.fn() }));
jest.mock('@/features/sync/services/syncEngine', () => ({ syncNow: jest.fn(async () => undefined) }));
jest.mock('@/services/weatherService', () => ({ fetchCurrentWeather: jest.fn(async () => ({ temperature: 4, humidity: 82 })) }));
jest.mock('expo-keep-awake', () => ({ activateKeepAwakeAsync: jest.fn(async () => undefined), deactivateKeepAwake: jest.fn() }));
jest.mock('expo-crypto', () => ({ randomUUID: () => 'run-new' }));
jest.mock('expo-speech', () => ({ speak: jest.fn() }));
let mockBg = 'denied';
jest.mock('expo-location', () => ({
  Accuracy: { Balanced: 3 },
  getForegroundPermissionsAsync: async () => ({ status: 'granted' }),
  requestForegroundPermissionsAsync: async () => ({ status: 'granted' }),
  getBackgroundPermissionsAsync: async () => ({ status: mockBg }),
  requestBackgroundPermissionsAsync: async () => ({ status: mockBg }),
  getLastKnownPositionAsync: async () => ({ coords: { latitude: 47, longitude: 8 } }),
  getCurrentPositionAsync: async () => null,
}));
const mockList = jest.fn();
const mockDetail = jest.fn();
jest.mock('@/features/zughund/history', () => ({
  listZughundRuns: (...a: unknown[]) => mockList(...a),
  loadZughundDetail: (...a: unknown[]) => mockDetail(...a),
  toLoadRuns: (l: { dogIds: string[]; startedAt: string; distanceM: number }[]) => l.map(r => ({ dogIds: r.dogIds, startedAt: r.startedAt, distanceM: r.distanceM })),
}));
const mockRec = {
  beginRun: jest.fn(async (_m?: unknown) => undefined), startWatchers: jest.fn(async (_o?: unknown) => ({ background: false })),
  finishRun: jest.fn(), clearActiveRun: jest.fn(async () => undefined), adoptStoredRun: jest.fn(async (_r?: unknown) => undefined),
  loadStoredRun: jest.fn(), setPaused: jest.fn(), getActiveRun: () => null, subscribeActiveRun: () => () => {},
  pausedMsAt: (r: { pausedMs: number }) => r.pausedMs,
};
jest.mock('@/features/zughund/recorder', () => ({
  beginRun: (...a: unknown[]) => (mockRec.beginRun as (...x: unknown[]) => unknown)(...a),
  startWatchers: (...a: unknown[]) => (mockRec.startWatchers as (...x: unknown[]) => unknown)(...a),
  finishRun: (...a: unknown[]) => (mockRec.finishRun as (...x: unknown[]) => unknown)(...a),
  clearActiveRun: (...a: unknown[]) => (mockRec.clearActiveRun as (...x: unknown[]) => unknown)(...a),
  adoptStoredRun: (...a: unknown[]) => (mockRec.adoptStoredRun as (...x: unknown[]) => unknown)(...a),
  loadStoredRun: (...a: unknown[]) => (mockRec.loadStoredRun as (...x: unknown[]) => unknown)(...a),
  setPaused: (...a: unknown[]) => (mockRec.setPaused as (...x: unknown[]) => unknown)(...a),
  getActiveRun: () => mockActive,
  subscribeActiveRun: () => () => {},
  pausedMsAt: (r: { pausedMs: number }) => r.pausedMs,
}));
let mockActive: unknown = null;
const mockSave = jest.fn(async (_i?: unknown) => 'run-1');
const mockSetChecks = jest.fn(async (_id?: unknown, _c?: unknown) => true);
jest.mock('@/features/zughund/localRepository', () => ({
  saveLocalZughundRun: (i: unknown) => mockSave(i), setLocalZughundChecks: (id: unknown, c: unknown) => mockSetChecks(id, c),
}));
let mockBusy: { kind: 'faehrte' | 'mantrail'; target: string | null } | null = null;
const mockAlertBusy = jest.fn();
jest.mock('@/features/zughund/recordingLock', () => ({
  activeFaehrteRecording: async () => mockBusy,
  alertFaehrteBusy: (...a: unknown[]) => mockAlertBusy(...a),
}));
const mockHealth = jest.fn(async (..._a: unknown[]) => 'hc-1');
jest.mock('@/features/zughund/health', () => ({ addCheckToHealthRecord: (...a: unknown[]) => mockHealth(...a) }));

import Overview from '../index';
import Detail from '../[id]';
import Run from '../run';

const texts = (r: ReactTestRenderer) => r.root.findAllByType(Text)
  .flatMap(n => (Array.isArray(n.props.children) ? n.props.children : [n.props.children])).filter((x: unknown) => typeof x === 'string') as string[];
const flush = () => act(async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); });
const press = (r: ReactTestRenderer, label: string) => {
  const n = r.root.findAll(x => typeof x.props.onPress === 'function' && x.findAllByType(Text).some(tx => tx.props.children === label))[0];
  if (!n) throw new Error(`Knopf fehlt: ${label}`);
  return act(async () => { await n.props.onPress(); });
};
const M = 111_195;
const points = Array.from({ length: 41 }, (_, i) => ({ lat: 47 + (i * 10) / M, lng: 8, t: 1_000_000 + i * 3000, accuracy: 5, altitude: null }));
const stored = { version: 1, sessionId: 'run-1', userId: 'u1', discipline: 'canicross', dogIds: ['dog-1'], gear: [], surfaces: [], heat: null,
  voice: false, startedAt: 1_000_000, points, pausedAt: null, pausedMs: 0, lastAccuracy: 5 };

// Jeden Bildschirm nach dem Test abbauen, sonst läuft die Lauf-Uhr über das Testende hinaus.
const mounted: ReactTestRenderer[] = [];
const mount = (el: React.ReactElement) => { const r = TestRenderer.create(el); mounted.push(r); return r; };
afterEach(async () => {
  await act(async () => { while (mounted.length) mounted.pop()!.unmount(); });
});

beforeEach(() => {
  jest.clearAllMocks(); mockParams = {}; mockBg = 'denied'; mockBusy = null; mockActive = null;
  mockList.mockResolvedValue([]);
});

it('Übersicht: Verlauf öffnet die Auswertung', async () => {
  mockRec.loadStoredRun.mockResolvedValue(null);
  mockList.mockResolvedValue([{ id: 'a', startedAt: new Date().toISOString(), discipline: 'canicross', dogIds: ['dog-1'], distanceM: 5000, durationS: 1591, checks: [], source: 'local' }]);
  let r!: ReactTestRenderer;
  await act(async () => { r = mount(<Overview />); });
  await flush();
  expect(texts(r)).toContain('disc.canicross · Malu');
  expect(texts(r)).toContain('5,0 km');   // Belastung letzte 7 Tage
  await press(r, 'disc.canicross · Malu');
  expect(mockPush).toHaveBeenCalledWith('/zughund/a');
});

it('Übersicht: unterbrochener Lauf wird angeboten', async () => {
  mockRec.loadStoredRun.mockResolvedValue(stored);
  let r!: ReactTestRenderer;
  await act(async () => { r = mount(<Overview />); });
  await flush();
  await press(r, 'resumeFinish');
  expect(mockPush).toHaveBeenCalledWith({ pathname: '/zughund/run', params: { resume: 'finish' } });
});

it('Start: Hitzeampel, ein Hund vorgewählt, Offenlegung vor dem Hintergrund-Standort', async () => {
  let r!: ReactTestRenderer;
  await act(async () => { r = mount(<Run />); });
  await flush();
  expect(texts(r)).toContain('heat.good');
  await press(r, 'startRun');
  expect(r.root.findAll(n => n.props.visible === true).length).toBeGreaterThan(0);
  expect(mockRec.beginRun).not.toHaveBeenCalled();
  await press(r, 'continue');
  await flush();
  expect(mockRec.beginRun).toHaveBeenCalledWith(expect.objectContaining({ sessionId: 'run-new', userId: 'u1', discipline: 'canicross', dogIds: ['dog-1'], heat: { tempC: 4, humidity: 82, level: 'good' } }));
  expect(mockRec.startWatchers).toHaveBeenCalledWith(expect.objectContaining({ allowBackground: true }));
});

it('Sperre: läuft eine Fährte, startet kein Zughund-Lauf (Hinweis mit Weg zur Aufzeichnung)', async () => {
  mockBusy = { kind: 'faehrte', target: '/track/legen?dogId=dog-1&id=t1' };
  let r!: ReactTestRenderer;
  await act(async () => { r = mount(<Run />); });
  await flush();
  await press(r, 'startRun');
  await flush();
  expect(mockAlertBusy).toHaveBeenCalledWith(mockBusy, expect.anything());
  expect(mockRec.beginRun).not.toHaveBeenCalled();
  expect(mockRec.startWatchers).not.toHaveBeenCalled();
});

it('Sperre: unterbrochenen Lauf nicht fortsetzen, solange ein Mantrail aufzeichnet; Puffer bleibt', async () => {
  mockParams = { resume: 'continue' };
  mockBusy = { kind: 'mantrail', target: '/mantrail/run?dogId=dog-1&id=m1' };
  mockRec.loadStoredRun.mockResolvedValue(stored);
  await act(async () => { mount(<Run />); });
  await flush();
  expect(mockAlertBusy).toHaveBeenCalledWith(mockBusy, expect.anything());
  expect(mockRec.adoptStoredRun).not.toHaveBeenCalled();
  expect(mockRec.startWatchers).not.toHaveBeenCalled();
  expect(mockRec.clearActiveRun).not.toHaveBeenCalled();
});

it('Hundecheck: speichert lokal, übernimmt gerötete Pfoten in die Gesundheitsakte, löscht erst danach den Puffer', async () => {
  mockParams = { resume: 'finish' };
  mockRec.loadStoredRun.mockResolvedValue(stored);
  mockRec.finishRun.mockResolvedValue(stored);
  let r!: ReactTestRenderer;
  await act(async () => { r = mount(<Run />); });
  await flush();
  expect(texts(r).some(x => x.startsWith('checkTitle'))).toBe(true);
  await press(r, 'paws.red');
  expect(texts(r)).toContain('healthToggle');
  await press(r, 'save');
  await flush();
  const saved = mockSave.mock.calls[0][0] as { localId: string; data: ZughundData };
  expect(saved.localId).toBe('run-1');
  expect(saved.data.distanceM).toBeGreaterThan(390);
  expect(saved.data.checks).toEqual([{ ...emptyCheck('dog-1'), paws: 'red' }]);
  expect(mockRec.clearActiveRun).toHaveBeenCalled();
  expect(mockSave.mock.invocationCallOrder[0]).toBeLessThan(mockRec.clearActiveRun.mock.invocationCallOrder[0]);
  expect(mockHealth).toHaveBeenCalled();
  expect(mockSetChecks).toHaveBeenCalledWith('run-1', [{ ...emptyCheck('dog-1'), paws: 'red', healthConditionId: 'hc-1' }]);
  expect(mockReplace).toHaveBeenCalledWith('/zughund/run-1');
});

it('Speichern schlägt fehl: Puffer bleibt erhalten', async () => {
  mockParams = { resume: 'finish' };
  mockRec.loadStoredRun.mockResolvedValue(stored);
  mockRec.finishRun.mockResolvedValue(stored);
  mockSave.mockRejectedValueOnce(new Error('db'));
  let r!: ReactTestRenderer;
  await act(async () => { r = mount(<Run />); });
  await flush();
  await press(r, 'save');
  await flush();
  expect(mockRec.clearActiveRun).not.toHaveBeenCalled();
  expect(mockReplace).not.toHaveBeenCalled();
});

it('Auswertung: Splits, Belastung und Nachholen in die Gesundheitsakte', async () => {
  const data: ZughundData = {
    version: 1, discipline: 'canicross', dogIds: ['dog-1'], gear: ['xback'], surfaces: ['forest'], heat: { tempC: 4, humidity: 82, level: 'good' },
    distanceM: 5000, durationS: 1591, movingS: 1500, elevationGainM: 46, splitsS: [331, 315, 291, 320, 334], route: [[47, 8, 0, null], [47.01, 8, 60, null]],
    checks: [{ ...emptyCheck('dog-1'), paws: 'red' }],
  };
  mockParams = { id: 'run-1' };
  mockDetail.mockResolvedValue({ id: 'run-1', startedAt: '2026-12-04T15:42:00Z', data, source: 'local' });
  mockList.mockResolvedValue([{ id: 'run-1', startedAt: '2026-12-04T15:42:00Z', dogIds: ['dog-1'], distanceM: 5000 }]);
  let r!: ReactTestRenderer;
  await act(async () => { r = mount(<Detail />); });
  await flush();
  const s = texts(r);
  expect(s).toContain('4:51');            // schnellster km
  expect(s).toContain('+46');
  expect(s).toContain('loadFirst');
  await press(r, 'healthRetry');
  await flush();
  expect(mockSetChecks).toHaveBeenCalledWith('run-1', [{ ...emptyCheck('dog-1'), paws: 'red', healthConditionId: 'hc-1' }]);
  expect(texts(r)).toContain('🐾 healthSaved');
});

it('Unterwegs: Vollbild-Karte mit Glas-Panel, Werte auf dem Sperrbildschirm, km-Banner', async () => {
  // 41 Punkte à 10 m = 400 m; dazu ein Lauf über 1,2 km für den km-Moment.
  const long = Array.from({ length: 121 }, (_, i) => ({ lat: 47 + (i * 10) / M, lng: 8, t: 1_000_000 + i * 3000, accuracy: 5, altitude: null }));
  mockActive = { ...stored, points: long, voice: true };
  mockParams = { resume: 'continue' };
  mockRec.loadStoredRun.mockResolvedValue(mockActive);
  let r!: ReactTestRenderer;
  await act(async () => { r = mount(<Run />); });
  await flush();
  expect(r.root.findAll(n => n.props.testID === 'zughund-sheet-medium').length).toBeGreaterThan(0);
  const km = r.root.findAll(n => n.props.testID === 'zughund-live-km' && n.type === Text)[0];
  expect(km.props.accessibilityLabel).toBe('1,20 km');
  // Sperrbildschirm/Benachrichtigung gestartet: Disziplin · Hund und Einzeiler.
  expect(mockLive.start).toHaveBeenCalledWith(expect.objectContaining({ title: 'disc.canicross · Malu', subtitle: expect.stringContaining('1,20 km') }), 'liveChannel');
  // km 1 war schon vor dem Fortsetzen vollendet: kein erneutes Banner.
  expect(r.root.findAll(n => n.props.testID === 'zughund-km-banner')).toHaveLength(0);
  // Panel gross (Screenreader «erhöhen»): Splits und Hinweis zur Routenfarbe sichtbar.
  const handle = r.root.findAll(n => n.props.accessibilityRole === 'adjustable' && typeof n.props.onAccessibilityAction === 'function')[0];
  await act(async () => { handle.props.onAccessibilityAction({ nativeEvent: { actionName: 'increment' } }); });
  expect(r.root.findAll(n => n.props.testID === 'zughund-sheet-large').length).toBeGreaterThan(0);
  expect(texts(r)).toContain('splits');
  expect(texts(r)).toContain('paceBands');
  // Halten zum Beenden ist da, kurzes Tippen beendet nicht.
  const hold = r.root.findAll(n => n.props.testID === 'zughund-hold-end' && typeof n.props.onPress === 'function')[0];
  await act(async () => { hold.props.onPress(); });
  expect(mockRec.finishRun).not.toHaveBeenCalled();
});
