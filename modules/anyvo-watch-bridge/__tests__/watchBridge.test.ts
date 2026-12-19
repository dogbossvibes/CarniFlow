const mockSetState = jest.fn();
let mockNativeAvailable = true;
jest.mock('@/modules/anyvo-watch-bridge/src/AnyvoWatchBridgeModule', () => ({
  __esModule: true,
  get default() {
    return mockNativeAvailable ? { setState: mockSetState, isWatchAppInstalled: () => true } : null;
  },
}));

import {
  _resetWatchBridge, clearWatchRecording, isWatchAppInstalled, sanitizeWatchState, setWatchRecording,
  setWatchResting, WATCH_MIN_INTERVAL_MS, watchStateKey, type WatchRecording, type WatchState,
} from '@/modules/anyvo-watch-bridge';

const rec = (over: Partial<WatchRecording> = {}): WatchRecording => ({
  kind: 'legen', title: 'Fährte legen', value: '120', unit: 'm', side: '', elapsedS: 10,
  paused: false, pausedLabel: 'Pausiert', buttons: [{ action: 'item', label: 'Gegenstand' }], ...over,
});
const sent = (i = -1): WatchState => JSON.parse(mockSetState.mock.calls.at(i)![0]);

beforeEach(() => {
  jest.useFakeTimers();
  mockSetState.mockClear();
  mockNativeAvailable = true;
  _resetWatchBridge();
});
afterEach(() => jest.useRealTimers());

describe('ANYVO-Uhr-App: Brücke iPhone → Uhr', () => {
  it('begrenzt Texte, Tasten und Befehle (nie Beenden)', () => {
    const s = sanitizeWatchState({
      v: 1, sentAtMs: 1.4, resting: [],
      recording: rec({
        title: 'x'.repeat(100), elapsedS: -5,
        buttons: [
          { action: 'item', label: 'A'.repeat(50) }, { action: 'stop' as never, label: 'Beenden' },
          { action: 'pee', label: 'Pipi' }, { action: 'poo', label: 'Kot' }, { action: 'pauseToggle', label: 'Pause' },
        ],
      }),
    });
    expect(s.recording!.title).toHaveLength(40);
    expect(s.recording!.elapsedS).toBe(0);
    expect(s.recording!.buttons.map(b => b.action)).toEqual(['item', 'pee', 'poo']);
    expect(s.recording!.buttons[0].label).toHaveLength(24);
    expect(s.sentAtMs).toBe(1);
  });

  it('Schlüssel ignoriert laufende Sekunden, aber nicht in der Pause', () => {
    const a = sanitizeWatchState({ v: 1, sentAtMs: 1, recording: rec({ elapsedS: 10 }), resting: [] });
    const b = sanitizeWatchState({ v: 1, sentAtMs: 2, recording: rec({ elapsedS: 20 }), resting: [] });
    expect(watchStateKey(a)).toBe(watchStateKey(b));
    const pa = sanitizeWatchState({ v: 1, sentAtMs: 1, recording: rec({ elapsedS: 10, paused: true }), resting: [] });
    const pb = sanitizeWatchState({ v: 1, sentAtMs: 2, recording: rec({ elapsedS: 20, paused: true }), resting: [] });
    expect(watchStateKey(pa)).not.toBe(watchStateKey(pb));
  });

  it('sendet nur bei Änderung, höchstens alle 5 s, und verliert die letzte Änderung nicht', () => {
    setWatchRecording(rec({ value: '1' }), 1_000);
    expect(mockSetState).toHaveBeenCalledTimes(1);
    setWatchRecording(rec({ value: '1', elapsedS: 11 }), 1_500);   // nur Sekunden → nichts
    expect(mockSetState).toHaveBeenCalledTimes(1);
    setWatchRecording(rec({ value: '2' }), 2_000);                 // zu früh → später
    expect(mockSetState).toHaveBeenCalledTimes(1);
    jest.advanceTimersByTime(WATCH_MIN_INTERVAL_MS);
    expect(mockSetState).toHaveBeenCalledTimes(2);
    expect(sent().recording!.value).toBe('2');
  });

  it('Pause und Ende gehen sofort', () => {
    setWatchRecording(rec(), 1_000);
    setWatchRecording(rec({ paused: true }), 1_100);
    expect(mockSetState).toHaveBeenCalledTimes(2);
    setWatchRecording(null, 1_200);
    expect(mockSetState).toHaveBeenCalledTimes(3);
    expect(sent().recording).toBeNull();
  });

  it('clearWatchRecording löscht nur die eigene Art', () => {
    setWatchRecording(rec({ kind: 'lauf' }), 1_000);
    clearWatchRecording('gassi', 1_100);
    expect(mockSetState).toHaveBeenCalledTimes(1);
    clearWatchRecording('lauf', 1_200);
    expect(sent().recording).toBeNull();
  });

  it('Liegezeiten ohne Hunde-ID, mehrere gleichzeitig', () => {
    setWatchResting('dog1:s1', { dogName: 'Kira', label: 'Liegezeit', sinceLabel: 'seit', startedAtMs: 5_000 }, 1_000);
    setWatchResting('dog2:s2', { dogName: 'Bo', label: 'Liegezeit', sinceLabel: 'seit', startedAtMs: 6_000 }, 1_100);
    expect(sent().resting.map(r => r.dogName)).toEqual(['Kira', 'Bo']);
    expect(JSON.stringify(sent())).not.toContain('dog1');
    setWatchResting('dog1:s1', null, 1_200);
    expect(sent().resting.map(r => r.dogName)).toEqual(['Bo']);
  });

  it('ohne natives Modul (ältere Builds, Android) passiert nichts', () => {
    mockNativeAvailable = false;
    setWatchRecording(rec(), 1_000);
    setWatchResting('a', { dogName: 'Kira', label: 'L', sinceLabel: 's', startedAtMs: 1 }, 1_000);
    expect(mockSetState).not.toHaveBeenCalled();
    expect(isWatchAppInstalled()).toBe(false);
  });
});
