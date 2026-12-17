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
jest.mock('@/features/partners/components/PartnerSportTip', () => ({ PartnerSportTip: 'PartnerSportTip' }));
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
  zughundLiveContent: jest.requireActual('@/features/zughund/liveStatus').zughundLiveContent,
}));
jest.mock('@/i18n', () => { const v = { t: (k: string) => k, locale: 'de' }; return { useT: () => v }; });
jest.mock('@/features/zughund/i18n', () => { const f = (k: string, p?: Record<string, unknown>) => (p ? `${k}:${JSON.stringify(p)}` : k); return { useZughundT: () => f }; });
jest.mock('@/hooks/useSession', () => { const v = { session: { user: { id: 'u1' } } }; return { useSession: () => v }; });
// Absichtlich jedes Mal ein neues Array (wie useDogs beim Laden): darf keine Render-Schleife auslösen.
jest.mock('@/hooks/useDogs', () => ({ useDogs: () => ({ dogs: [{ id: 'dog-1', name: 'Malu' }] }) }));
jest.mock('@/features/tracking/components/TrackingMap', () => ({ TrackingMap: () => null }));
jest.mock('@/features/zughund/share/usePhotoData', () => ({ usePhotoData: () => null }));
jest.mock('@/features/tracking/components/HoldToStopButton', () => ({ HoldToStopButton: () => null }));
jest.mock('@/features/tracking/hooks/useTrackVoiceGuidance', () => ({ speechLanguage: () => 'de-CH' }));
jest.mock('@/features/tracking/utils/haptics', () => ({ hapticSuccess: jest.fn(), hapticTap: jest.fn(), hapticMarker: jest.fn() }));
jest.mock('@/features/sync/services/syncEngine', () => ({ syncNow: jest.fn(async () => undefined) }));
jest.mock('@/services/weatherService', () => ({ fetchCurrentWeather: jest.fn(async () => ({ temperature: 4, humidity: 82 })) }));
jest.mock('expo-keep-awake', () => ({ activateKeepAwakeAsync: jest.fn(async () => undefined), deactivateKeepAwake: jest.fn() }));
const mockUuid = jest.fn(() => 'run-new');
jest.mock('expo-crypto', () => ({ randomUUID: () => mockUuid() }));
jest.mock('expo-speech', () => ({ speak: jest.fn() }));
jest.mock('expo-audio', () => ({ setIsAudioActiveAsync: jest.fn(async () => undefined), setAudioModeAsync: jest.fn(async () => undefined) }));
jest.mock('@/lib/greetingAudioSafety', () => ({ setAppAudioModeAsync: jest.fn(async () => undefined) }));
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

