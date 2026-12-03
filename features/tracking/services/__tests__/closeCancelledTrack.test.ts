// «Abschliessen» einer abgebrochenen Fährte (Service + reine Recovery-Logik).
// Echte Registry + Pending (AsyncStorage-Mock), lokale SQLite gemockt (das SQL selbst prüft
// localTrackCancelClose.test.ts gegen eine echte SQLite). Belegt: nichts gelöscht, Abbruch bleibt,
// Wiederöffnen gesperrt, nach Neustart weiter geschlossen, Altdaten unverändert sichtbar.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useActiveFaehrten } from '@/features/tracking/store/activeFaehrten';
import { useTrackingStore } from '@/features/tracking/store/trackingStore';
import { loadPending, writePendingNow, type PendingTrack } from '@/features/tracking/store/trackPersist';
import {
  closeCancelledTrack, evaluateTrackRecovery, healActiveFaehrtenFromPending, reopenCancelledTrack,
} from '@/features/tracking/services/trackRecoveryService';
import { cancelledClosedAt, isClosedCancelled, TRACK_CANCELLED_CLOSED_KEY } from '@/features/tracking/store/trackRecovery';
import { dogRecoveryCandidates } from '@/features/tracking/services/dogTrackRecoveryService';

jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'));

const mockSession = jest.fn();
const mockLay = jest.fn();
const mockMarkers = jest.fn();
const mockSearch = jest.fn();
const mockCreateSession = jest.fn();
const mockClaimQuota = jest.fn();
const mockClearCancelled = jest.fn();
const mockClose = jest.fn();
const mockDeleteSearch = jest.fn();
const mockSetLifecycle = jest.fn();
jest.mock('@/features/training/repositories/localTrainingRepository', () => ({
  getLocalTrainingSessionById: (...a: unknown[]) => mockSession(...a),
  createLocalTrainingSession: (...a: unknown[]) => mockCreateSession(...a),
  clearLocalTrackCancelled: (...a: unknown[]) => mockClearCancelled(...a),
  closeLocalCancelledTrack: (...a: unknown[]) => mockClose(...a),
  setLocalTrackLifecycle: (...a: unknown[]) => mockSetLifecycle(...a),
  markLocalTrackCancelled: jest.fn(),
}));
jest.mock('@/features/tracking/native/liegezeitNotification', () => ({ endLiegezeitNotification: async () => undefined }));
jest.mock('@/features/tracking/repositories/localTrackRepository', () => ({
  getLayTrackPointsBySession: (...a: unknown[]) => mockLay(...a),
  getTrackMarkersBySession: (...a: unknown[]) => mockMarkers(...a),
  getSearchPointsBySession: (...a: unknown[]) => mockSearch(...a),
  deleteSearchPointsBySession: (...a: unknown[]) => mockDeleteSearch(...a),
}));
jest.mock('@/services/quotaService', () => ({ claimNewbieQuota: (...a: unknown[]) => mockClaimQuota(...a) }));

const LAY_END_ISO = '2026-11-27T17:30:00.000Z';
const LAY_END = Date.parse(LAY_END_ISO);
const layRow = (i: number) => ({ local_id: `p${i}`, session_local_id: 'sess-A', latitude: 47 + i * 1e-4, longitude: 8, accuracy: 4,
  altitude: null, speed: null, heading: null, timestamp: new Date(LAY_END - (10 - i) * 1000).toISOString(), point_type: 'lay' });
const sessionRow = (payload: Record<string, unknown> | string) => ({
  local_id: 'sess-A', user_id: 'user-1', dog_id: 'dog-A', type: 'track', status: 'completed', ended_at: LAY_END_ISO, started_at: '2026-11-27T17:00:00.000Z',
  duration_seconds: 300, deleted_at: null, payload_json: typeof payload === 'string' ? payload : JSON.stringify(payload),
});
const CANCELLED = { distanceMeters: 812, segments: [{ id: 's1' }], trackLifecycleStatus: 'cancelled', trackLifecycleUpdatedAt: '2026-11-27T18:00:00.000Z', trackLifecycleSource: 'resting_abort' };
const CLOSED = { ...CANCELLED, [TRACK_CANCELLED_CLOSED_KEY]: '2026-12-02T08:00:00.000Z' };
const pending = (over: Partial<PendingTrack> = {}): PendingTrack => ({
  sessionId: 'sess-A', dogId: 'dog-A', trackPoints: [0, 1, 2].map(i => ({ lat: 47 + i * 1e-4, lng: 8, accuracy: 4, t: LAY_END - (10 - i) * 1000 })),
  markers: [], runPoints: [], distanceMeters: 812, durationSeconds: 300,
  layFinishedAt: LAY_END, layStartedAt: LAY_END, startAnchor: null, savedAt: LAY_END, status: 'cancelled', ...over,
});
const restart = async () => {
  useTrackingStore.setState({ dogId: null, currentSessionId: null, trackPoints: [], isRecording: false });
  useActiveFaehrten.setState({ byDog: {}, hydrated: false });
};

