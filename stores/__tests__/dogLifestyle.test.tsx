import AsyncStorage from '@react-native-async-storage/async-storage';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import {
  __resetDogLifestyleForTests, lifestyleKeyForUser, lifestyleNeedsSparten, lifestyleShowsEveryday,
  sanitizeLifestyle, setDogLifestyle, useDogLifestyle,
} from '@/stores/dogLifestyle';

jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock'));

let current: ReturnType<typeof useDogLifestyle>;
function Probe({ uid }: { uid: string | null }) {
  const value = useDogLifestyle(uid);
  current = value; // eslint-disable-line react-hooks/globals
  return null;
}

beforeEach(async () => { __resetDogLifestyleForTests(); await AsyncStorage.clear(); });

describe('Wahl «Wie lebst du mit deinem Hund?»', () => {
  it('unbekannte oder beschädigte Werte gelten als nicht gewählt', () => {
    expect(sanitizeLifestyle('alltag')).toBe('alltag');
    expect(sanitizeLifestyle('Alltag')).toBeNull();
    expect(sanitizeLifestyle(null)).toBeNull();
    expect(sanitizeLifestyle(42)).toBeNull();
  });

  it('nur «Alltag» überspringt die Sparten, Alltag und Beides zeigen Alltags-Inhalte', () => {
    expect(lifestyleNeedsSparten('alltag')).toBe(false);
    for (const v of ['sport', 'beides', 'trainer', null] as const) expect(lifestyleNeedsSparten(v)).toBe(true);
    expect(lifestyleShowsEveryday('alltag')).toBe(true);
    expect(lifestyleShowsEveryday('beides')).toBe(true);
    expect(lifestyleShowsEveryday('sport')).toBe(false);
    expect(lifestyleShowsEveryday(null)).toBe(false);
  });

  it('speichert pro Konto und zeigt einem anderen Konto nie dessen Wahl', async () => {
    await act(async () => { TestRenderer.create(<Probe uid="a" />); });
    expect(current).toEqual({ lifestyle: null, hydrated: true });
    act(() => { setDogLifestyle('a', 'alltag'); });
    expect(current.lifestyle).toBe('alltag');
    expect(await AsyncStorage.getItem(lifestyleKeyForUser('a'))).toBe('alltag');

    let node!: ReactTestRenderer;
    await act(async () => { node = TestRenderer.create(<Probe uid="b" />); });
    expect(current.lifestyle).toBeNull();
    // Speichern für ein nicht geladenes Konto verändert die Anzeige nicht.
    act(() => { setDogLifestyle('a', 'sport'); });
    expect(current.lifestyle).toBeNull();
    expect(await AsyncStorage.getItem(lifestyleKeyForUser('a'))).toBe('sport');
    node.unmount();
  });
});
