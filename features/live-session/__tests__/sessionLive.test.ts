const mockNative = {
  isSupported: jest.fn(() => true),
  hasCameraUsage: jest.fn(() => true),
  start: jest.fn((..._args: unknown[]) => 'act-1'),
  update: jest.fn(async () => true),
  end: jest.fn(async () => true),
};
let mockNativeAvailable = true;
jest.mock('@/modules/anyvo-session-activity/src/AnyvoSessionActivityModule', () => ({
  __esModule: true,
  get default() { return mockNativeAvailable ? mockNative : null; },
}));

import { contentKey, createSessionLive, formatElapsed, type SessionActivityContent } from '../sessionLive';
import { hasCameraUsage, sanitize } from '@/modules/anyvo-session-activity';

const base: SessionActivityContent = {
  title: 'Canicross · Yam', value: '2,37', unit: 'km', side: '5:12 /km', detail: 'km 3 läuft', chip: '2,37 km',
  elapsedS: 739, elapsedText: '12:19', paused: false, pausedLabel: 'Pausiert',
  progress: 0.37, progressStart: 'km 3 läuft', progressEnd: '3 km', points: [],
};

beforeEach(() => { jest.clearAllMocks(); mockNativeAvailable = true; mockNative.isSupported.mockReturnValue(true); });

describe('createSessionLive', () => {
  it('startet einmal, drosselt Updates und beendet', () => {
    const live = createSessionLive('lauf', '', () => 'Kanal');
    expect(live.start('k1', base)).toBe(true);
    expect(live.start('k1', base)).toBe(true);
    expect(mockNative.start).toHaveBeenCalledTimes(1);
    expect(mockNative.start.mock.calls[0][0]).toEqual({ kind: 'lauf', sessionKey: 'k1', deepLinkUrl: '', channelName: 'Kanal' });

    const t0 = Date.now();
    live.update({ ...base, value: '2,40' }, false, t0 + 1000);   // zu früh
    expect(mockNative.update).not.toHaveBeenCalled();
    live.update({ ...base, value: '2,40' }, false, t0 + 20_000);
    expect(mockNative.update).toHaveBeenCalledTimes(1);
    live.update({ ...base, value: '2,40', elapsedS: 800 }, false, t0 + 40_000); // nur Sekunden: kein Update
    expect(mockNative.update).toHaveBeenCalledTimes(1);
    live.update({ ...base, value: '2,40', paused: true }, false, t0 + 40_500); // Pause sofort
    expect(mockNative.update).toHaveBeenCalledTimes(2);

    live.stop();
    expect(mockNative.end).toHaveBeenCalledWith('act-1');
    expect(live.isActive()).toBe(false);
  });

  it('fällt zurück, wenn das Gerät es nicht kann oder das Modul fehlt', () => {
    mockNative.isSupported.mockReturnValue(false);
    expect(createSessionLive('legen', '', () => '').start('k', base)).toBe(false);
    mockNativeAvailable = false;
    expect(createSessionLive('suche', '', () => '').start('k', base)).toBe(false);
    expect(mockNative.start).not.toHaveBeenCalled();
  });
});

describe('Hilfen', () => {
  it('contentKey ignoriert laufende Sekunden', () => {
    expect(contentKey({ ...base, elapsedS: 1 })).toBe(contentKey({ ...base, elapsedS: 999 }));
  });
  it('formatElapsed', () => {
    expect(formatElapsed(0)).toBe('00:00');
    expect(formatElapsed(739)).toBe('12:19');
    expect(formatElapsed(3725)).toBe('1:02:05');
    expect(formatElapsed(NaN)).toBe('00:00');
  });
  it('sanitize begrenzt Werte', () => {
    const s = sanitize({ ...base, progress: 1.7, points: [0.5, -1, NaN, 2], elapsedS: -5 });
    expect(s.progress).toBe(1);
    expect(s.points).toEqual([0.5, 0, 1]);
    expect(s.elapsedS).toBe(0);
    expect(sanitize({ ...base, progress: NaN, points: [0.2] })).toMatchObject({ progress: -1, points: [] });
  });
  it('Kamera nur mit Eintrag im Build', () => {
    expect(hasCameraUsage()).toBe(true);
    mockNativeAvailable = false;
    expect(hasCameraUsage()).toBe(false);
  });
});
