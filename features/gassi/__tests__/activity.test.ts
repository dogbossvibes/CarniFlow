import { readFileSync } from 'fs';

const mockFrom = jest.fn();
jest.mock('@/lib/supabase', () => ({ supabase: { from: (...a: unknown[]) => mockFrom(...a) } }));
const store: Record<string, string> = {};
jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: async (k: string) => store[k] ?? null,
  setItem: async (k: string, v: string) => { store[k] = v; },
}));
import {
  activeRecently, energyGoal, ENERGY_RANGES, pullItemsFromRuns, ringsForDog, suggestedEnergy, sumInWeek, trainingItemsFromFeed, pickEnergyResult,
} from '../activity';
import { clampGoal, parseGoal, type WalkGoal, type WalkLite } from '../model';
import { goalRow, loadGoals, saveGoal } from '../settings';
import { gassiResources } from '../i18n';

// Mittwoch, 9. Dezember 2026, 12:00 Ortszeit (Woche Mo 7. – So 13.)
const NOW = new Date(2026, 11, 9, 12, 0).getTime();
const ADULT = '2021-05-01';
const day = (d: number, h = 10) => new Date(2026, 11, d, h).toISOString();

describe('Richtwert nach Bewegungstyp', () => {
  it('liegt auf den PDSA-Stufen: ruhig 7 h, mittel 10:30 h, sehr aktiv 14 h pro Woche', () => {
    expect(energyGoal('calm', ADULT, NOW)).toMatchObject({ unit: 'min', target: 420 });
    expect(energyGoal('medium', ADULT, NOW)).toMatchObject({ unit: 'min', target: 630 });
    expect(energyGoal('active', ADULT, NOW)).toMatchObject({ unit: 'min', target: 840 });
    expect(ENERGY_RANGES.medium).toMatchObject({ from: 420, to: 840 });
  });
  it('Welpen bleiben bei kurzen Runden, ältere Hunde etwa 30 % weniger (auf 15 min gerundet)', () => {
    expect(energyGoal('active', '2026-06-01', NOW).target).toBe(150);
    expect(energyGoal('active', '2014-01-01', NOW).target).toBe(585);   // 840 × 0,7 = 588 → 585
    expect(energyGoal('calm', null, NOW).target).toBe(420);             // ohne Geburtsdatum: Erwachsen
  });
  it('schlägt den Typ aus der FCI-Gruppe vor, kleine Rassen eine Stufe tiefer, Mischling nichts', () => {
    expect(suggestedEnergy('Border Collie', 'female')).toBe('active');
    expect(suggestedEnergy('Labrador Retriever', 'male')).toBe('active');
    expect(suggestedEnergy('Chihuahua', null)).toBe('calm');
    expect(suggestedEnergy('Mischling', null)).toBeNull();
    expect(suggestedEnergy('', null)).toBeNull();
    expect(suggestedEnergy(null, null)).toBeNull();
  });
});

describe('Ziel mit Zusatzangaben', () => {
  it('liest, klemmt und behält Bewegungstyp, Training und Zughund', () => {
    const g = parseGoal({ unit: 'min', target: 300, energy: 'active', training: 20, pullKm: '12.4' });
    expect(g).toEqual({ unit: 'min', target: 300, energy: 'active', training: 14, pullKm: 12 });
    expect(parseGoal({ unit: 'none', target: 0, training: 0, energy: 'wild' })).toEqual({ unit: 'none', target: 0, training: 0 });
    expect(clampGoal({ unit: 'km', target: 10.4, pullKm: 0 })).toEqual({ unit: 'km', target: 10, pullKm: 0 });
    // Alte Ziele ohne Zusatzangaben bleiben genau wie vorher.
    expect(parseGoal({ unit: 'min', target: 300 })).toEqual({ unit: 'min', target: 300 });
  });
});

