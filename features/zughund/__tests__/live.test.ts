import { bandFor, currentPaceSec, headingCone, headingDeg, kmMarkers, kmMoment, liveLine, LINE_GAP_S, paceBandLines, PULSE_FROM_M, PULSE_TO_M, pulseRings } from '../live';
import type { Fix } from '../model';

// Gerade Strecke nach Norden: 1 m ≈ 1/111 195 Grad.
const M = 111_195;
function run(segments: { meters: number; secPerKm: number }[], stepM = 10, start = 1_000_000): Fix[] {
  const pts: Fix[] = [{ lat: 47, lng: 8, t: start, accuracy: 5, altitude: null }];
  let dist = 0, t = start;
  for (const seg of segments) {
    for (let d = 0; d < seg.meters; d += stepM) {
      dist += stepM;
      t += (stepM / 1000) * seg.secPerKm * 1000;
      pts.push({ lat: 47 + dist / M, lng: 8, t: Math.round(t), accuracy: 5, altitude: null });
    }
  }
  return pts;
}

describe('bandFor', () => {
  it('ordnet relativ zum Schnitt ein, mit ±8 % Toleranz', () => {
    expect(bandFor(330, 300)).toBe('easy');
    expect(bandFor(310, 300)).toBe('steady');
    expect(bandFor(270, 300)).toBe('fast');
    expect(bandFor(null, 300)).toBe('steady');
    expect(bandFor(270, null)).toBe('steady');
  });
});

describe('paceBandLines', () => {
  it('färbt erst ab 300 m, vorher eine durchgehende Linie im Schnitt', () => {
    const lines = paceBandLines(run([{ meters: 200, secPerKm: 300 }]));
    expect(lines).toHaveLength(1);
    expect(lines[0].band).toBe('steady');
  });

  it('teilt die Route nach Tempo und lässt keine Lücke zwischen den Linien', () => {
    const pts = run([{ meters: 400, secPerKm: 360 }, { meters: 400, secPerKm: 300 }, { meters: 400, secPerKm: 250 }]);
    const lines = paceBandLines(pts);
    expect(lines.map(l => l.band)).toEqual(['easy', 'steady', 'fast']);
    for (let i = 1; i < lines.length; i++) {
      expect(lines[i].coords[0]).toEqual(lines[i - 1].coords[lines[i - 1].coords.length - 1]);
    }
    // Erster und letzter Punkt der Spur sind enthalten.
    expect(lines[0].coords[0]).toEqual({ latitude: pts[0].lat, longitude: pts[0].lng });
    const lastLine = lines[lines.length - 1];
    expect(lastLine.coords[lastLine.coords.length - 1]).toEqual({ latitude: pts[pts.length - 1].lat, longitude: pts[pts.length - 1].lng });
  });

  it('überbrückt lange Lücken (Pause) nicht mit einer Linie', () => {
    const a = run([{ meters: 400, secPerKm: 300 }]);
    const lastA = a[a.length - 1];
    const b = run([{ meters: 400, secPerKm: 300 }], 10, lastA.t + (LINE_GAP_S + 30) * 1000)
      .map(p => ({ ...p, lng: 8.01 }));
    const lines = paceBandLines([...a, ...b]);
    expect(lines.length).toBeGreaterThanOrEqual(2);
    const joined = lines.some(l => l.coords.some(c => c.longitude === 8) && l.coords.some(c => c.longitude === 8.01));
    expect(joined).toBe(false);
  });

  it('dünnt lange Läufe aus (höchstens ein Punkt je 4 m)', () => {
    const pts = run([{ meters: 5000, secPerKm: 300 }], 1);
    const total = paceBandLines(pts).reduce((n, l) => n + l.coords.length, 0);
    expect(total).toBeLessThan(pts.length / 3);
  });

  it('leer bei weniger als zwei Punkten', () => {
    expect(paceBandLines([])).toEqual([]);
    expect(paceBandLines(run([]))).toEqual([]);
  });
});

