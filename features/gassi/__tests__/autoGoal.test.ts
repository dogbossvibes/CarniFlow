jest.mock('@/lib/supabase', () => ({ supabase: {} }));
import { autoGoal } from '../activity';
import { resolveGoal, walkBadgeStats, type WalkLite } from '../model';

// Startziel ohne eigenes Ziel = Richtwert nach Rasse (Wunsch Nutzerin 14.12.2026).
const NOW = new Date(2026, 11, 14, 12).getTime();
const adult = '2020-05-01', puppy = '2026-06-01', senior = '2014-01-01';

describe('Gassi: Startziel nach Rasse', () => {
  it('aktive Rasse 14 h, ruhige 7 h, unbekannte Rasse 5 h nach Alter', () => {
    expect(autoGoal({ breed: 'Holländischer Schäferhund', gender: 'female', birth_date: adult }, NOW)).toEqual({ unit: 'min', target: 840 });
    expect(autoGoal({ breed: 'Border Collie', gender: null, birth_date: adult }, NOW)).toEqual({ unit: 'min', target: 840 });
    expect(autoGoal({ breed: 'Chihuahua', gender: null, birth_date: adult }, NOW)).toEqual({ unit: 'min', target: 420 });
    expect(autoGoal({ breed: 'Mischling', gender: null, birth_date: adult }, NOW)).toEqual({ unit: 'min', target: 300 });
    expect(autoGoal({ breed: null, birth_date: adult }, NOW)).toEqual({ unit: 'min', target: 300 });
    expect(autoGoal(null, NOW)).toEqual({ unit: 'min', target: 300 });
  });

  it('Welpe bleibt klein, Senior weniger, kein Bewegungstyp gesetzt', () => {
    expect(autoGoal({ breed: 'Border Collie', birth_date: puppy }, NOW)).toEqual({ unit: 'min', target: 150 });
    const s = autoGoal({ breed: 'Border Collie', birth_date: senior }, NOW);
    expect(s.target).toBeLessThan(840);
    expect(s.energy).toBeUndefined();
  });

  it('ein gespeichertes Ziel hat immer Vorrang', () => {
    const fb = autoGoal({ breed: 'Border Collie', birth_date: adult }, NOW);
    expect(resolveGoal({ d: { unit: 'km', target: 12 } }, 'd', adult, NOW, fb)).toEqual({ unit: 'km', target: 12 });
    expect(resolveGoal({}, 'd', adult, NOW, fb)).toEqual(fb);
    expect(resolveGoal({}, 'd', adult, NOW)).toEqual({ unit: 'min', target: 300 });
  });

  it('Abzeichen-Serie misst am selben Startziel wie der Ring', () => {
    const mon = new Date(2026, 11, 7, 9).toISOString();
    const walks: WalkLite[] = [{ id: 'a', startedAt: mon, dogIds: ['d'], distanceM: 0, durationS: 6 * 3600 }];
    const dogs = [{ id: 'd', birth_date: adult, breed: 'Border Collie' }];
    expect(walkBadgeStats(walks, {}, dogs, null, NOW).bestStreak).toBe(1);                       // 6 h ≥ 5 h
    expect(walkBadgeStats(walks, {}, dogs, null, NOW, d => autoGoal(d, NOW)).bestStreak).toBe(0); // 6 h < 14 h
  });
});

// Review Charge 67 S1: «automatisch» gespeichert = weiter Richtwert nach Rasse und Alter.
describe('Gassi: Ziel «automatisch»', () => {
  const borderCollie = { breed: 'Border Collie', gender: null, birth_date: adult };
  const auto = { unit: 'min' as const, target: 0, auto: true as const, training: 3, pullKm: 0, energy: 'calm' as const };

  it('resolveGoal: Richtwert statt Platzhalter, Zusatzangaben aus der Zeile', () => {
    expect(resolveGoal({ d1: auto }, 'd1', adult, NOW, autoGoal(borderCollie, NOW))).toEqual({ unit: 'min', target: 840, training: 3, pullKm: 0, energy: 'calm' });
  });

  it('folgt dem Alter: Welpe mit «automatisch» bekommt den Welpenwert', () => {
    const pup = { breed: 'Border Collie', birth_date: puppy };
    expect(resolveGoal({ d1: auto }, 'd1', puppy, NOW, autoGoal(pup, NOW)).target).toBe(150);
  });

  it('ohne Richtwert: Startwert nach Alter', () => {
    expect(resolveGoal({ d1: auto }, 'd1', adult, NOW).target).toBe(300);
  });

  it('eigenes Ziel und «Kein Ziel» bleiben unverändert', () => {
    expect(resolveGoal({ d1: { unit: 'km', target: 20 } }, 'd1', adult, NOW, autoGoal(borderCollie, NOW))).toEqual({ unit: 'km', target: 20 });
    expect(resolveGoal({ d1: { unit: 'none', target: 0 } }, 'd1', adult, NOW, autoGoal(borderCollie, NOW))).toEqual({ unit: 'none', target: 0 });
  });

  it('Serie und Abzeichen rechnen mit dem Richtwert, nicht mit dem Platzhalter', () => {
    const walks: WalkLite[] = [];
    const withAuto = walkBadgeStats(walks, { d1: auto }, [{ id: 'd1', ...borderCollie }], null, NOW, d => autoGoal(d, NOW));
    const without = walkBadgeStats(walks, {}, [{ id: 'd1', ...borderCollie }], null, NOW, d => autoGoal(d, NOW));
    expect(withAuto).toEqual(without);
  });
});