describe('Ringe je Hund', () => {
  const walks: WalkLite[] = [{ id: 'w', startedAt: day(8), dogIds: ['a'], distanceM: 3000, durationS: 150 * 60 }];
  const feed = [
    { dog_id: 'a', session_date: '2026-12-08', sessionType: null },
    { dog_id: 'a', session_date: '2026-12-13', sessionType: null },
    { dog_id: 'a', session_date: '2026-12-14', sessionType: null },     // nächste Woche
    { dog_id: 'a', session_date: '2026-12-09', sessionType: 'zughund' }, // hat eigenen Ring
    { dog_id: 'b', session_date: '2026-10-01', sessionType: null },     // älter als 8 Wochen
  ];
  const training = trainingItemsFromFeed(feed);
  const pulls = pullItemsFromRuns([{ dogIds: ['a', 'b'], startedAt: day(7), distanceM: 4500 }]);
  const goal: WalkGoal = { unit: 'min', target: 300 };

  it('zählt Einheiten je Woche (reines Datum als Ortszeit) und Zughund-km', () => {
    expect(training).toHaveLength(4);
    expect(sumInWeek(training, 'a', NOW)).toBe(2);
    expect(sumInWeek(pulls, 'b', NOW)).toBeCloseTo(4.5);
    expect(activeRecently(training, 'b', NOW)).toBe(false);
  });
  it('automatisch: Ringe nur für Arten, die der Hund kürzlich gemacht hat', () => {
    const a = ringsForDog('a', goal, walks, training, pulls, NOW);
    expect(a.map(r => r.kind)).toEqual(['walk', 'training', 'pull']);
    expect(a[0]).toMatchObject({ done: 150, target: 300, ratio: 0.5 });
    expect(a[1]).toMatchObject({ done: 2, target: 3 });
    expect(a[2]).toMatchObject({ target: 10 });
    expect(ringsForDog('c', goal, walks, training, pulls, NOW).map(r => r.kind)).toEqual(['walk']);
  });
  it('aus = kein Ring, eigenes Ziel = Ring auch ohne Aktivität', () => {
    expect(ringsForDog('a', { ...goal, training: 0, pullKm: 0 }, walks, training, pulls, NOW).map(r => r.kind)).toEqual(['walk']);
    const c = ringsForDog('c', { ...goal, training: 4 }, walks, training, pulls, NOW);
    expect(c.map(r => r.kind)).toEqual(['walk', 'training']);
    expect(c[1]).toMatchObject({ done: 0, target: 4, ratio: 0 });
  });
});

describe('Speichern im Konto', () => {
  beforeEach(() => { mockFrom.mockReset(); for (const k of Object.keys(store)) delete store[k]; });

  it('schreibt die Zusatzspalten und fällt ohne Migration auf das Gassi-Ziel zurück', async () => {
    const calls: Record<string, unknown>[] = [];
    mockFrom.mockReturnValue({
      upsert: async (row: Record<string, unknown>) => {
        calls.push(row);
        return 'training_target' in row ? { error: { code: 'PGRST204', message: "Could not find the 'training_target' column" } } : { error: null };
      },
    });
    const ok = await saveGoal('u1', 'd1', { unit: 'min', target: 630, energy: 'medium', training: 3, pullKm: 0 });
    expect(ok).toBe(true);
    expect(calls).toHaveLength(2);
    expect(calls[0]).toMatchObject({ energy: 'medium', training_target: 3, pull_km_target: 0 });
    expect(calls[1]).not.toHaveProperty('training_target');
    expect(goalRow('u1', 'd1', { unit: 'none', target: 0 }, true)).toMatchObject({ energy: null, training_target: null, pull_km_target: null });
  });

  it('beim Laden ohne Zusatzspalten bleiben die Angaben vom Gerät erhalten', async () => {
    store['anyvo.gassi.goals.v1.u1'] = JSON.stringify({ goals: { d1: { unit: 'min', target: 630, energy: 'active', training: 5 } }, pending: [] });
    mockFrom.mockReturnValue({ select: () => ({ eq: async () => ({ data: [{ dog_id: 'd1', unit: 'min', target: 720 }], error: null }) }) });
    const goals = await loadGoals('u1');
    expect(goals.d1).toMatchObject({ unit: 'min', target: 720, energy: 'active', training: 5 });
  });

  it('mit Zusatzspalten gewinnt der Server', async () => {
    store['anyvo.gassi.goals.v1.u1'] = JSON.stringify({ goals: { d1: { unit: 'min', target: 630, training: 5 } }, pending: [] });
    mockFrom.mockReturnValue({ select: () => ({ eq: async () => ({ data: [{ dog_id: 'd1', unit: 'min', target: 630, energy: null, training_target: null, pull_km_target: 8 }], error: null }) }) });
    const goals = await loadGoals('u1');
    expect(goals.d1).toEqual({ unit: 'min', target: 630, pullKm: 8 });
  });
});

