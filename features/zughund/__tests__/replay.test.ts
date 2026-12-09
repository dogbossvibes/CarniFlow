import { positionAt, revealLines, routeFixes, sampleAt, speedProfile } from '../replay';
import type { Fix } from '../model';

const M_PER_DEG = 111_195;
// Gerade nach Norden: erst 500 m langsam (2 m/s), dann 500 m schnell (8 m/s).
function run(): Fix[] {
  const pts: Fix[] = [];
  let t = 0, m = 0;
  pts.push({ lat: 47, lng: 8, t, accuracy: null, altitude: null });
  while (m < 1000) {
    const v = m < 500 ? 2 : 8;
    m += 5; t += (5 / v) * 1000;
    pts.push({ lat: 47 + m / M_PER_DEG, lng: 8, t, accuracy: null, altitude: null });
  }
  return pts;
}

describe('Tempo-Verlauf', () => {
  it('zeigt langsam und schnell als eigene Stufen', () => {
    const p = speedProfile(run());
    expect(p.length).toBeGreaterThan(30);
    const early = sampleAt(p, 200)!, late = sampleAt(p, 800)!;
    expect(Math.abs(early.kmh - 7.2)).toBeLessThan(0.6);
    expect(Math.abs(late.kmh - 28.8)).toBeLessThan(1.5);
    expect(early.band).toBe('easy');
    expect(late.band).toBe('fast');
    expect(p[p.length - 1].toM).toBeGreaterThan(990);
  });
  it('eine lange Pause zählt nicht als Fahrzeit', () => {
    const pts = run();
    const paused = pts.map((p, i) => (i > 50 ? { ...p, t: p.t + 300_000 } : p));
    const p = speedProfile(paused);
    // Der Abschnitt mit der Pause wird nicht künstlich langsam (Pause zählt nicht als Fahrzeit).
    expect(sampleAt(p, 252)!.kmh).toBeGreaterThan(5);
    expect(Math.max(...p.map(s => s.kmh))).toBeLessThan(35);
  });
  it('leer ohne Strecke', () => {
    expect(speedProfile([])).toEqual([]);
    expect(sampleAt([], 10)).toBeNull();
  });
});

describe('Abspielen und Einzeichnen', () => {
  it('rechnet die gespeicherte Route in ms um', () => {
    expect(routeFixes([[47, 8, 12, 400]])[0]).toEqual({ lat: 47, lng: 8, t: 12_000, accuracy: null, altitude: 400 });
  });
  it('findet die Position zu einer Zeit', () => {
    const pts = run();
    expect(positionAt(pts, -5)!.index).toBe(0);
    const mid = positionAt(pts, pts[10].t + 1)!;
    expect(mid.index).toBe(11);
    expect(positionAt(pts, 1e12)!.index).toBe(pts.length - 1);
    expect(positionAt([], 0)).toBeNull();
  });
  it('zeichnet die Linien schrittweise ein', () => {
    const lines = [
      { band: 'easy' as const, coords: Array.from({ length: 10 }, (_, i) => ({ latitude: i, longitude: 0 })) },
      { band: 'fast' as const, coords: Array.from({ length: 10 }, (_, i) => ({ latitude: 10 + i, longitude: 0 })) },
    ];
    expect(revealLines(lines, 0)).toEqual([]);
    const half = revealLines(lines, 0.5);
    expect(half).toHaveLength(1);
    expect(half[0].coords).toHaveLength(10);
    expect(revealLines(lines, 0.75).map(l => l.coords.length)).toEqual([10, 5]);
    expect(revealLines(lines, 1)).toBe(lines);
  });
});
