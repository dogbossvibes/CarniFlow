// Feldmeldung 14.12. (Android): «Bei der Absuche dauert es zu lange, bis der Ansatz erreicht ist.»
// Entscheid der Nutzerin: Anpassung für Android und iOS. Der «erreicht»-Kreis rechnet die
// Unsicherheit des gespeicherten Ansatzes mit ein (max. 6 m, nie kleiner als bisher,
// nie grösser als die breite Annäherungszone).
import {
  DEFAULT_APPROACH_CONFIG, MAX_REACHED_RADIUS_M,
  approachReachedRadiusM, effectiveRadiusM, isStableReachedFix, reachedRadiusM,
  type ApproachSample,
} from '@/features/tracking/engine/startApproach';

const cfg = DEFAULT_APPROACH_CONFIG;
const fix = (p: Partial<ApproachSample>): ApproachSample =>
  ({ distanceM: 0, accuracy: 5, t: 0, ageMs: 0, jumpSpeedMps: 0, ...p });

describe('approachReachedRadiusM', () => {
  it('nie kleiner als der bisherige Kreis, nie grösser als 6 m oder die Annäherungszone', () => {
    for (const acc of [0, 0.5, 1, 2, 3, 4, 5, 6, 8, 10, 12, 20]) {
      for (const start of [null, 0, 2, 5, 10, 20]) {
        const r = approachReachedRadiusM(acc, start)!;
        expect(r).toBeGreaterThanOrEqual(reachedRadiusM(acc)!);
        expect(r).toBeLessThanOrEqual(Math.max(reachedRadiusM(acc)!, Math.min(MAX_REACHED_RADIUS_M, effectiveRadiusM(acc, cfg)!)));
      }
    }
  });
  it('rechnet Live- und Ansatz-Unsicherheit zusammen (typische Werte)', () => {
    expect(approachReachedRadiusM(4, 4)).toBeCloseTo(2.5 + 0.35 * Math.hypot(4, 4), 6);   // ≈ 4,48 m (vorher 3,3 m)
    expect(approachReachedRadiusM(5, 5)).toBeCloseTo(2.5 + 0.35 * Math.hypot(5, 5), 6);   // ≈ 4,97 m (vorher 3,5 m)
    expect(approachReachedRadiusM(8, 8)).toBe(6);                                          // Deckel
    expect(approachReachedRadiusM(5, null)).toBeCloseTo(2.5 + 0.35 * 5, 6);               // ohne Ansatz-Genauigkeit
  });
  it('sehr gute Live-Genauigkeit: Kreis bleibt innerhalb der Annäherungszone', () => {
    expect(approachReachedRadiusM(2, 15)).toBe(effectiveRadiusM(2, cfg));   // 3 m
    expect(approachReachedRadiusM(3, 15)).toBe(effectiveRadiusM(3, cfg));   // 4,5 m
  });
  it('unbekannte Live-Genauigkeit → kein Kreis (wie bisher)', () => {
    expect(approachReachedRadiusM(null, 5)).toBeNull();
  });
  it('ignoriert ungültige Ansatz-Genauigkeiten', () => {
    expect(approachReachedRadiusM(5, Number.NaN)).toBe(approachReachedRadiusM(5, null));
    expect(approachReachedRadiusM(5, -3)).toBe(approachReachedRadiusM(5, null));
  });
});

describe('isStableReachedFix', () => {
  it('ohne Radius-Argument unverändert (Altverhalten, z. B. Feld-Replays)', () => {
    expect(isStableReachedFix(fix({ distanceM: 3.5, accuracy: 5 }), cfg)).toBe(true);   // Kreis 3,5 m
    expect(isStableReachedFix(fix({ distanceM: 3.6, accuracy: 5 }), cfg)).toBe(false);
  });
  it('4,5 m vom Ansatz bei ±5 m (Ansatz ±5 m) zählt jetzt', () => {
    expect(isStableReachedFix(fix({ distanceM: 4.5, accuracy: 5 }), cfg, approachReachedRadiusM(5, 5))).toBe(true);
  });
  it('alle übrigen Grenzen bleiben bestehen', () => {
    const r = 6;
    expect(isStableReachedFix(fix({ distanceM: 1, accuracy: 13 }), cfg, r)).toBe(false);       // zu ungenau
    expect(isStableReachedFix(fix({ distanceM: 1, ageMs: 6000 }), cfg, r)).toBe(false);        // veraltet
    expect(isStableReachedFix(fix({ distanceM: 1, jumpSpeedMps: 20 }), cfg, r)).toBe(false);   // Sprung
    expect(isStableReachedFix(fix({ distanceM: 6.1 }), cfg, r)).toBe(false);                    // ausserhalb
    expect(isStableReachedFix(fix({ distanceM: 1 }), cfg, null)).toBe(false);                   // kein Kreis
  });
});
