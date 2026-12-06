import { closedLegSteps, layLegs, legBarFraction } from '../legs';

describe('layLegs', () => {
  it('ohne Winkel: ein laufender Schenkel bis zum aktuellen Schritt', () => {
    expect(layLegs([], 120)).toEqual([{ index: 1, steps: 120, running: true }]);
  });
  it('teilt an den Winkeln, letzter Schenkel läuft', () => {
    expect(layLegs([280, 504], 560)).toEqual([
      { index: 1, steps: 280, running: false },
      { index: 2, steps: 224, running: false },
      { index: 3, steps: 56, running: true },
    ]);
  });
  it('sortiert und kennt keine negativen Längen', () => {
    expect(layLegs([504, 280], 100).map(l => l.steps)).toEqual([280, 224, 0]);
  });
});

describe('closedLegSteps', () => {
  it('liefert die Länge des mit Winkel n abgeschlossenen Schenkels', () => {
    expect(closedLegSteps([280, 504], 1)).toBe(280);
    expect(closedLegSteps([280, 504], 2)).toBe(224);
    expect(closedLegSteps([280, 504], 3)).toBeNull();
    expect(closedLegSteps([], 1)).toBeNull();
  });
});

describe('legBarFraction', () => {
  it('relativ zum längsten Schenkel, mit Mindestbreite', () => {
    const legs = layLegs([200], 250);
    expect(legBarFraction(200, legs)).toBe(1);
    expect(legBarFraction(0, legs)).toBeCloseTo(0.03);
  });
});