beforeEach(async () => {
  await AsyncStorage.clear();
  useActiveFaehrten.setState({ byDog: {}, hydrated: true });
  useTrackingStore.setState({ dogId: null, currentSessionId: null, trackPoints: [], isRecording: false });
  [mockSession, mockLay, mockMarkers, mockSearch, mockCreateSession, mockClaimQuota, mockClearCancelled, mockClose, mockDeleteSearch, mockSetLifecycle].forEach(m => m.mockReset());
  mockSession.mockResolvedValue(sessionRow(CANCELLED));
  mockLay.mockResolvedValue([layRow(0), layRow(1), layRow(2)]);
  mockMarkers.mockResolvedValue([]);
  mockSearch.mockResolvedValue([]);
  mockClose.mockImplementation(async () => { mockSession.mockResolvedValue(sessionRow(CLOSED)); return true; });
});

describe('closeCancelledTrack («Abschliessen»)', () => {
  it('abgebrochen → Karte; abgeschlossen → bleibt «abgebrochen», keine Karte; nichts gelöscht, keine neue Session', async () => {
    await writePendingNow('dog-A', pending());
    const before = await evaluateTrackRecovery({ sessionId: 'sess-A', dogId: 'dog-A', userId: 'user-1' });
    expect(before).toMatchObject({ ok: false, reason: 'cancelled' });
    expect(isClosedCancelled(before)).toBe(false);

    expect(await closeCancelledTrack('sess-A', 'dog-A', 'user-1')).toEqual({ ok: true });
    expect(mockClose).toHaveBeenCalledWith('sess-A', 'dog-A');

    const after = await evaluateTrackRecovery({ sessionId: 'sess-A', dogId: 'dog-A', userId: 'user-1' });
    expect(after).toMatchObject({ ok: false, reason: 'cancelled', detail: { lifecycleSource: 'resting_abort', closedAt: CLOSED[TRACK_CANCELLED_CLOSED_KEY] } });
    expect(isClosedCancelled(after)).toBe(true);
    expect(await loadPending('dog-A')).toEqual(pending());   // Puffer unverändert, nicht gelöscht
    expect(mockDeleteSearch).not.toHaveBeenCalled();
    expect(mockSetLifecycle).not.toHaveBeenCalled();
    expect(mockCreateSession).not.toHaveBeenCalled();
    expect(mockClaimQuota).not.toHaveBeenCalled();
  });

  it('danach «Wieder öffnen» gesperrt (kein Marker entfernt, Puffer bleibt abgebrochen)', async () => {
    await writePendingNow('dog-A', pending());
    await closeCancelledTrack('sess-A', 'dog-A', 'user-1');
    expect(await reopenCancelledTrack('sess-A', 'dog-A', { userId: 'user-1' })).toEqual({ ok: false, reason: 'cancelled' });
    expect(mockClearCancelled).not.toHaveBeenCalled();
    expect((await loadPending('dog-A'))?.status).toBe('cancelled');
  });

  it('Neustart: bleibt abgeschlossen, Selbstheilung registriert nichts', async () => {
    await writePendingNow('dog-A', pending({ status: 'resting' }));
    await closeCancelledTrack('sess-A', 'dog-A', 'user-1');
    await restart();
    expect(await healActiveFaehrtenFromPending(['dog-A'])).toBe(0);
    expect(useActiveFaehrten.getState().get('dog-A')).toBeNull();
    expect(isClosedCancelled(await evaluateTrackRecovery({ sessionId: 'sess-A', dogId: 'dog-A', userId: 'user-1' }))).toBe(true);
  });

  it('entfernt nur einen Registry-Eintrag genau dieser Fährte, nie einen fremden', async () => {
    useActiveFaehrten.getState().upsert('dog-A', { sessionId: 'sess-OTHER', status: 'resting', startedAt: LAY_END });
    await closeCancelledTrack('sess-A', 'dog-A', 'user-1');
    expect(useActiveFaehrten.getState().get('dog-A')?.sessionId).toBe('sess-OTHER');
  });

  it('fremder Nutzer/Hund, nicht abgebrochen oder Schreibfehler → kein Abschluss', async () => {
    expect(await closeCancelledTrack('sess-A', 'dog-A', 'user-2')).toEqual({ ok: false, reason: 'not_found' });
    expect(await closeCancelledTrack('sess-A', 'dog-B', 'user-1')).toEqual({ ok: false, reason: 'not_found' });
    expect(await closeCancelledTrack(null, 'dog-A')).toEqual({ ok: false, reason: 'no_session' });
    mockSession.mockResolvedValue(sessionRow({ distanceMeters: 812 }));
    expect(await closeCancelledTrack('sess-A', 'dog-A', 'user-1')).toEqual({ ok: false, reason: 'not_cancelled' });
    expect(mockClose).not.toHaveBeenCalled();
    mockSession.mockResolvedValue(sessionRow(CANCELLED));
    mockClose.mockResolvedValueOnce(false);
    expect(await closeCancelledTrack('sess-A', 'dog-A', 'user-1')).toEqual({ ok: false, reason: 'not_cancelled' });
    mockClose.mockRejectedValueOnce(new Error('disk'));
    expect(await closeCancelledTrack('sess-A', 'dog-A', 'user-1')).toEqual({ ok: false, reason: 'failed' });
  });
});

