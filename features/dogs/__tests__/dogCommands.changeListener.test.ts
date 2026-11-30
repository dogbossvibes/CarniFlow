/* eslint-disable import/first */
const mockStore = new Map<string, string>();
jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: async (k: string) => mockStore.get(k) ?? null,
    setItem: async (k: string, v: string) => { mockStore.set(k, v); },
  },
}));

import { addCommand, deleteCommand, getCommands, onCommandsChanged } from '@/features/dogs/dogCommands';

const input = { name: 'Platz', category: 'sport' as const, area: null, verbalCue: 'Platz', handSignal: null, goal: null, description: null, steps: [], tips: [], commonMistakes: [], difficulty: 'easy' as const, isFavorite: false };

describe('dogCommands change listener', () => {
  beforeEach(() => mockStore.clear());

  it('notifies after each local save and keeps saving when a listener throws', async () => {
    const seen: number[] = [];
    const off1 = onCommandsChanged(() => { throw new Error('boom'); });
    const off2 = onCommandsChanged((_dogId, list) => { seen.push(list.length); });
    const added = await addCommand('d1', input);
    expect((await getCommands('d1')).map(c => c.name)).toEqual(['Platz']);
    await deleteCommand('d1', added.data!.id);
    expect(seen).toEqual([1, 0]);
    off1(); off2();
    await addCommand('d1', input);
    expect(seen).toEqual([1, 0]);
  });
});