describe('Migration und Texte', () => {
  it('Migration ist rein additiv (nur neue Spalten, kein Löschen)', () => {
    const sql = readFileSync('supabase/migrations/20261227120000_dog_walk_goals_activity.sql', 'utf8').toLowerCase();
    expect(sql).toContain('add column if not exists training_target');
    expect(sql).not.toMatch(/drop\s+(table|column)|delete\s+from|truncate|update\s+public/);
  });
  it('alle neuen Texte in allen 5 Sprachen, gleiche Platzhalter', () => {
    const keys = ['activityTitle', 'energyNote', 'autoHint', 'trainingOf', 'ringsA11y', 'close', 'energyActiveHint'] as const;
    for (const lang of ['de', 'gsw', 'en', 'fr', 'it'] as const) {
      for (const k of keys) {
        const v = (gassiResources[lang] as Record<string, string>)[k];
        expect(typeof v).toBe('string');
        expect((v.match(/\{\w+\}/g) ?? []).sort()).toEqual(((gassiResources.de as Record<string, string>)[k].match(/\{\w+\}/g) ?? []).sort());
      }
    }
  });
});

describe('Bewegungstyp antippen', () => {
  const now = new Date(2026, 11, 14).getTime();
  const adult = '2021-06-01';

  it('Ziel in Minuten: geht auf den Richtwert', () => {
    const r = pickEnergyResult({ unit: 'min', target: 300 }, 'active', adult, now);
    expect(r.goal).toMatchObject({ unit: 'min', target: 840, energy: 'active' });
    expect(r).toMatchObject({ touched: ['goal', 'energy'], applied: 840, offer: null });
  });

  it('Ziel in Kilometern: bleibt, der Richtwert wird nur angeboten', () => {
    const r = pickEnergyResult({ unit: 'km', target: 25, training: 3 }, 'active', adult, now);
    expect(r.goal).toMatchObject({ unit: 'km', target: 25, energy: 'active', training: 3 });
    expect(r).toMatchObject({ touched: ['energy'], applied: null, offer: 840 });
  });

  it('«Kein Ziel»: bleibt, der Richtwert wird nur angeboten', () => {
    const r = pickEnergyResult({ unit: 'none', target: 0 }, 'medium', adult, now);
    expect(r.goal).toMatchObject({ unit: 'none', target: 0, energy: 'medium' });
    expect(r.offer).toBe(630);
  });

  it('derselbe Typ nochmals: abgewählt, das Ziel bleibt', () => {
    const r = pickEnergyResult({ unit: 'min', target: 840, energy: 'active', pullKm: 10 }, 'active', adult, now);
    expect(r.goal.energy ?? null).toBeNull();
    expect(r.goal).toMatchObject({ unit: 'min', target: 840, pullKm: 10 });
    expect(r).toMatchObject({ touched: ['energy'], applied: null, offer: null });
  });

  it('anderer Typ bei Ziel in Minuten: neuer Richtwert', () => {
    const r = pickEnergyResult({ unit: 'min', target: 840, energy: 'active' }, 'calm', adult, now);
    expect(r.goal).toMatchObject({ target: 420, energy: 'calm' });
  });
});
