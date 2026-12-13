import AsyncStorage from '@react-native-async-storage/async-storage';
import { goalRow, loadGoalsResult, parseGoalCache, saveGoal, untouchedExtras } from '../settings';

// Zusatzziele (Bewegungstyp, Training, Zughund) dürfen im Konto nicht mit «automatisch»
// überschrieben werden, wenn ein Gerät den Stand im Konto gar nicht gelesen hat.

const mockUpsert = jest.fn();
const mockSelectEq = jest.fn();
jest.mock('@/lib/supabase', () => ({
  supabase: { from: () => ({ upsert: (...a: unknown[]) => mockUpsert(...a), select: () => ({ eq: (...a: unknown[]) => mockSelectEq(...a) }) }) },
}));
jest.mock('@react-native-async-storage/async-storage', () => {
  const store = new Map<string, string>();
  return {
    __esModule: true,
    default: {
      getItem: jest.fn(async (k: string) => store.get(k) ?? null),
      setItem: jest.fn(async (k: string, v: string) => { store.set(k, v); }),
      removeItem: jest.fn(async (k: string) => { store.delete(k); }),
      clear: jest.fn(async () => { store.clear(); }),
    },
  };
});

const KEY = 'anyvo.gassi.goals.v1.u1';
const cache = async () => JSON.parse((await AsyncStorage.getItem(KEY)) ?? 'null');

beforeEach(async () => {
  await AsyncStorage.clear();
  mockUpsert.mockReset();
  mockSelectEq.mockReset();
});

describe('goalRow', () => {
  const goal = { unit: 'min' as const, target: 300, energy: 'active' as const, training: 3, pullKm: null };
  it('schreibt alle Zusatzspalten, wenn nichts ausgenommen ist', () => {
    const row = goalRow('u1', 'd1', goal, true);
    expect(row).toMatchObject({ dog_id: 'd1', owner_id: 'u1', unit: 'min', target: 300, energy: 'active', training_target: 3, pull_km_target: null });
  });
  it('lässt ausgenommene Zusatzspalten ganz weg (Server behält seinen Wert)', () => {
    const row = goalRow('u1', 'd1', goal, true, ['training', 'pullKm']);
    expect(row.energy).toBe('active');
    expect('training_target' in row).toBe(false);
    expect('pull_km_target' in row).toBe(false);
  });
  it('ohne Zusatzspalten für ältere Datenbanken', () => {
    const row = goalRow('u1', 'd1', goal, false);
    expect('energy' in row || 'training_target' in row || 'pull_km_target' in row).toBe(false);
  });
});

describe('untouchedExtras', () => {
  it('nennt die Zusatzangaben, die gleich sind wie im bekannten Stand', () => {
    expect(untouchedExtras({ unit: 'min', target: 210 }, undefined)).toEqual(['energy', 'training', 'pullKm']);
    expect(untouchedExtras({ unit: 'min', target: 210, training: 0 }, { unit: 'min', target: 300 })).toEqual(['energy', 'pullKm']);
    expect(untouchedExtras({ unit: 'min', target: 210, energy: 'calm', training: 2, pullKm: 5 }, { unit: 'min', target: 300, energy: 'calm', training: 2, pullKm: 5 }))
      .toEqual(['energy', 'training', 'pullKm']);
  });
});

describe('parseGoalCache', () => {
  it('liest das alte Format ohne keep unverändert', () => {
    expect(parseGoalCache({ goals: { d1: { unit: 'km', target: 10 } }, pending: ['d1'] })).toEqual({ goals: { d1: { unit: 'km', target: 10 } }, pending: ['d1'] });
  });
  it('behält keep nur für wartende Hunde und nur bekannte Felder', () => {
    const c = parseGoalCache({ goals: { d1: { unit: 'km', target: 10 }, d2: { unit: 'km', target: 10 } }, pending: ['d1'], keep: { d1: ['training', 'quatsch'], d2: ['energy'] } });
    expect(c.keep).toEqual({ d1: ['training'] });
  });
});