const mockDelete = jest.fn(async (..._a: unknown[]) => true);
jest.mock('@/features/zughund/delete', () => ({ deleteZughundRun: (...a: unknown[]) => mockDelete(...a) }));
// Wischzeile und Menü vereinfacht: Aktionen erscheinen als Knöpfe mit ihrer Beschriftung.
jest.mock('@/components/ui/AnyvoSwipeRow', () => {
  const { Text, TouchableOpacity, View } = jest.requireActual('react-native');
  return {
    AnyvoSwipeRow: ({ children, onPress, onLongPress, rightActions, testID }: any) => (
      <View testID={testID}>
        <TouchableOpacity onPress={onPress} onLongPress={onLongPress} testID={`${testID}-row`}>{children}</TouchableOpacity>
        {rightActions.map((a: any) => <TouchableOpacity key={a.key} onPress={a.onPress} testID={`${testID}-swipe-${a.key}`}><Text>{`swipe:${a.label}`}</Text></TouchableOpacity>)}
      </View>
    ),
  };
});
jest.mock('@/components/ui/AnyvoActionMenu', () => {
  const { Text, TouchableOpacity, View } = jest.requireActual('react-native');
  return {
    AnyvoActionMenu: ({ visible, actions }: any) => (visible ? (
      <View>{actions.map((a: any) => <TouchableOpacity key={a.key} onPress={a.onPress}><Text>{`menu:${a.label}`}</Text></TouchableOpacity>)}</View>
    ) : null),
  };
});
let mockIsPro = true;
jest.mock('@/hooks/useCapabilities', () => ({ useCapabilities: () => ({ isPro: mockIsPro, loading: false }) }));
const mockClaim = jest.fn(async (_k?: unknown, _r?: unknown) => ({ status: 'ok', used: 1, limit: 2 }));
jest.mock('@/services/quotaService', () => ({
  claimNewbieQuota: (k: unknown, r: unknown) => mockClaim(k, r),
  quotaBlock: (st: string) => (st === 'ok' ? null : { code: st === 'exceeded' ? 'quota_exceeded' : 'quota_error', message: st }),
}));
jest.mock('@/features/home-zone/store', () => { const z: unknown[] = []; return { useHomeZones: () => z }; });
const mockToDataUrl = jest.fn();
jest.mock('@/features/zughund/share/ShareCanvas', () => {
  const { forwardRef, useImperativeHandle } = jest.requireActual('react');
  const { View } = jest.requireActual('react-native');
  return {
    routeBoxFor: () => ({ x: 0, y: 0, w: 100, h: 100 }),
    mapBoxFor: () => ({ x: 0, y: 0, w: 100, h: 100 }),
    ShareCanvas: forwardRef((p: any, ref: unknown) => {
      useImperativeHandle(ref, () => ({ toDataURL: (cb: (b: string) => void, o: unknown) => { mockToDataUrl(p.previewWidth, o); cb('AAAA'); } }));
      return <View testID={`canvas-${p.template}`} {...{ content: p.content, route: p.route, size: `${p.width}x${p.height}`, previewWidth: p.previewWidth }} />;
    }),
  };
});
jest.mock('expo-file-system/legacy', () => ({ cacheDirectory: 'file:///cache/', makeDirectoryAsync: jest.fn(), writeAsStringAsync: jest.fn(), EncodingType: { Base64: 'base64' } }));
jest.mock('expo-sharing', () => ({ isAvailableAsync: jest.fn(async () => true), shareAsync: jest.fn(async () => undefined) }));
jest.mock('expo-image-picker', () => ({ requestMediaLibraryPermissionsAsync: jest.fn(), launchImageLibraryAsync: jest.fn() }));

import { Alert, Share } from 'react-native';
import Overview from '../index';
import ShareScreen from '../share/[id]';
import Detail from '../[id]';
import Run from '../run';

const texts = (r: ReactTestRenderer) => r.root.findAllByType(Text)
  .flatMap(n => (Array.isArray(n.props.children) ? n.props.children : [n.props.children])).filter((x: unknown) => typeof x === 'string') as string[];
const byId = (r: ReactTestRenderer, id: string) => {
  const n = r.root.findAll(x => x.props.testID === id)[0];
  if (!n) throw new Error(`fehlt: ${id}`);
  return n;
};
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
  jest.clearAllMocks(); mockParams = {}; mockBg = 'denied'; mockBusy = null; mockActive = null; mockIsPro = true;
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

