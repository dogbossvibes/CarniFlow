import React from 'react';
import { Text } from 'react-native';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';

// Nachbau des expo-updates-Zustands: `setCtx` ändert ihn und benachrichtigt die Zuhörer.
type Ctx = { isStartupProcedureRunning: boolean; isUpdateAvailable: boolean; isUpdatePending: boolean; isDownloading: boolean; restartCount: number; downloadProgress?: number };
const mockBase: Ctx = { isStartupProcedureRunning: true, isUpdateAvailable: false, isUpdatePending: false, isDownloading: false, restartCount: 0 };
let mockCtx: Ctx = { ...mockBase };
const mockListeners = new Set<(e: { context: Ctx }) => void>();
const setCtx = (patch: Partial<Ctx>) => { mockCtx = { ...mockCtx, ...patch }; [...mockListeners].forEach(l => l({ context: mockCtx })); };
jest.mock('expo-updates', () => ({
  __esModule: true,
  isEnabled: true,
  isEmergencyLaunch: false,
  get latestContext() { return mockCtx; },
  addUpdatesStateChangeListener: (l: (e: { context: Ctx }) => void) => { mockListeners.add(l); return { remove: () => { mockListeners.delete(l); } }; },
  checkForUpdateAsync: jest.fn(),
  fetchUpdateAsync: jest.fn(),
  reloadAsync: jest.fn(),
}));
const mockUpdates = jest.requireMock('expo-updates') as Record<string, jest.Mock>;
const mockHasStarted = jest.fn();
jest.mock('expo-location', () => ({ hasStartedLocationUpdatesAsync: (...a: unknown[]) => mockHasStarted(...a) }));
jest.mock('@/features/tracking/native/backgroundLocationTask', () => ({ TRACK_LOCATION_TASK: 'anyvo-faehrte-bg' }));
jest.mock('@/features/tracking/native/searchKeepalive', () => ({ SEARCH_KEEPALIVE_TASK: 'anyvo-absuche-bg' }));
jest.mock('@/features/zughund/recorder', () => ({ ZUGHUND_LOCATION_TASK: 'anyvo-zughund-bg' }));
const mockPending = jest.fn();
const mockPeek = jest.fn();
jest.mock('@/features/tracking/store/trackPersist', () => ({ listPendingDogIds: () => mockPending(), peekPending: (id: string) => mockPeek(id) }));
jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'));
let mockByDog: Record<string, { status: string; updatedAt?: number }> = {};
let mockHydrated = true;
jest.mock('@/features/tracking/store/activeFaehrten', () => ({
  useActiveFaehrten: { getState: () => ({ hydrated: mockHydrated, hydrate: async () => { mockHydrated = true; }, byDog: mockByDog }) },
}));
let mockAppState = 'active';
let mockAppListener: ((s: string) => void) | null = null;
jest.mock('react-native/Libraries/AppState/AppState', () => ({ __esModule: true, default: {
  get currentState() { return mockAppState; },
  addEventListener: (_: string, l: (s: string) => void) => { mockAppListener = l; return { remove: () => { mockAppListener = null; } }; },
} }));
jest.mock('expo-image', () => ({ Image: () => null }));
jest.mock('@/i18n', () => ({ useT: () => ({ t: (k: string) => k }) }));

// eslint-disable-next-line import/first -- nach den jest.mock-Aufrufen importieren
import { OtaStartGate, isRecordingProtected, recordingProtection, __resetOtaStartGateForTests } from '../OtaStartGate';
// eslint-disable-next-line import/first -- nach den jest.mock-Aufrufen importieren
import AsyncStorage from '@react-native-async-storage/async-storage';
// eslint-disable-next-line import/first -- nach den jest.mock-Aufrufen importieren
import { OTA_START_DIAGNOSIS_KEY, loadStartDiagnosis } from '@/lib/otaStartDiagnosis';

