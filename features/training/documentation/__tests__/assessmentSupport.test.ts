const mockStore = new Map<string, string>();
const mockAnswer: { error: unknown; calls: number; throws: boolean } = { error: null, calls: 0, throws: false };
jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: async (k: string) => mockStore.get(k) ?? null,
    setItem: async (k: string, v: string) => { mockStore.set(k, v); },
  },
}));
jest.mock('@/lib/supabase', () => ({ supabase: { from: () => ({ select: () => ({ limit: async () => {
  mockAnswer.calls += 1;
  if (mockAnswer.throws) throw new Error('network');
  return { data: [], error: mockAnswer.error };
} }) }) } }));

import { assessmentSupported, resetAssessmentSupportForTests } from '../assessmentSupport';

beforeEach(() => { mockStore.clear(); mockAnswer.error = null; mockAnswer.calls = 0; mockAnswer.throws = false; resetAssessmentSupportForTests(); });

describe('Kennt der Server die Einschätzung?', () => {
  it('Spalte fehlt (vor der Migration): nein, und später wird neu geprüft', async () => {
    mockAnswer.error = { code: '42703', message: 'column training_exercises.assessment does not exist' };
    expect(await assessmentSupported()).toBe(false);
    expect(mockStore.size).toBe(0);
    mockAnswer.error = null;   // Migration ist inzwischen gelaufen
    expect(await assessmentSupported()).toBe(true);
    expect(mockAnswer.calls).toBe(2);
  });

  it('Spalte da: ja, gemerkt, danach keine Abfrage mehr (auch nach Neustart ohne Netz)', async () => {
    expect(await assessmentSupported()).toBe(true);
    expect(await assessmentSupported()).toBe(true);
    expect(mockAnswer.calls).toBe(1);
    resetAssessmentSupportForTests();   // App-Neustart
    mockAnswer.throws = true;           // ohne Netz
    expect(await assessmentSupported()).toBe(true);
    expect(mockAnswer.calls).toBe(1);
  });

  it('ohne Netz und nie gesehen: nein (Auswahl bleibt verborgen, Speichern geht normal)', async () => {
    mockAnswer.throws = true;
    expect(await assessmentSupported()).toBe(false);
    expect(mockStore.size).toBe(0);
  });
});
