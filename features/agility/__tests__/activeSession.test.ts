const mockStore = new Map<string, string>();
jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: async (k: string) => mockStore.get(k) ?? null,
    setItem: async (k: string, v: string) => { mockStore.set(k, v); },
    removeItem: async (k: string) => { mockStore.delete(k); },
  },
}));

import {
  __resetAgilityStore, beginAgility, clearActiveAgility, loadActiveAgility, parseActive, putRun, removeRun,
} from '../activeSession';
import { newRun } from '../model';

const key = 'agility_active_v1:owner';
beforeEach(() => { mockStore.clear(); __resetAgilityStore(); });

describe('laufendes Agility-Training', () => {
  it('speichert jeden Lauf sofort und übersteht einen Neustart', async () => {
    await loadActiveAgility('owner');
    await beginAgility('owner', { dogId: 'dog-1', mode: 'sequence', sessionId: 's-1', now: '2026-12-12T10:00:00.000Z' });
    await putRun('owner', { ...newRun('r1', 'course', '2026-12-12T10:01:00.000Z'), timeMs: 32480, faults: 1 });
    await putRun('owner', { ...newRun('r1', 'course', '2026-12-12T10:01:00.000Z'), timeMs: 32480, faults: 0 });
    await putRun('owner', { ...newRun('r2', 'obstacle', '2026-12-12T10:04:00.000Z'), timeMs: 8000 });
    __resetAgilityStore();   // App neu gestartet
    await loadActiveAgility('owner');
    const saved = parseActive(JSON.parse(mockStore.get(key)!).value);
    expect(saved).toMatchObject({ sessionId: 's-1', dogId: 'dog-1', mode: 'obstacle' });
    expect(saved?.runs.map(r => [r.id, r.faults])).toEqual([['r1', 0], ['r2', 0]]);
    await removeRun('owner', 'r1');
    expect(parseActive(JSON.parse(mockStore.get(key)!).value)?.runs.map(r => r.id)).toEqual(['r2']);
    await clearActiveAgility('owner');
    expect(mockStore.has(key)).toBe(false);
  });

  it('beginnt kein zweites Training, solange eines läuft', async () => {
    await loadActiveAgility('owner');
    const a = await beginAgility('owner', { dogId: 'dog-1', mode: 'course', sessionId: 's-1' });
    const b = await beginAgility('owner', { dogId: 'dog-2', mode: 'course', sessionId: 's-2' });
    expect(b?.sessionId).toBe(a?.sessionId);
  });

  it('überschreibt ein unlesbares gespeichertes Training nicht', async () => {
    mockStore.set(key, '{"version":99,"value":{}}');
    await loadActiveAgility('owner');
    expect(await beginAgility('owner', { dogId: 'dog-1', mode: 'course', sessionId: 's-1' })).toBeNull();
    expect(mockStore.get(key)).toBe('{"version":99,"value":{}}');
  });

  it('schreibt nichts für ein anderes Konto', async () => {
    await loadActiveAgility('owner');
    expect(await beginAgility('other', { dogId: 'd', mode: 'course', sessionId: 's' })).toBeNull();
  });
});