let r: ReactTestRenderer;
const texts = () => r.root.findAllByType(Text).map(n => [].concat(n.props.children).join(''));

beforeEach(async () => {
  __resetOtaStartGateForTests(false);
  await AsyncStorage.clear();
  mockAppState = 'active'; mockByDog = {}; mockHydrated = true;
  mockPeek.mockReset().mockResolvedValue(null);
  mockUpdates.isEnabled = true as never; mockUpdates.isEmergencyLaunch = false as never;
  mockHasStarted.mockResolvedValue(false); mockPending.mockResolvedValue([]);
  mockCtx = { ...mockBase }; mockListeners.clear(); mockAppListener = null;
  mockUpdates.reloadAsync.mockReset().mockResolvedValue(undefined);
  mockUpdates.checkForUpdateAsync.mockClear(); mockUpdates.fetchUpdateAsync.mockClear();
});
afterAll(() => { __resetOtaStartGateForTests(null); });

describe('isRecordingProtected', () => {
  it('frei, wenn nichts läuft', async () => { expect(await isRecordingProtected()).toBe(false); });
  it('gesperrt bei laufendem Fährten-Hintergrund-Task', async () => { mockHasStarted.mockResolvedValue(true); expect(await isRecordingProtected()).toBe(true); });
  it('gesperrt beim Legen und bei der Absuche', async () => {
    mockByDog = { d1: { status: 'laying' } }; expect(await isRecordingProtected()).toBe(true);
    mockByDog = { d1: { status: 'searching' } }; expect(await isRecordingProtected()).toBe(true);
  });
  it('frei bei gelegter, wartender Fährte (nichts wird aufgenommen)', async () => { mockByDog = { d1: { status: 'laid' } }; expect(await isRecordingProtected()).toBe(false); });
  it('gesperrt bei frisch unterbrochener Aufnahme im Puffer', async () => { mockPending.mockResolvedValue(['d1']); mockPeek.mockResolvedValue({ status: 'laying', savedAt: Date.now() }); expect(await isRecordingProtected()).toBe(true); });
  it('gesperrt bei Start im Hintergrund', async () => { mockAppState = 'background'; expect(await isRecordingProtected()).toBe(true); });
  it('iOS-Kaltstart: wartet kurz, bis die App aktiv ist', async () => {
    mockAppState = 'inactive';
    const p = isRecordingProtected();
    mockAppState = 'active'; mockAppListener?.('active');
    expect(await p).toBe(false);
    expect(mockAppListener).toBeNull();
  });
  it('gesperrt, wenn die App nach «inactive» in den Hintergrund geht', async () => {
    mockAppState = 'inactive';
    const p = isRecordingProtected();
    mockAppState = 'background'; mockAppListener?.('background');
    expect(await p).toBe(true);
  });
  it('gesperrt, wenn die App nicht aktiv wird', async () => {
    jest.useFakeTimers();
    try {
      mockAppState = 'inactive';
      const p = isRecordingProtected();
      jest.advanceTimersByTime(1100);
      expect(await p).toBe(true);
    } finally { jest.useRealTimers(); }
  });
  it('im Zweifel gesperrt (Fehler)', async () => { mockPending.mockRejectedValue(new Error('x')); expect(await isRecordingProtected()).toBe(true); });
});

