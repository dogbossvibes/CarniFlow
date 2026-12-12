import { __resetRingStore, beginRing, clearActiveRing, clearResult, loadActiveRing, parseActive, saveResult } from '../activeSession';
import { classById } from '../catalog';
import { obedienceResult } from '../model';

const mockStore = new Map<string, string>();
jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async (k: string) => mockStore.get(k) ?? null),
  setItem: jest.fn(async (k: string, v: string) => { mockStore.set(k, v); }),
  removeItem: jest.fn(async (k: string) => { mockStore.delete(k); }),
}));


const ob1 = classById('ob-1')!;
beforeEach(() => { mockStore.clear(); __resetRingStore(); });

it('Bewertung wird sofort gespeichert und übersteht einen Neustart', async () => {
  await loadActiveRing('u1', 'obedience');
  const a = await beginRing('u1', { sport: 'obedience', rulebook: 'ch', classId: 'ob-1', mode: 'mock', dogId: 'd1', sessionId: 's1', groups: [] });
  expect(a?.sessionId).toBe('s1');
  expect(await saveResult('u1', 'obedience', obedienceResult(ob1.exercises[1], 8.5))).toBe(true);
  __resetRingStore();
  await loadActiveRing('u1', 'obedience');
  const raw = JSON.parse(mockStore.get('ring_active_v1:obedience:u1')!).value;
  expect(parseActive(raw, 'obedience')?.results).toEqual([{ exerciseId: 'ob-1-2', grade: 8.5, points: 34, tags: [], note: null }]);
  expect(await clearResult('u1', 'obedience', 'ob-1-2')).toBe(true);
  await clearActiveRing('u1', 'obedience');
  expect(mockStore.has('ring_active_v1:obedience:u1')).toBe(false);
});

it('Obedience und Mondioring laufen getrennt, ein laufendes Training wird nicht ersetzt', async () => {
  await loadActiveRing('u1', 'obedience');
  await loadActiveRing('u1', 'mondioring');
  await beginRing('u1', { sport: 'obedience', rulebook: 'ch', classId: 'ob-1', mode: 'mock', dogId: 'd1', sessionId: 's1', groups: [] });
  await beginRing('u1', { sport: 'mondioring', rulebook: 'fci', classId: 'mr-1', mode: 'exercises', dogId: 'd1', sessionId: 's2', groups: ['jumps'] });
  const again = await beginRing('u1', { sport: 'obedience', rulebook: 'ch', classId: 'ob-2', mode: 'exercises', dogId: 'd2', sessionId: 's3', groups: [] });
  expect(again?.sessionId).toBe('s1');
  expect(mockStore.size).toBe(2);
});

it('unlesbarer Speicher: nichts wird überschrieben', async () => {
  mockStore.set('ring_active_v1:obedience:u1', '{kaputt');
  await loadActiveRing('u1', 'obedience');
  const started = await beginRing('u1', { sport: 'obedience', rulebook: 'ch', classId: 'ob-1', mode: 'mock', dogId: 'd1', sessionId: 's1', groups: [] });
  expect(started).toBeNull();
  expect(mockStore.get('ring_active_v1:obedience:u1')).toBe('{kaputt');
});
