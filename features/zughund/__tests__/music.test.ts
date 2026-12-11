const mockActive = jest.fn(async (_on: boolean) => undefined);
const mockMode = jest.fn(async (_m: unknown) => undefined);
jest.mock('expo-audio', () => ({ setIsAudioActiveAsync: (on: boolean) => mockActive(on) }));
jest.mock('@/lib/greetingAudioSafety', () => ({ setAppAudioModeAsync: (m: unknown) => mockMode(m) }));

import AsyncStorage from '@react-native-async-storage/async-storage';
import { Linking, Platform } from 'react-native';
import { __musicTest, getDuckMusic, getMusicApp, openMusicApp, setDuckMusic, setMusicApp, speakAnnouncement } from '../music';

const modes = () => mockMode.mock.calls.map(c => (c[0] as { interruptionMode: string }).interruptionMode);

beforeEach(async () => {
  jest.clearAllMocks();
  __musicTest.reset();
  await AsyncStorage.clear();
  Object.defineProperty(Platform, 'OS', { configurable: true, get: () => 'ios' });
});

describe('Einstellungen', () => {
  it('merkt sich die Musik-App, ignoriert Unbekanntes; leiser ist standardmässig an', async () => {
    expect(await getMusicApp()).toBeNull();
    await setMusicApp('spotify');
    expect(await getMusicApp()).toBe('spotify');
    await AsyncStorage.setItem('anyvo.zughund.musicApp.v1', 'winamp');
    expect(await getMusicApp()).toBeNull();
    expect(await getDuckMusic()).toBe(true);
    await setDuckMusic(false);
    expect(await getDuckMusic()).toBe(false);
  });
});

describe('Musik-App öffnen', () => {
  it('öffnet zuerst die App, sonst die Web-Seite', async () => {
    const spy = jest.spyOn(Linking, 'openURL').mockRejectedValueOnce(new Error('no app')).mockResolvedValueOnce(undefined);
    expect(await openMusicApp('spotify')).toBe(true);
    expect(spy.mock.calls.map(c => c[0])).toEqual(['spotify:', 'https://open.spotify.com']);
  });
  it('meldet false, wenn beides scheitert', async () => {
    jest.spyOn(Linking, 'openURL').mockRejectedValue(new Error('nope'));
    expect(await openMusicApp('youtubeMusic')).toBe(false);
  });
});

describe('Musik bei Ansagen leiser', () => {
  it('iOS: leiser während der Ansage, danach freigeben und zurück auf Mischen', async () => {
    let done: (() => void) | undefined;
    const speak = jest.fn((_t: string, o: { onDone?: () => void }) => { done = o.onDone; });
    await speakAnnouncement(speak, 'Ein Kilometer', 'de-CH', true);
    await __musicTest.settled();
    expect(modes()).toEqual(['duckOthers']);
    expect(mockActive.mock.calls.map(c => c[0])).toEqual([true]);
    done!();
    done!(); // doppelt gemeldetes Ende zählt nur einmal
    await __musicTest.settled();
    expect(modes()).toEqual(['duckOthers', 'mixWithOthers']);
    // false gibt die Musik frei, true lässt Sprachnotizen in ANYVO wieder spielen.
    expect(mockActive.mock.calls.map(c => c[0])).toEqual([true, false, true]);
    expect(__musicTest.ducking()).toBe(0);
  });

  it('zwei Ansagen nacheinander: erst nach der letzten wieder laut', async () => {
    const ends: (() => void)[] = [];
    const speak = (_t: string, o: { onDone?: () => void }) => { ends.push(o.onDone!); };
    await speakAnnouncement(speak, 'a', 'de', true);
    await speakAnnouncement(speak, 'b', 'de', true);
    ends[0]();
    await __musicTest.settled();
    expect(modes()).toEqual(['duckOthers']);
    ends[1]();
    await __musicTest.settled();
    expect(modes()).toEqual(['duckOthers', 'mixWithOthers']);
  });

  it('ohne Schalter oder auf Android: keine Audio-Sitzung anfassen', async () => {
    const speak = jest.fn();
    await speakAnnouncement(speak, 'a', 'de', false);
    Object.defineProperty(Platform, 'OS', { configurable: true, get: () => 'android' });
    await speakAnnouncement(speak, 'b', 'de', true);
    await __musicTest.settled();
    expect(speak).toHaveBeenCalledTimes(2);
    expect(mockMode).not.toHaveBeenCalled();
    expect(mockActive).not.toHaveBeenCalled();
  });

  it('Ansage schlägt fehl: Musik sofort wieder laut, kein Fehler nach aussen', async () => {
    const speak = () => { throw new Error('tts'); };
    await expect(speakAnnouncement(speak, 'a', 'de', true)).resolves.toBeUndefined();
    await __musicTest.settled();
    expect(modes()).toEqual(['duckOthers', 'mixWithOthers']);
  });

  it('Sicherheitsnetz: ohne gemeldetes Ende nach 20 s wieder laut', async () => {
    jest.useFakeTimers();
    try {
      await speakAnnouncement(() => {}, 'a', 'de', true);
      await __musicTest.settled();
      jest.advanceTimersByTime(20_000);
      await __musicTest.settled();
      expect(modes()).toEqual(['duckOthers', 'mixWithOthers']);
    } finally { jest.useRealTimers(); }
  });
});