describe('saveGoal und Nachreichen', () => {
  it('ohne Netz: merkt sich, welche Zusatzangaben im Konto bleiben sollen, und reicht sie später ohne diese Spalten nach', async () => {
    mockUpsert.mockResolvedValueOnce({ error: { code: 'XX', message: 'network' } });
    const ok = await saveGoal('u1', 'd1', { unit: 'min', target: 210 }, ['energy', 'training', 'pullKm']);
    expect(ok).toBe(false);
    expect(await cache()).toMatchObject({ pending: ['d1'], keep: { d1: ['energy', 'training', 'pullKm'] } });

    // Netz ist wieder da: Nachreichen ohne die Zusatzspalten, danach Stand aus dem Konto.
    mockUpsert.mockResolvedValueOnce({ error: null });
    mockSelectEq.mockResolvedValueOnce({ data: [{ dog_id: 'd1', unit: 'min', target: 210, energy: 'active', training_target: 3, pull_km_target: 12 }], error: null });
    const res = await loadGoalsResult('u1');
    const sent = mockUpsert.mock.calls[1][0] as Record<string, unknown>;
    expect(sent).toMatchObject({ dog_id: 'd1', unit: 'min', target: 210 });
    expect('energy' in sent || 'training_target' in sent || 'pull_km_target' in sent).toBe(false);
    expect(res.fromServer).toBe(true);
    expect(res.goals.d1).toMatchObject({ unit: 'min', target: 210, energy: 'active', training: 3, pullKm: 12 });
    const after = await cache();
    expect(after.pending).toEqual([]);
    expect(after.keep).toBeUndefined();
  });

  it('zweimal ohne Netz gespeichert: eine Änderung aus dem ersten Mal wird trotzdem nachgereicht', async () => {
    // 1. Speichern: Training auf 3 gestellt (angefasst), Rest nicht.
    mockUpsert.mockResolvedValueOnce({ error: { code: 'XX', message: 'network' } });
    await saveGoal('u1', 'd1', { unit: 'min', target: 210, training: 3 }, ['energy', 'pullKm']);
    // 2. Speichern: nur die Minuten geändert. Gegen den Stand auf dem Gerät sieht Training «nicht angefasst» aus.
    mockUpsert.mockResolvedValueOnce({ error: { code: 'XX', message: 'network' } });
    await saveGoal('u1', 'd1', { unit: 'min', target: 240, training: 3 }, ['energy', 'training', 'pullKm']);
    expect((await cache()).keep).toEqual({ d1: ['energy', 'pullKm'] });

    mockUpsert.mockResolvedValueOnce({ error: null });
    mockSelectEq.mockResolvedValueOnce({ data: [{ dog_id: 'd1', unit: 'min', target: 240, energy: 'active', training_target: 3, pull_km_target: 12 }], error: null });
    await loadGoalsResult('u1');
    const sent = mockUpsert.mock.calls[2][0] as Record<string, unknown>;
    expect(sent).toMatchObject({ target: 240, training_target: 3 });
    expect('energy' in sent || 'pull_km_target' in sent).toBe(false);
  });

  it('ein früheres Speichern mit allen Angaben wird durch ein späteres ohne Netz nicht eingeschränkt', async () => {
    mockUpsert.mockResolvedValueOnce({ error: { code: 'XX', message: 'network' } });
    await saveGoal('u1', 'd1', { unit: 'min', target: 210, energy: 'calm', training: 2, pullKm: 5 });
    mockUpsert.mockResolvedValueOnce({ error: { code: 'XX', message: 'network' } });
    await saveGoal('u1', 'd1', { unit: 'min', target: 240, energy: 'calm', training: 2, pullKm: 5 }, ['energy', 'training', 'pullKm']);
    expect((await cache()).keep).toBeUndefined();
  });

  it('mit gelesenem Kontostand: schickt alle Zusatzangaben mit (auch «automatisch»)', async () => {
    mockUpsert.mockResolvedValueOnce({ error: null });
    expect(await saveGoal('u1', 'd1', { unit: 'min', target: 210, training: null })).toBe(true);
    expect(mockUpsert.mock.calls[0][0]).toMatchObject({ energy: null, training_target: null, pull_km_target: null });
    expect((await cache()).pending).toEqual([]);
  });

  it('meldet, wenn nur die Kopie auf dem Gerät gelesen werden konnte', async () => {
    mockUpsert.mockResolvedValueOnce({ error: null });
    await saveGoal('u1', 'd1', { unit: 'km', target: 10 });
    mockSelectEq.mockResolvedValueOnce({ data: null, error: { message: 'offline' } });
    const res = await loadGoalsResult('u1');
    expect(res.fromServer).toBe(false);
    expect(res.goals.d1).toMatchObject({ unit: 'km', target: 10 });
  });
});
