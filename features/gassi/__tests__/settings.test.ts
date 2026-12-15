import AsyncStorage from '@react-native-async-storage/async-storage';
import { goalRow, keepUntouched, loadGoalsResult, parseGoalCache, mergePending, saveGoal, untouchedExtras } from '../settings';

// Zusatzziele (Bewegungstyp, Training, Zughund) dürfen im Konto nicht mit «automatisch»
// überschrieben werden, wenn ein Gerät den Stand im Konto gar nicht gelesen hat.

const mockUpsert = jest.fn();
const mockSelectEq = jest.fn();
const mockUpdate = jest.fn();
jest.mock('@/lib/supabase', () => ({
  supabase: { from: () => ({
    upsert: (...a: unknown[]) => mockUpsert(...a),
    select: () => ({ eq: (...a: unknown[]) => mockSelectEq(...a) }),
    update: (patch: unknown) => ({ eq: () => ({ eq: () => ({ select: () => mockUpdate(patch) }) }) }),
  }) },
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
  mockUpdate.mockReset();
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

// Auch das Spazier-Ziel selbst (Einheit + Wert) darf im Konto nicht mit dem blossen
// Vorschlag überschrieben werden, wenn das Gerät den Kontostand nicht kennt.
describe('Spazier-Ziel ohne gelesenen Kontostand', () => {
  it('keepUntouched: alles ausser dem bewusst Gesetzten bleibt im Konto', () => {
    expect(keepUntouched([])).toEqual(['energy', 'training', 'pullKm', 'goal']);
    expect(keepUntouched(['training'])).toEqual(['energy', 'pullKm', 'goal']);
    // Bewegungstyp gewählt: setzt auch das Ziel auf den Richtwert.
    expect(keepUntouched(['goal', 'energy'])).toEqual(['training', 'pullKm']);
    expect(keepUntouched(['goal', 'energy', 'training', 'pullKm'])).toEqual([]);
  });

  it('mergePending: nicht angefasste Angaben kommen aus dem Konto, angefasste vom Gerät', () => {
    const local = { unit: 'min' as const, target: 300, training: 3 };
    const server = { unit: 'km' as const, target: 25, energy: 'calm' as const, training: 1 };
    expect(mergePending(local, server, ['energy', 'pullKm', 'goal'])).toEqual({ unit: 'km', target: 25, energy: 'calm', training: 3 });
    expect(mergePending(local, server, [])).toEqual(local);
    expect(mergePending(local, undefined, ['goal'])).toEqual(local);
  });

  it('Nachreichen scheitert, Lesen gelingt: der Vorschlag gilt nicht als Kontostand', async () => {
    mockUpdate.mockResolvedValueOnce({ data: null, error: { message: 'network' } });
    await saveGoal('u1', 'd1', { unit: 'min', target: 300, training: 3 }, ['energy', 'pullKm', 'goal']);
    mockUpdate.mockResolvedValueOnce({ data: null, error: { message: 'network' } });
    mockSelectEq.mockResolvedValueOnce({ data: [{ dog_id: 'd1', unit: 'km', target: 25, energy: 'calm', training_target: 1, pull_km_target: null }], error: null });
    const res = await loadGoalsResult('u1');
    expect(res.fromServer).toBe(true);
    expect(res.goals.d1).toMatchObject({ unit: 'km', target: 25, energy: 'calm', training: 3 });
    expect(await cache()).toMatchObject({ pending: ['d1'], keep: { d1: ['energy', 'pullKm', 'goal'] } });
  });

  it('goalRow lässt Einheit und Wert weg, wenn `goal` ausgenommen ist', () => {
    const row = goalRow('u1', 'd1', { unit: 'min', target: 300, training: 3 }, true, ['goal', 'energy', 'pullKm']);
    expect('unit' in row || 'target' in row).toBe(false);
    expect(row.training_target).toBe(3);
  });

  it('bestehende Zeile im Konto: nur die angefasste Angabe wird geändert, das Ziel bleibt', async () => {
    mockUpdate.mockResolvedValueOnce({ data: [{ dog_id: 'd1' }], error: null });
    expect(await saveGoal('u1', 'd1', { unit: 'min', target: 300, training: 3 }, ['energy', 'pullKm', 'goal'])).toBe(true);
    const patch = mockUpdate.mock.calls[0][0] as Record<string, unknown>;
    expect(patch).toMatchObject({ training_target: 3 });
    for (const k of ['unit', 'target', 'energy', 'pull_km_target', 'dog_id', 'owner_id']) expect(k in patch).toBe(false);
    expect(mockUpsert).not.toHaveBeenCalled();
    expect((await cache()).pending).toEqual([]);
  });

  // Review Charge 67 S1: Der gezeigte Richtwert darf nicht als eigenes Ziel ins Konto.
  it('noch keine Zeile im Konto: legt «automatisch» an (unit leer), nicht den Richtwert', async () => {
    mockUpdate.mockResolvedValueOnce({ data: [], error: null });
    mockUpsert.mockResolvedValueOnce({ error: null });
    expect(await saveGoal('u1', 'd1', { unit: 'min', target: 300, training: 3 }, ['energy', 'pullKm', 'goal'])).toBe(true);
    const sent = mockUpsert.mock.calls[0][0] as Record<string, unknown>;
    expect(sent).toMatchObject({ dog_id: 'd1', unit: null, target: 0, training_target: 3 });
    expect('energy' in sent || 'pull_km_target' in sent).toBe(false);
  });

  it('Datenbank noch ohne Migration (unit Pflicht): bleibt wartend, nichts geht verloren', async () => {
    mockUpdate.mockResolvedValueOnce({ data: [], error: null });
    mockUpsert.mockResolvedValueOnce({ error: { code: '23502', message: 'null value in column "unit"' } });
    expect(await saveGoal('u1', 'd1', { unit: 'min', target: 300, training: 3 }, ['energy', 'pullKm', 'goal'])).toBe(false);
    expect(mockUpsert).toHaveBeenCalledTimes(1);
    expect(await cache()).toMatchObject({ pending: ['d1'], keep: { d1: ['energy', 'pullKm', 'goal'] } });
  });

  it('gewähltes Ziel: wird wie bisher als eigenes Ziel angelegt', async () => {
    mockUpsert.mockResolvedValueOnce({ error: null });
    expect(await saveGoal('u1', 'd1', { unit: 'min', target: 420 }, ['energy', 'training', 'pullKm'])).toBe(true);
    expect(mockUpsert.mock.calls[0][0]).toMatchObject({ unit: 'min', target: 420 });
  });

  it('ohne Netz: bleibt wartend mit `goal` in der Merkliste und wird später ohne Ziel nachgereicht', async () => {
    mockUpdate.mockResolvedValueOnce({ data: null, error: { message: 'network' } });
    expect(await saveGoal('u1', 'd1', { unit: 'min', target: 300, training: 3 }, ['energy', 'pullKm', 'goal'])).toBe(false);
    expect(mockUpsert).not.toHaveBeenCalled();
    expect(await cache()).toMatchObject({ pending: ['d1'], keep: { d1: ['energy', 'pullKm', 'goal'] } });

    mockUpdate.mockResolvedValueOnce({ data: [{ dog_id: 'd1' }], error: null });
    mockSelectEq.mockResolvedValueOnce({ data: [{ dog_id: 'd1', unit: 'km', target: 25, energy: 'calm', training_target: 3, pull_km_target: null }], error: null });
    const res = await loadGoalsResult('u1');
    const patch = mockUpdate.mock.calls[1][0] as Record<string, unknown>;
    expect('unit' in patch || 'target' in patch).toBe(false);
    expect(res.goals.d1).toMatchObject({ unit: 'km', target: 25, energy: 'calm', training: 3 });
    expect((await cache()).pending).toEqual([]);
  });

  it('ältere Datenbank ohne Zusatzspalten: zweiter Versuch ohne diese Spalten', async () => {
    mockUpdate.mockResolvedValueOnce({ data: null, error: { code: 'PGRST204', message: 'column' } });
    mockUpdate.mockResolvedValueOnce({ data: [{ dog_id: 'd1' }], error: null });
    expect(await saveGoal('u1', 'd1', { unit: 'min', target: 300, training: 3 }, ['goal'])).toBe(true);
    const second = mockUpdate.mock.calls[1][0] as Record<string, unknown>;
    expect(Object.keys(second)).toEqual(['updated_at']);
  });
});

// Lesen und Speichern überschneiden sich: Das Lesen darf ein in der Zwischenzeit
// gespeichertes, noch wartendes Ziel nicht aus der Kopie auf dem Gerät werfen.
describe('Lesen und Speichern gleichzeitig', () => {
  const deferred = <T,>() => { let resolve!: (v: T) => void; const promise = new Promise<T>(r => { resolve = r; }); return { promise, resolve }; };

  it('ein während des Lesens gespeichertes, wartendes Ziel bleibt in der Kopie', async () => {
    const read = deferred<unknown>();
    mockSelectEq.mockReturnValueOnce(read.promise);
    const loading = loadGoalsResult('u1');
    await new Promise(r => setTimeout(r, 0));
    // Speichern scheitert (kein Netz für den Upload), das laufende Lesen gelingt danach.
    mockUpsert.mockResolvedValueOnce({ error: { message: 'network' } });
    expect(await saveGoal('u1', 'd1', { unit: 'min', target: 240 })).toBe(false);
    read.resolve({ data: [{ dog_id: 'd1', unit: 'km', target: 25, energy: null, training_target: null, pull_km_target: null }], error: null });
    const res = await loading;
    expect(res.goals.d1).toMatchObject({ unit: 'min', target: 240 });
    expect(await cache()).toMatchObject({ pending: ['d1'], goals: { d1: { unit: 'min', target: 240 } } });
  });

  it('auch wenn das Lesen scheitert, bleibt das wartende Ziel in der Kopie', async () => {
    const read = deferred<unknown>();
    mockSelectEq.mockReturnValueOnce(read.promise);
    const loading = loadGoalsResult('u1');
    await new Promise(r => setTimeout(r, 0));
    mockUpsert.mockResolvedValueOnce({ error: { message: 'network' } });
    await saveGoal('u1', 'd1', { unit: 'min', target: 240 });
    read.resolve({ data: null, error: { message: 'network' } });
    const res = await loading;
    expect(res).toMatchObject({ fromServer: false, goals: { d1: { unit: 'min', target: 240 } } });
    expect((await cache()).pending).toEqual(['d1']);
  });

  it('ein während des Lesens erfolgreich gespeichertes Ziel wird nicht vom älteren Lesestand überdeckt', async () => {
    const read = deferred<unknown>();
    mockSelectEq.mockReturnValueOnce(read.promise);
    const loading = loadGoalsResult('u1');
    await new Promise(r => setTimeout(r, 0));
    mockUpsert.mockResolvedValueOnce({ error: null });
    expect(await saveGoal('u1', 'd1', { unit: 'min', target: 240 })).toBe(true);
    read.resolve({ data: [{ dog_id: 'd1', unit: 'km', target: 25, energy: null, training_target: null, pull_km_target: null }], error: null });
    const res = await loading;
    expect(res.goals.d1).toMatchObject({ unit: 'min', target: 240 });
    expect((await cache()).pending).toEqual([]);
  });

  it('ohne Speichern dazwischen: Verhalten wie bisher', async () => {
    mockSelectEq.mockResolvedValueOnce({ data: [{ dog_id: 'd1', unit: 'km', target: 25, energy: null, training_target: null, pull_km_target: null }], error: null });
    const res = await loadGoalsResult('u1');
    expect(res).toMatchObject({ fromServer: true, goals: { d1: { unit: 'km', target: 25 } } });
    expect((await cache()).pending).toEqual([]);
  });
});

describe('Spazier-Ziel «automatisch» (Review Charge 67 S1)', () => {
  it('goalRow: «automatisch» schreibt unit leer und target 0', () => {
    expect(goalRow('u1', 'd1', { unit: 'min', target: 0, auto: true, training: 2 }, true)).toMatchObject({ unit: null, target: 0, training_target: 2 });
  });

  it('Konto-Zeile ohne unit: wird als «automatisch» gelesen, Zusatzangaben bleiben', async () => {
    mockSelectEq.mockResolvedValueOnce({ data: [{ dog_id: 'd1', unit: null, target: 0, energy: 'calm', training_target: 3, pull_km_target: 12 }], error: null });
    const res = await loadGoalsResult('u1');
    expect(res.goals.d1).toEqual({ unit: 'min', target: 0, auto: true, energy: 'calm', training: 3, pullKm: 12 });
    expect((await cache()).goals.d1.auto).toBe(true);
  });

  it('bestehende eigene Ziele werden unverändert gelesen', async () => {
    mockSelectEq.mockResolvedValueOnce({ data: [
      { dog_id: 'd1', unit: 'min', target: 840 }, { dog_id: 'd2', unit: 'km', target: 20 }, { dog_id: 'd3', unit: 'none', target: 0 },
    ], error: null });
    const res = await loadGoalsResult('u1');
    expect(res.goals).toEqual({ d1: { unit: 'min', target: 840 }, d2: { unit: 'km', target: 20 }, d3: { unit: 'none', target: 0 } });
  });

  it('Geräte-Kopie: «automatisch» bleibt beim Lesen erhalten, alte Kopien unverändert', () => {
    expect(parseGoalCache({ goals: { d1: { unit: 'min', target: 0, auto: true, training: 2 }, d2: { unit: 'min', target: 300 } }, pending: [] }).goals)
      .toEqual({ d1: { unit: 'min', target: 0, auto: true, training: 2 }, d2: { unit: 'min', target: 300 } });
  });

  it('mergePending: Ziel aus dem Konto übernimmt auch «automatisch» bzw. hebt es auf', () => {
    const local = { unit: 'min' as const, target: 0, auto: true as const, training: 3 };
    expect(mergePending(local, { unit: 'km', target: 25 }, ['goal'])).toEqual({ unit: 'km', target: 25, training: 3 });
    expect(mergePending({ unit: 'min', target: 600, training: 3 }, { unit: 'min', target: 0, auto: true }, ['goal'])).toEqual({ unit: 'min', target: 0, auto: true, training: 3 });
  });
});