describe('OtaStartGate', () => {
  it('zeigt «wird aktualisiert», sobald der Start-Download läuft, und startet mit der neuen OTA neu', async () => {
    await act(async () => { r = TestRenderer.create(<OtaStartGate><Text>APP</Text></OtaStartGate>); });
    expect(texts()).toEqual([]);                       // Start-Fläche ohne Text, solange unklar
    await act(async () => { setCtx({ isUpdateAvailable: true, isDownloading: true, downloadProgress: 0.4 }); });
    expect(texts()).toEqual(['updates.startTitle', 'updates.startBody']);
    await act(async () => { setCtx({ isDownloading: false, isUpdatePending: true, isStartupProcedureRunning: false }); });
    expect(mockUpdates.reloadAsync).toHaveBeenCalledTimes(1);
    r.unmount();
  });

  it('stellt keine eigene Nachfrage an expo-updates (würde hinter dem Start-Download warten)', async () => {
    mockCtx = { ...mockBase, isUpdateAvailable: true, isDownloading: true };
    await act(async () => { r = TestRenderer.create(<OtaStartGate><Text>APP</Text></OtaStartGate>); });
    await act(async () => { setCtx({ isDownloading: false, isUpdatePending: true }); });
    expect(mockUpdates.checkForUpdateAsync).not.toHaveBeenCalled();
    expect(mockUpdates.fetchUpdateAsync).not.toHaveBeenCalled();
    expect(mockUpdates.reloadAsync).toHaveBeenCalledTimes(1);
    r.unmount();
  });

  it('lädt während einer Aufnahme nie neu und zeigt die App', async () => {
    mockByDog = { d1: { status: 'searching' } };
    mockCtx = { ...mockBase, isUpdatePending: true };
    await act(async () => { r = TestRenderer.create(<OtaStartGate><Text>APP</Text></OtaStartGate>); });
    expect(texts()).toEqual(['APP']);
    expect(mockUpdates.reloadAsync).not.toHaveBeenCalled();
    r.unmount();
  });

  it('ohne neue OTA: App startet normal, sobald die Start-Phase vorbei ist', async () => {
    await act(async () => { r = TestRenderer.create(<OtaStartGate><Text>APP</Text></OtaStartGate>); });
    await act(async () => { setCtx({ isStartupProcedureRunning: false }); });
    expect(texts()).toEqual(['APP']);
    expect(mockUpdates.reloadAsync).not.toHaveBeenCalled();
    r.unmount();
  });

  it('prüft nur einmal pro Start (Remount ohne neues Zuschauen)', async () => {
    mockCtx = { ...mockBase, isStartupProcedureRunning: false };
    await act(async () => { r = TestRenderer.create(<OtaStartGate><Text>APP</Text></OtaStartGate>); });
    r.unmount();
    mockCtx = { ...mockBase, isUpdatePending: true };
    await act(async () => { r = TestRenderer.create(<OtaStartGate><Text>APP</Text></OtaStartGate>); });
    expect(texts()).toEqual(['APP']);
    expect(mockUpdates.reloadAsync).not.toHaveBeenCalled();
    r.unmount();
  });

  it('im Entwicklungsbuild nie aktiv', async () => {
    __resetOtaStartGateForTests(true);
    mockCtx = { ...mockBase, isUpdatePending: true };
    await act(async () => { r = TestRenderer.create(<OtaStartGate><Text>APP</Text></OtaStartGate>); });
    expect(texts()).toEqual(['APP']);
    expect(mockUpdates.reloadAsync).not.toHaveBeenCalled();
    expect(mockListeners.size).toBe(0);
    r.unmount();
  });
});