describe('Newbie-Kontingent (2 Läufe pro Monat)', () => {
  it('Active fragt kein Kontingent an', async () => {
    let r!: ReactTestRenderer;
    await act(async () => { r = mount(<Run />); });
    await flush();
    await press(r, 'startRun');
    await press(r, 'continue');
    await flush();
    expect(mockClaim).not.toHaveBeenCalled();
    expect(mockRec.beginRun).toHaveBeenCalled();
  });

  it('Newbie mit freiem Lauf: bucht mit der Lauf-ID und startet', async () => {
    mockIsPro = false;
    let r!: ReactTestRenderer;
    await act(async () => { r = mount(<Run />); });
    await flush();
    await press(r, 'startRun');
    await press(r, 'continue');
    await flush();
    expect(mockClaim).toHaveBeenCalledWith('zughund', 'run-new');
    expect(mockRec.beginRun).toHaveBeenCalledWith(expect.objectContaining({ sessionId: 'run-new' }));
  });

  it('Newbie ohne freien Lauf: Hinweis mit Weg zu Active, kein Start', async () => {
    mockIsPro = false;
    mockClaim.mockResolvedValueOnce({ status: 'exceeded', used: 2, limit: 2 });
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    let r!: ReactTestRenderer;
    await act(async () => { r = mount(<Run />); });
    await flush();
    await press(r, 'startRun');
    await press(r, 'continue');
    await flush();
    expect(alert).toHaveBeenCalledWith('premium.newbieLimitTitle', 'premium.newbieZughundLimit', expect.anything());
    expect(mockRec.beginRun).not.toHaveBeenCalled();
    expect(mockRec.startWatchers).not.toHaveBeenCalled();
    alert.mockRestore();
  });

  it('Doppeltipp auf Start: genau eine Buchung, ein Lauf, Knopf gesperrt mit Ladeanzeige', async () => {
    mockIsPro = false;
    mockBg = 'granted';
    let release!: () => void;
    mockClaim.mockImplementationOnce(() => new Promise(res => { release = () => res({ status: 'ok', used: 1, limit: 2 }); }));
    let r!: ReactTestRenderer;
    await act(async () => { r = mount(<Run />); });
    await flush();
    const start = byId(r, 'zughund-start');
    await act(async () => { start.props.onPress(); });
    await flush();
    expect(mockClaim).toHaveBeenCalledTimes(1);
    expect(byId(r, 'zughund-start').props.disabled).toBe(true);
    // Zweiter (und dritter) Tipp während der Prüfung wird ignoriert.
    await act(async () => { byId(r, 'zughund-start').props.onPress(); byId(r, 'zughund-start').props.onPress(); });
    await flush();
    await act(async () => { release(); });
    await flush();
    expect(mockClaim).toHaveBeenCalledTimes(1);
    expect(mockClaim).toHaveBeenCalledWith('zughund', 'run-new');
    expect(mockRec.beginRun).toHaveBeenCalledTimes(1);
    expect(mockRec.startWatchers).toHaveBeenCalledTimes(1);
  });

  it('nach Netzfehler bucht der erneute Start dieselbe Lauf-ID (keine zweite Buchung)', async () => {
    mockIsPro = false;
    mockBg = 'granted';
    mockUuid.mockReturnValueOnce('run-a').mockReturnValueOnce('run-b');
    mockClaim.mockResolvedValueOnce({ status: 'error', used: 0, limit: 0 });
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    let r!: ReactTestRenderer;
    await act(async () => { r = mount(<Run />); });
    await flush();
    await act(async () => { byId(r, 'zughund-start').props.onPress(); });
    await flush();
    expect(mockRec.beginRun).not.toHaveBeenCalled();
    expect(byId(r, 'zughund-start').props.disabled).toBe(false);
    await act(async () => { byId(r, 'zughund-start').props.onPress(); });
    await flush();
    expect(mockClaim.mock.calls.map(c => c[1])).toEqual(['run-a', 'run-a']);
    expect(mockRec.beginRun).toHaveBeenCalledWith(expect.objectContaining({ sessionId: 'run-a' }));
    alert.mockRestore();
  });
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

it('Sehr kurzer Lauf: Rückfrage bietet Verwerfen und Trotzdem speichern', async () => {
  const short = { ...stored, points: points.slice(0, 3) };
  mockParams = { resume: 'finish' };
  mockRec.loadStoredRun.mockResolvedValue(short);
  mockRec.finishRun.mockResolvedValue(short);
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  let r!: ReactTestRenderer;
  await act(async () => { r = mount(<Run />); });
  await flush();
  await press(r, 'save');
  expect(mockSave).not.toHaveBeenCalled();
  const [title, body, buttons] = alert.mock.calls[0];
  expect([title, body]).toEqual(['tooShortTitle', 'tooShortDiscardBody']);
  expect(buttons!.map(b => b.text)).toEqual(['cancel', 'saveAnyway', 'discard']);
  await act(async () => { buttons!.find(b => b.text === 'discard')!.onPress!(); });
  await flush();
  expect(mockRec.clearActiveRun).toHaveBeenCalled();
  expect(mockSave).not.toHaveBeenCalled();
  alert.mockRestore();
});

it('Auswertung: Splits, Belastung und Nachholen in die Gesundheitsakte', async () => {
  const data: ZughundData = {
    version: 1, discipline: 'canicross', dogIds: ['dog-1'], gear: ['xback'], surfaces: ['forest'], heat: { tempC: 4, humidity: 82, level: 'good' },
    distanceM: 5000, durationS: 1591, movingS: 1500, elevationGainM: 46, splitsS: [331, 315, 291, 320, 334], route: [[47, 8, 0, null], [47.01, 8, 60, null]],
    checks: [{ ...emptyCheck('dog-1'), paws: 'red' }],
  technique: null, maxSpeedKmh: null, dogMode: 'pull', pauseCount: null, pauseS: null,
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
  expect(mockLive.start).toHaveBeenCalledWith(expect.objectContaining({ title: 'disc.canicross · Malu', subtitle: expect.stringContaining('1,20 km') }), 'liveChannel',
    // Grosse Anzeige (ab nächstem nativen Build): Zahlen getrennt, Balken im laufenden km.
    expect.objectContaining({ content: expect.objectContaining({ value: '1,20', unit: 'km', chip: '1,20 km', paused: false }) }));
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

describe('je Sportart', () => {
  const chipIds = (r: ReactTestRenderer, prefix: string) =>
    [...new Set(r.root.findAll(n => typeof n.props.testID === 'string' && n.props.testID.startsWith(prefix)).map(n => n.props.testID as string))];

  it('Start: Wechsel passt Material und Untergrund an, Skijöring fragt nach der Technik', async () => {
    let r!: ReactTestRenderer;
    await act(async () => { r = mount(<Run />); });
    await flush();
    expect(chipIds(r, 'zughund-gear-')).toContain('zughund-gear-waistbelt');
    expect(r.root.findAll(n => n.props.testID === 'zughund-technique')).toHaveLength(0);
    await press(r, 'gear.waistbelt');
    await press(r, 'gear.bungee');
    await press(r, 'surface.forest');

    await press(r, 'disc.bikejoring');
    expect(chipIds(r, 'zughund-gear-')).not.toContain('zughund-gear-waistbelt');
    expect(texts(r)).toEqual(expect.arrayContaining(['gear.antenna', 'gear.helmet']));
    await press(r, 'disc.scooter');
    expect(texts(r)).toContain('gear.antennaScooter');

    await press(r, 'disc.skijoring');
    expect(chipIds(r, 'zughund-surface-')).toEqual(['zughund-surface-loipe', 'zughund-surface-piste', 'zughund-surface-snowpath']);
    expect(r.root.findAll(n => n.props.testID === 'zughund-technique').length).toBeGreaterThan(0);
    await press(r, 'technique.skating');
    await press(r, 'surface.loipe');
    await press(r, 'startRun');
    await press(r, 'continue');
    await flush();
    // Bauchgurt und Waldweg fielen beim Wechsel weg, Ruckdämpfer blieb.
    expect(mockRec.beginRun).toHaveBeenCalledWith(expect.objectContaining({
      discipline: 'skijoring', technique: 'skating', gear: ['bungee'], surfaces: ['loipe'],
    }));
  });

  it('Canicross: keine Technik im Lauf und keine Ballen-Frage im Hundecheck', async () => {
    mockParams = { resume: 'finish' };
    mockRec.loadStoredRun.mockResolvedValue(stored);
    mockRec.finishRun.mockResolvedValue(stored);
    let r!: ReactTestRenderer;
    await act(async () => { r = mount(<Run />); });
    await flush();
    expect(texts(r)).not.toContain('pads');
    await press(r, 'save');
    await flush();
    const saved = mockSave.mock.calls[0][0] as { data: ZughundData };
    expect(saved.data.technique).toBeNull();
    expect(saved.data.maxSpeedKmh).toBeGreaterThan(0);
    expect(saved.data.pauseCount).toBe(0);
  });

  it('Dogtrekking: Ballen und Krallen im Hundecheck, Auffälligkeit geht in die Gesundheitsakte', async () => {
    const trek = { ...stored, discipline: 'dogtrekking' };
    mockParams = { resume: 'finish' };
    mockRec.loadStoredRun.mockResolvedValue(trek);
    mockRec.finishRun.mockResolvedValue(trek);
    let r!: ReactTestRenderer;
    await act(async () => { r = mount(<Run />); });
    await flush();
    expect(texts(r)).toContain('pads');
    await press(r, 'pads.worn');
    expect(texts(r)).toContain('healthToggle');
    await press(r, 'save');
    await flush();
    const saved = mockSave.mock.calls[0][0] as { data: ZughundData };
    expect(saved.data.checks[0].pads).toBe('worn');
    expect(mockHealth).toHaveBeenCalled();
    expect(mockSetChecks).toHaveBeenCalledWith('run-1', [{ ...emptyCheck('dog-1'), pads: 'worn', healthConditionId: 'hc-1' }]);
  });

  it('Unterwegs: Bikejöring zeigt km/h und Höchsttempo, Dogtrekking Höhe und Pausen', async () => {
    const long = Array.from({ length: 121 }, (_, i) => ({ lat: 47 + (i * 10) / M, lng: 8, t: 1_000_000 + i * 3000, accuracy: 5, altitude: null }));
    for (const [discipline, expected, absent] of [
      ['bikejoring', ['liveSpeed', 'liveMaxSpeed'], 'liveAvgPace'],
      ['dogtrekking', ['liveClimb', 'pauses'], 'liveMaxSpeed'],
    ] as const) {
      mockActive = { ...stored, discipline, points: long };
      mockParams = { resume: 'continue' };
      mockRec.loadStoredRun.mockResolvedValue(mockActive);
      let r!: ReactTestRenderer;
      await act(async () => { r = mount(<Run />); });
      await flush();
      expect(texts(r)).toEqual(expect.arrayContaining([...expected]));
      expect(texts(r)).not.toContain(absent);
      await act(async () => { mounted.pop()!.unmount(); });
    }
  });

  it('Auswertung: Höchsttempo, Technik und Ballen', async () => {
    const data: ZughundData = {
      version: 1, discipline: 'skijoring', dogIds: ['dog-1'], gear: ['skijorBelt'], surfaces: ['loipe'], heat: null,
      distanceM: 8000, durationS: 1800, movingS: 1700, elevationGainM: 20, splitsS: [220, 230], route: [[47, 8, 0, null], [47.01, 8, 60, null]],
      checks: [{ ...emptyCheck('dog-1'), pads: 'ok' }], technique: 'skating', maxSpeedKmh: 27.4, dogMode: 'pull', pauseCount: 1, pauseS: 150,
    };
    mockParams = { id: 'run-1' };
    mockDetail.mockResolvedValue({ id: 'run-1', startedAt: '2026-12-04T15:42:00Z', data, source: 'local' });
    let r!: ReactTestRenderer;
    await act(async () => { r = mount(<Detail />); });
    await flush();
    const s = texts(r);
    expect(s).toContain('27,4');
    expect(s).toContain('technique: technique.skating · gear.skijorBelt · surface.loipe');
    expect(s.some(x => x.includes('pads: pads.ok'))).toBe(true);
  });
});

describe('Verlauf löschen und teilen', () => {
  const runA = { id: 'a', startedAt: new Date().toISOString(), discipline: 'canicross', dogIds: ['dog-1'], distanceM: 0, durationS: 12, checks: [], source: 'local' };
  beforeEach(() => { mockRec.loadStoredRun.mockResolvedValue(null); mockList.mockResolvedValue([runA]); });

  it('Wischen → Löschen fragt nach und entfernt den Lauf erst nach Bestätigung', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    let r!: ReactTestRenderer;
    await act(async () => { r = mount(<Overview />); });
    await flush();
    await act(async () => { void byId(r, 'zughund-run-a-swipe-delete').props.onPress(); });
    expect(mockDelete).not.toHaveBeenCalled();
    const buttons = alert.mock.calls[0][2]!;
    expect(buttons.find(b => b.text === 'cancel')?.style).toBe('cancel');
    await act(async () => { buttons.find(b => b.style === 'destructive')!.onPress!(); });
    await flush();
    expect(mockDelete).toHaveBeenCalledWith('u1', runA);
    expect(texts(r)).not.toContain('disc.canicross · Malu');
    alert.mockRestore();
  });

  it('lange drücken öffnet das Menü mit Teilen', async () => {
    let r!: ReactTestRenderer;
    await act(async () => { r = mount(<Overview />); });
    await flush();
    await act(async () => { byId(r, 'zughund-run-a-row').props.onLongPress(); });
    await press(r, 'menu:share');
    expect(mockPush).toHaveBeenCalledWith('/zughund/share/a');
  });

  it('Löschen schlägt fehl: Lauf bleibt in der Liste', async () => {
    mockDelete.mockResolvedValueOnce(false);
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    let r!: ReactTestRenderer;
    await act(async () => { r = mount(<Overview />); });
    await flush();
    await act(async () => { void byId(r, 'zughund-run-a-swipe-delete').props.onPress(); });
    await act(async () => { alert.mock.calls[0][2]!.find(b => b.style === 'destructive')!.onPress!(); });
    await flush();
    expect(texts(r)).toContain('disc.canicross · Malu');
    expect(alert).toHaveBeenLastCalledWith('deleteFailed');
    alert.mockRestore();
  });

  it('Teilen: vier Vorlagen, Werte mit Hund, Sportart und Marke, Text teilen', async () => {
    mockParams = { id: 'z1' };
    mockDetail.mockResolvedValue({ id: 'z1', startedAt: '2026-12-05T08:00:00.000Z', source: 'local', data: {
      version: 1, discipline: 'bikejoring', dogIds: ['dog-1'], gear: [], surfaces: [], heat: null, distanceM: 8420, durationS: 1500, movingS: 1500,
      elevationGainM: 40, splitsS: [], route: [], checks: [], technique: null, maxSpeedKmh: 31.4, pauseCount: null, pauseS: null,
    } });
    const share = jest.spyOn(Share, 'share').mockResolvedValue({ action: 'sharedAction' } as never);
    let r!: ReactTestRenderer;
    await act(async () => { r = mount(<ShareScreen />); });
    await flush();
    const canvas = () => r.root.findAll(n => typeof n.props.testID === 'string' && n.props.testID.startsWith('canvas-') && n.props.content)[0];
    expect(canvas().props.testID).toBe('canvas-route');
    expect(canvas().props.content).toMatchObject({ discipline: 'disc.bikejoring', dogName: 'Malu', km: '8,42', recordedWith: 'recordedWith' });
    expect(canvas().props.content.stats.map((x: { label: string }) => x.label)).toEqual(['statTime', 'statSpeed', 'statMaxSpeed']);
    for (const tp of ['photo', 'dog', 'sticker']) {
      await act(async () => { byId(r, `zughund-share-tpl-${tp}`).props.onPress(); });
      expect(canvas().props.testID).toBe(`canvas-${tp}`);
    }
    expect(canvas().props.size).toBe('1080x1080');
    await act(async () => { byId(r, 'zughund-share-text').props.onPress(); });
    expect(share.mock.calls[0][0].message).toContain('shareMessage');
    expect(share.mock.calls[0][0].message).toContain('Malu');
    share.mockRestore();

    // Bild teilen: exportiert wird die volle Leinwand (1080 px breit), nicht die kleine Vorschau.
    mockToDataUrl.mockClear();
    const ratio = jest.requireActual('react-native').PixelRatio.get();
    await act(async () => { await byId(r, 'zughund-share-image').props.onPress(); });
    await flush();
    expect(mockToDataUrl).toHaveBeenCalledTimes(1);
    const [viewW, size] = mockToDataUrl.mock.calls[0] as [number, { width: number; height: number }];
    expect(viewW * ratio).toBeCloseTo(1080, 0);
    expect(size).toEqual(jest.requireActual('react-native').Platform.OS === 'ios'
      ? { width: Math.round(1080 / ratio), height: Math.round(1080 / ratio) } : { width: 1080, height: 1080 });
  });
});

describe('Hund läuft frei mit, Geschirre, Musik', () => {
  const ids = (r: ReactTestRenderer, prefix: string) =>
    [...new Set(r.root.findAll(n => typeof n.props.testID === 'string' && n.props.testID.startsWith(prefix)).map(n => n.props.testID as string))];
  const has = (r: ReactTestRenderer, id: string) => r.root.findAll(n => n.props.testID === id).length > 0;

  it('Canicross: «Läuft frei mit» zeigt Mitlauf-Art und Leinenhinweis, Zuggeschirre verschwinden; gespeichert als free', async () => {
    let r!: ReactTestRenderer;
    await act(async () => { r = mount(<Run />); });
    await flush();
    expect(has(r, 'zughund-dog-mode')).toBe(true);
    expect(texts(r)).toEqual(expect.arrayContaining(['gear.xback', 'gear.hback', 'gear.vback', 'gear.shortHarness']));
    await press(r, 'gear.xback');
    await press(r, 'gear.booties');
    await press(r, 'dogModeFree');
    expect(has(r, 'zughund-leash-note')).toBe(true);
    expect(ids(r, 'zughund-gear-')).not.toContain('zughund-gear-xback');
    expect(texts(r)).toEqual(expect.arrayContaining(['gear.offLeash', 'gear.handLeash', 'gear.beltLeash']));
    expect(texts(r)).not.toContain('gear.bikeSpacer');
    await press(r, 'gear.handLeash');
    await press(r, 'startRun');
    await press(r, 'continue');
    await flush();
    // X-Back fiel beim Wechsel weg, Booties blieben.
    expect(mockRec.beginRun).toHaveBeenCalledWith(expect.objectContaining({ discipline: 'canicross', dogMode: 'free', gear: ['booties', 'handLeash'] }));
  });

  it('Bikejöring frei: Velo-Abstandhalter statt Bauchgurt; Scooter hat keine Wahl', async () => {
    let r!: ReactTestRenderer;
    await act(async () => { r = mount(<Run />); });
    await flush();
    await press(r, 'disc.bikejoring');
    await press(r, 'dogModeFree');
    expect(texts(r)).toEqual(expect.arrayContaining(['gear.bikeSpacer', 'gear.helmet']));
    expect(texts(r)).not.toContain('gear.beltLeash');
    await press(r, 'disc.scooter');
    expect(has(r, 'zughund-dog-mode')).toBe(false);
    expect(has(r, 'zughund-leash-note')).toBe(false);
  });

  it('ⓘ neben «Geschirr» öffnet die Erklärung der vier Geschirre', async () => {
    let r!: ReactTestRenderer;
    await act(async () => { r = mount(<Run />); });
    await flush();
    const sheetVisible = () => r.root.findAll(n => n.props.testID === 'zughund-harness-info').length > 0
      && r.root.findAll(n => n.props.visible === true && n.findAll(x => x.props.testID === 'zughund-harness-info').length > 0).length > 0;
    expect(sheetVisible()).toBe(false);
    await act(async () => { byId(r, 'zughund-harness-info-open').props.onPress(); });
    expect(sheetVisible()).toBe(true);
    expect(texts(r)).toEqual(expect.arrayContaining(['harnessXTitle', 'harnessHTitle', 'harnessVTitle', 'harnessYTitle', 'harnessYExample']));
    await act(async () => { byId(r, 'zughund-harness-info-close').props.onPress(); });
    expect(sheetVisible()).toBe(false);
  });

  it('Hundecheck: freier Lauf wird mit dogMode free gespeichert und so betitelt', async () => {
    mockParams = { resume: 'finish' };
    const freeRun = { ...stored, dogMode: 'free' };
    mockRec.loadStoredRun.mockResolvedValue(freeRun);
    mockRec.finishRun.mockResolvedValue(freeRun);
    let r!: ReactTestRenderer;
    await act(async () => { r = mount(<Run />); });
    await flush();
    await press(r, 'save');
    await flush();
    const saved = mockSave.mock.calls[0][0] as { title: string; data: ZughundData };
    expect(saved.data.dogMode).toBe('free');
    expect(saved.title).toBe('disc.free.canicross');
  });

  it('Übersicht: freier Lauf heisst «Joggen mit Hund»', async () => {
    mockRec.loadStoredRun.mockResolvedValue(null);
    mockList.mockResolvedValue([{ id: 'b', startedAt: new Date().toISOString(), discipline: 'canicross', dogMode: 'free', dogIds: ['dog-1'], distanceM: 3000, durationS: 1200, checks: [], source: 'local' }]);
    let r!: ReactTestRenderer;
    await act(async () => { r = mount(<Overview />); });
    await flush();
    expect(texts(r)).toContain('disc.free.canicross · Malu');
  });
});
