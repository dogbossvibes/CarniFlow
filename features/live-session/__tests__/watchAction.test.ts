type Listener = (raw: unknown) => void;
const mockListeners: Listener[] = [];
const mockRemove = jest.fn();
const mockNative = {
  addListener: jest.fn((_name: string, l: Listener) => { mockListeners.push(l); return { remove: mockRemove }; }),
};
let mockNativeAvailable = true;
jest.mock('@/modules/anyvo-session-activity/src/AnyvoSessionActivityModule', () => ({
  __esModule: true,
  get default() { return mockNativeAvailable ? mockNative : null; },
}));

import { addWatchActionListener, parseWatchActionEvent, sanitize, type SessionActivityContent } from '@/modules/anyvo-session-activity';
import { contentKey, watchRecordingFrom } from '../sessionLive';
import { layLiveContent } from '@/features/tracking/native/faehrteLiveActivity';
import { zughundLiveContent } from '@/features/zughund/liveStatus';
import { trackLiveResources } from '@/features/tracking/live/i18n';

const base: SessionActivityContent = {
  title: 'x', value: '1', unit: 'km', side: '', detail: '', chip: '1 km',
  elapsedS: 1, elapsedText: '00:01', paused: false, pausedLabel: 'Pausiert',
  progress: -1, progressStart: '', progressEnd: '', points: [],
};

beforeEach(() => { jest.clearAllMocks(); mockListeners.length = 0; mockNativeAvailable = true; });

describe('Apple Watch: Uhr-Taste der Live-Aktivität', () => {
  it('nimmt nur feste Befehle an (nie Beenden)', () => {
    expect(parseWatchActionEvent({ action: 'item', sessionKey: 'k' })).toEqual({ action: 'item', sessionKey: 'k' });
    expect(parseWatchActionEvent({ action: 'pause' })).toEqual({ action: 'pause', sessionKey: '' });
    for (const a of ['pauseToggle', 'pee', 'poo']) expect(parseWatchActionEvent({ action: a })?.action).toBe(a);
    for (const bad of [null, 'item', {}, { action: 'finish' }, { action: 'stop' }, { action: 1 }]) {
      expect(parseWatchActionEvent(bad)).toBeNull();
    }
  });

  it('Listener reicht nur gültige Ereignisse weiter und meldet sich ab', () => {
    const got: unknown[] = [];
    const off = addWatchActionListener(e => got.push(e));
    expect(mockNative.addListener).toHaveBeenCalledWith('onWatchAction', expect.any(Function));
    mockListeners[0]({ action: 'resume', sessionKey: '42' });
    mockListeners[0]({ action: 'end', sessionKey: '42' });
    expect(got).toEqual([{ action: 'resume', sessionKey: '42' }]);
    off();
    expect(mockRemove).toHaveBeenCalledTimes(1);
  });

  it('ohne natives Modul (ältere Builds, Android) sicheres No-op', () => {
    mockNativeAvailable = false;
    const off = addWatchActionListener(() => undefined);
    expect(() => off()).not.toThrow();
    expect(mockNative.addListener).not.toHaveBeenCalled();
  });

  it('sanitize: Taste nur mit Befehl UND Beschriftung, Beschriftung gekürzt', () => {
    expect(sanitize({ ...base, watchAction: 'item' }).watchAction).toBeUndefined();
    expect(sanitize({ ...base, watchActionLabel: 'Gegenstand' }).watchActionLabel).toBeUndefined();
    const c = sanitize({ ...base, watchAction: 'item', watchActionLabel: 'x'.repeat(40) });
    expect(c.watchAction).toBe('item');
    expect(c.watchActionLabel).toHaveLength(24);
  });

  it('geänderte Uhr-Taste löst ein Update aus (contentKey)', () => {
    expect(contentKey({ ...base, watchAction: 'pause', watchActionLabel: 'Pause' }))
      .not.toBe(contentKey({ ...base, watchAction: 'resume', watchActionLabel: 'Weiter' }));
  });

  it('Fährte legen: Taste = Gegenstand, in allen Sprachen beschriftet', () => {
    expect(layLiveContent({ elapsedS: 5, distanceM: 10 })).toMatchObject({ watchAction: 'item' });
    for (const lng of ['de', 'gsw', 'en', 'fr', 'it'] as const) expect(trackLiveResources[lng].bigWatchItem.length).toBeGreaterThan(0);
  });

  it('Zughund: Taste wechselt zwischen Pause und Weiter; ohne Beschriftung keine Taste', () => {
    const v = { title: 't', distanceM: 100, elapsedS: 10, comma: false, side: '', pausedLabel: 'P', kmRunningLabel: (n: number) => `km ${n}` };
    const labels = { pause: 'Pause', resume: 'Weiter' };
    expect(zughundLiveContent({ ...v, paused: false, watchLabels: labels })).toMatchObject({ watchAction: 'pause', watchActionLabel: 'Pause' });
    expect(zughundLiveContent({ ...v, paused: true, watchLabels: labels })).toMatchObject({ watchAction: 'resume', watchActionLabel: 'Weiter' });
    expect(zughundLiveContent({ ...v, paused: false }).watchAction).toBeUndefined();
  });
});

describe('ANYVO-Uhr-App: Inhalt der Live-Anzeige → Uhr', () => {
  it('übernimmt Werte und die Uhr-Taste als einzige Taste', () => {
    const r = watchRecordingFrom('legen', { ...base, value: '250', unit: 'm', watchAction: 'item', watchActionLabel: 'Gegenstand' });
    expect(r).toMatchObject({ kind: 'legen', value: '250', unit: 'm', elapsedS: 1, paused: false });
    expect(r.buttons).toEqual([{ action: 'item', label: 'Gegenstand' }]);
    expect(watchRecordingFrom('suche', base).buttons).toEqual([]);
  });
});