describe('Altdaten', () => {
  it('Abbruch ohne Quelle/Zeitpunkt (Altbestand) → Karte wie bisher, abschliessbar', async () => {
    mockSession.mockResolvedValue(sessionRow({ distanceMeters: 5, trackLifecycleStatus: 'cancelled' }));
    const d = await evaluateTrackRecovery({ sessionId: 'sess-A', dogId: 'dog-A', userId: 'user-1' });
    expect(d).toEqual({ ok: false, reason: 'cancelled' });
    expect(isClosedCancelled(d)).toBe(false);
    mockClose.mockImplementation(async () => {
      mockSession.mockResolvedValue(sessionRow({ distanceMeters: 5, trackLifecycleStatus: 'cancelled', [TRACK_CANCELLED_CLOSED_KEY]: '2026-12-02T08:00:00.000Z' }));
      return true;
    });
    expect(await closeCancelledTrack('sess-A', 'dog-A', 'user-1')).toEqual({ ok: true });
    expect(isClosedCancelled(await evaluateTrackRecovery({ sessionId: 'sess-A', dogId: 'dog-A', userId: 'user-1' }))).toBe(true);
  });

  it('kaputtes/fehlendes JSON und verwaister Schlüssel ohne Abbruch zählen nicht als abgeschlossen', () => {
    expect(cancelledClosedAt(sessionRow('{kaputt'))).toBeNull();
    expect(cancelledClosedAt({ payload_json: null })).toBeNull();
    expect(cancelledClosedAt(sessionRow({ [TRACK_CANCELLED_CLOSED_KEY]: '2026-12-02T08:00:00.000Z' }))).toBeNull();
    expect(cancelledClosedAt(sessionRow({ ...CANCELLED, [TRACK_CANCELLED_CLOSED_KEY]: 'kein Datum' }))).toBeNull();
    expect(cancelledClosedAt(sessionRow(CLOSED))).toBe(CLOSED[TRACK_CANCELLED_CLOSED_KEY]);
  });

  it('Hundeprofil-Liste: abgeschlossene Fährte bleibt als Eintrag, offen nur die übrigen', () => {
    const rows = [
      { ...sessionRow(CLOSED), local_id: 'closed' },
      { ...sessionRow(CANCELLED), local_id: 'cancelled', started_at: '2026-11-20T17:00:00.000Z' },
      { ...sessionRow({ distanceMeters: 3 }), local_id: 'open', started_at: '2026-11-10T17:00:00.000Z' },
    ] as never[];
    expect(dogRecoveryCandidates(rows, 'user-1', 'dog-A')).toEqual([
      { id: 'closed', date: '2026-11-27T17:00:00.000Z', cancelled: true, closed: true },
      { id: 'cancelled', date: '2026-11-20T17:00:00.000Z', cancelled: true, closed: false },
      { id: 'open', date: '2026-11-10T17:00:00.000Z', cancelled: false, closed: false },
    ]);
  });
});