describe('kmMarkers', () => {
  it('setzt einen Stein je vollem Kilometer', () => {
    const marks = kmMarkers(run([{ meters: 2500, secPerKm: 300 }]));
    expect(marks.map(m => m.km)).toEqual([1, 2]);
    expect(marks[0].latitude).toBeCloseTo(47 + 1000 / M, 6);
  });
});

describe('currentPaceSec', () => {
  it('zeigt das Tempo der letzten 30 Sekunden, nicht den Schnitt', () => {
    const pts = run([{ meters: 1000, secPerKm: 360 }, { meters: 300, secPerKm: 270 }]);
    expect(currentPaceSec(pts)).toBeGreaterThanOrEqual(265);
    expect(currentPaceSec(pts)).toBeLessThanOrEqual(275);
  });
  it('null bei zu wenig Strecke oder nach einer langen Lücke', () => {
    expect(currentPaceSec(run([{ meters: 10, secPerKm: 300 }]))).toBeNull();
    const pts = run([{ meters: 500, secPerKm: 300 }]);
    const last = pts[pts.length - 1];
    expect(currentPaceSec([...pts, { ...last, lat: last.lat + 5 / M, t: last.t + 120_000 }])).toBeNull();
  });
});

describe('kmMoment', () => {
  it('vergleicht mit dem Kilometer davor und erkennt den besten', () => {
    expect(kmMoment([320, 304, 298], 3)).toEqual({ km: 3, splitS: 298, prevS: 304, deltaS: -6, best: true });
    expect(kmMoment([300, 310], 2)).toEqual({ km: 2, splitS: 310, prevS: 300, deltaS: 10, best: false });
    expect(kmMoment([300], 1)).toEqual({ km: 1, splitS: 300, prevS: null, deltaS: null, best: false });
    expect(kmMoment([300], 2)).toBeNull();
  });
});

describe('liveLine', () => {
  it('baut den Einzeiler und lässt fehlendes Tempo weg', () => {
    expect(liveLine({ km: '2,37', clock: '12:19', rate: '5:12', rateUnit: '/km' })).toBe('2,37 km · 12:19 · 5:12 /km');
    expect(liveLine({ km: '0,00', clock: '0:04', rate: '–', rateUnit: '/km' })).toBe('0,00 km · 0:04');
  });
});

describe('Positions-Ring', () => {
  const at = (lat: number, lng: number, t: number) => ({ lat, lng, t, accuracy: 5, altitude: null });
  it('zwei versetzte Ringe wachsen und blenden aus', () => {
    const [a, b] = pulseRings(0);
    expect(a).toEqual({ radiusM: PULSE_FROM_M, opacity: 0.75 });
    expect(b.radiusM).toBeCloseTo((PULSE_FROM_M + PULSE_TO_M) / 2, 1);
    expect(pulseRings(0.99)[0].opacity).toBeLessThan(0.02);
    expect(pulseRings(1.25)).toEqual(pulseRings(0.25));
  });
  it('Laufrichtung aus den letzten Metern', () => {
    const north = [at(47, 8, 0), at(47.0002, 8, 5000), at(47.0004, 8, 10000)];
    expect(headingDeg(north)!).toBeCloseTo(0, 0);
    const east = [at(47, 8, 0), at(47, 8.0004, 10000)];
    expect(headingDeg(east)!).toBeCloseTo(90, 0);
    expect(headingDeg([at(47, 8, 0), at(47.00001, 8, 1000)])).toBeNull();   // ~1 m: Stand
    expect(headingDeg([])).toBeNull();
  });
  it('Lichtkegel beginnt an der Position und zeigt in Laufrichtung', () => {
    const c = headingCone({ lat: 47, lng: 8 }, 0, 40);
    expect(c[0]).toEqual({ latitude: 47, longitude: 8 });
    expect(c.length).toBe(10);
    for (const p of c.slice(1)) expect(p.latitude).toBeGreaterThan(47.0003);
  });
});