describe('recordingProtection: welche Bedingung greift (Diagnose)', () => {
  it('null, wenn nichts läuft', async () => { expect(await recordingProtection()).toBeNull(); });
  it('background', async () => {
    mockAppState = 'background';
    expect(await recordingProtection()).toEqual({ reason: 'background', detail: 'background' });
  });
  it('location_task, mit offenen Registry-Einträgen als Code', async () => {
    mockHasStarted.mockResolvedValue(true);
    expect(await recordingProtection()).toEqual({ reason: 'location_task', detail: 'reg:none' });
    mockByDog = { d1: { status: 'laid' }, d2: { status: 'resting' } };
    expect(await recordingProtection()).toEqual({ reason: 'location_task', detail: 'reg:laid,resting' });
  });
  it('location_task auch, wenn die Abfrage scheitert (wie bisher geschützt)', async () => {
    mockHasStarted.mockRejectedValue(new Error('x'));
    expect(await recordingProtection()).toEqual({ reason: 'location_task', detail: 'query_failed·reg:none' });
  });
  it('laying_searching', async () => {
    mockByDog = { d1: { status: 'searching' }, d2: { status: 'laid' } };
    expect(await recordingProtection()).toEqual({ reason: 'laying_searching', detail: 'searching' });
  });
  it('pending_buffer: nur frisch unterbrochene Aufnahmen, Code ohne IDs', async () => {
    const now = Date.now();
    mockPending.mockResolvedValue(['dog-a', 'dog-b', 'dog-c']);
    mockPeek.mockImplementation(async (id: string) => id === 'dog-a'
      ? { status: 'laying', savedAt: now - 60_000 }
      : id === 'dog-b' ? { status: 'searching', savedAt: now - 2 * 3_600_000 }
      : { status: 'laid', savedAt: now - 60_000 });
    const p = await recordingProtection();
    expect(p).toEqual({ reason: 'pending_buffer', detail: '2×laying,searching·0d' });
    expect(p?.detail).not.toContain('dog-');
  });
  it('liegengebliebene Puffer (gelegt, ruhend, fertig, abgebrochen, alt) sperren nicht mehr', async () => {
    const now = Date.now();
    mockPending.mockResolvedValue(['a', 'b', 'c', 'd', 'e', 'f', 'g']);
    const buffers: Record<string, unknown> = {
      a: { status: 'laid', savedAt: now - 60_000 },
      b: { status: 'resting', savedAt: now - 60_000 },
      c: { status: 'completed', savedAt: now - 60_000 },
      d: { status: 'cancelled', savedAt: now - 12 * 86_400_000 },
      e: { status: 'laying', savedAt: now - 13 * 3_600_000 },
      f: { savedAt: now - 3 * 86_400_000 },   // Altformat ohne Status, alt
      g: null,                                // Slot inzwischen leer
    };
    mockPeek.mockImplementation(async (id: string) => buffers[id]);
    expect(await recordingProtection()).toBeNull();
  });
  it('frischer Altformat-Puffer ohne Status bleibt geschützt', async () => {
    mockPending.mockResolvedValue(['d1']);
    mockPeek.mockResolvedValue({ savedAt: Date.now() - 60_000 });
    expect(await recordingProtection()).toEqual({ reason: 'pending_buffer', detail: '1×legacy·0d' });
  });
  it('Zughund-Lauf oder Android-Absuche im Hintergrund schützt ebenfalls', async () => {
    mockHasStarted.mockImplementation(async (task: string) => task === 'anyvo-zughund-bg');
    expect(await recordingProtection()).toEqual({ reason: 'location_task', detail: 'reg:none' });
    mockHasStarted.mockImplementation(async (task: string) => task === 'anyvo-absuche-bg');
    expect(await recordingProtection()).toEqual({ reason: 'location_task', detail: 'reg:none' });
  });
  it('hängender «wird gelegt»-Eintrag älter als 12 h sperrt nicht', async () => {
    mockByDog = { d1: { status: 'laying', updatedAt: Date.now() - 3 * 86_400_000 } };
    expect(await recordingProtection()).toBeNull();
  });
  it('pending_buffer bleibt geschützt, auch wenn das Detail nicht lesbar ist', async () => {
    mockPending.mockResolvedValue(['d1']);
    mockPeek.mockRejectedValue(new Error('x'));
    expect(await recordingProtection()).toEqual({ reason: 'pending_buffer', detail: '1×?·?d' });
  });
  it('error: im Zweifel geschützt', async () => {
    mockPending.mockRejectedValue(new Error('x'));
    expect(await recordingProtection()).toEqual({ reason: 'error' });
  });
});

