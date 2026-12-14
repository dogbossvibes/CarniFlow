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