describe('OtaStartGate: speichert den letzten Grund lokal', () => {
  const mount = async () => { await act(async () => { r = TestRenderer.create(<OtaStartGate><Text>APP</Text></OtaStartGate>); }); };
  const flush = () => act(async () => { await new Promise(res => setTimeout(res, 0)); });

  it('no_update', async () => {
    await mount();
    await act(async () => { setCtx({ isStartupProcedureRunning: false }); });
    await flush();
    expect(await loadStartDiagnosis()).toMatchObject({ v: 1, reason: 'no_update' });
    act(() => { r.unmount(); });
  });

  it('protected mit Puffer-Code, ohne IDs im Speicher', async () => {
    mockPending.mockResolvedValue(['secret-dog-id']);
    mockPeek.mockResolvedValue({ status: 'searching', savedAt: Date.now() });
    mockCtx = { ...mockBase, isUpdatePending: true };
    await mount();
    await flush();
    expect(await loadStartDiagnosis()).toMatchObject({ reason: 'protected', protect: 'pending_buffer', detail: '1×searching·0d' });
    expect(await AsyncStorage.getItem(OTA_START_DIAGNOSIS_KEY)).not.toContain('secret-dog-id');
    expect(mockUpdates.reloadAsync).not.toHaveBeenCalled();
    act(() => { r.unmount(); });
  });

  it('reloaded wird vor dem Neustart gespeichert; der nächste JS-Start macht daraus reloaded_ok', async () => {
    mockCtx = { ...mockBase, isUpdatePending: true, isStartupProcedureRunning: false };
    await mount();
    await flush();
    expect(mockUpdates.reloadAsync).toHaveBeenCalledTimes(1);
    expect(await loadStartDiagnosis()).toMatchObject({ reason: 'reloaded' });
    act(() => { r.unmount(); });
    __resetOtaStartGateForTests(false);
    mockCtx = { ...mockBase, restartCount: 1 };
    await mount();
    await flush();
    expect(await loadStartDiagnosis()).toMatchObject({ reason: 'reloaded_ok' });
    act(() => { r.unmount(); });
  });

  it('reload_failed, wenn der Neustart scheitert', async () => {
    mockUpdates.reloadAsync.mockRejectedValue(new Error('x'));
    mockCtx = { ...mockBase, isUpdatePending: true, isStartupProcedureRunning: false };
    await mount();
    await flush();
    expect(await loadStartDiagnosis()).toMatchObject({ reason: 'reload_failed' });
    expect(texts()).toEqual(['APP']);
    act(() => { r.unmount(); });
  });

  it('check_timeout mit spätem Ausgang', async () => {
    jest.useFakeTimers();
    try {
      await act(async () => { r = TestRenderer.create(<OtaStartGate><Text>APP</Text></OtaStartGate>); });
      await act(async () => { jest.advanceTimersByTime(1600); });
      await act(async () => { await Promise.resolve(); });
      jest.useRealTimers();
      await flush();
      expect(await loadStartDiagnosis()).toMatchObject({ reason: 'check_timeout' });
      await act(async () => { setCtx({ isUpdatePending: true, isStartupProcedureRunning: false }); });
      await flush(); await flush();
      const d = await loadStartDiagnosis();
      expect(d?.late).toMatchObject({ phase: 'ready' });
      act(() => { r.unmount(); });
    } finally { jest.useRealTimers(); }
  });

  it('disabled bei Notfallstart', async () => {
    mockUpdates.isEmergencyLaunch = true as never;
    await mount();
    await flush();
    expect(await loadStartDiagnosis()).toMatchObject({ reason: 'disabled', detail: 'emergency' });
    expect(texts()).toEqual(['APP']);
    act(() => { r.unmount(); });
  });

  it('im Entwicklungsbuild wird nichts gespeichert', async () => {
    __resetOtaStartGateForTests(true);
    await mount();
    await flush();
    expect(await loadStartDiagnosis()).toBeNull();
    act(() => { r.unmount(); });
  });
});
