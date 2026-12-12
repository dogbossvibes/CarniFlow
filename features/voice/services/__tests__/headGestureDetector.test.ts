import { HeadGestureDetector, type HeadAngles, type HeadGestureEvent } from '../headGestureDetector';

// Synthetische Kopfbewegungen mit 20 Hz (alle 50 ms), Winkel in Grad → Radiant.
const RAD = Math.PI / 180;
type Pose = { pitch?: number; yaw?: number };

/** Linear zwischen Stützpunkten [ms, Pose] interpolieren. */
function path(points: [number, Pose][], stepMs = 50): HeadAngles[] {
  const out: HeadAngles[] = [];
  const end = points[points.length - 1][0];
  for (let t = 0; t <= end; t += stepMs) {
    let i = 0;
    while (i < points.length - 2 && t > points[i + 1][0]) i++;
    const [t0, a] = points[i], [t1, b] = points[i + 1];
    const f = t1 === t0 ? 1 : Math.min(1, Math.max(0, (t - t0) / (t1 - t0)));
    const lerp = (x = 0, y = 0) => x + (y - x) * f;
    out.push({ t: 1_000_000 + t, pitch: lerp(a.pitch, b.pitch) * RAD, yaw: lerp(a.yaw, b.yaw) * RAD });
  }
  return out;
}

function run(samples: HeadAngles[]): HeadGestureEvent[] {
  const d = new HeadGestureDetector();
  const evs: HeadGestureEvent[] = [];
  for (const s of samples) { const e = d.push(s); if (e) evs.push(e); }
  return evs;
}

/** Ein schneller Nicker: runter auf `deg` und zurück in `ms`. */
function nod(start: number, deg = 18, ms = 500): [number, Pose][] {
  return [[start, { pitch: 0 }], [start + ms / 2, { pitch: -deg }], [start + ms, { pitch: 0 }]];
}

describe('Kopfgesten-Erkennung', () => {
  it('zweimal nicken = Ja (erst Teil-Hinweis, dann «nod»)', () => {
    const evs = run(path([[0, {}], [300, {}], ...nod(300), ...nod(1000), [2000, {}]]));
    expect(evs).toEqual(['nod_partial', 'nod']);
  });

  it('einmal nicken reicht nie', () => {
    expect(run(path([[0, {}], [300, {}], ...nod(300), [4000, {}]]))).toEqual(['nod_partial']);
  });

  it('zwei Nicker zu weit auseinander (> 2,2 s) gelten nicht als Ja', () => {
    expect(run(path([[0, {}], [300, {}], ...nod(300), [2000, {}], ...nod(3200), [4500, {}]]))).toEqual(['nod_partial', 'nod_partial']);
  });

  it('langsam auf den Boden schauen und wieder hoch: nichts', () => {
    expect(run(path([[0, {}], [1500, { pitch: -35 }], [3000, { pitch: -35 }], [4500, { pitch: 0 }], [5000, {}]]))).toEqual([]);
  });

  it('Gehen (Kopf wippt ein paar Grad): nichts', () => {
    const pts: [number, Pose][] = [];
    for (let t = 0; t <= 6000; t += 250) pts.push([t, { pitch: (t / 250) % 2 ? 4 : -3, yaw: (t / 500) % 2 ? 3 : -3 }]);
    expect(run(path(pts))).toEqual([]);
  });

  it('kleine Nicker unter 11°: nichts', () => {
    expect(run(path([[0, {}], [300, {}], ...nod(300, 8), ...nod(900, 8), [2000, {}]]))).toEqual([]);
  });

  it('Kopf schütteln (links, rechts) = Nein', () => {
    const evs = run(path([[0, {}], [300, {}], [500, { yaw: 20 }], [800, { yaw: -20 }], [1050, { yaw: 0 }], [1500, {}]]));
    expect(evs).toEqual(['shake']);
  });

  it('zum Hund wegdrehen und zurück (nur eine Seite): nichts', () => {
    expect(run(path([[0, {}], [300, {}], [550, { yaw: 40 }], [800, { yaw: 0 }], [3000, {}]]))).toEqual([]);
  });

  it('schräge Bewegung (gleich viel rauf/runter wie seitlich): kein Ja', () => {
    const evs = run(path([[0, {}], [300, {}], [550, { pitch: -18, yaw: 18 }], [800, {}], [1000, {}], [1250, { pitch: -18, yaw: 18 }], [1500, {}], [2000, {}]]));
    expect(evs).not.toContain('nod');
  });

  it('nach einem Ergebnis ist Schluss (kein zweites Ja)', () => {
    const evs = run(path([[0, {}], [300, {}], ...nod(300), ...nod(900), ...nod(1500), ...nod(2100), [3000, {}]]));
    expect(evs.filter(e => e === 'nod')).toHaveLength(1);
  });

  it('Drehen über ±180° hinweg wird richtig gerechnet', () => {
    const d = new HeadGestureDetector();
    const base = 179 * RAD;
    const evs: (HeadGestureEvent | null)[] = [];
    // Ruhelage bei 179°, Schütteln auf -161° (= 199°) und 159°.
    for (const [t, yawDeg] of [[0, 179], [50, 179], [200, -171], [350, -161], [500, 175], [650, 159], [800, 179], [900, 179]] as const) {
      evs.push(d.push({ t, pitch: 0, yaw: yawDeg * RAD }));
    }
    expect(base).toBeCloseTo(179 * RAD);
    expect(evs).toContain('shake');
  });

  it('ungültige Werte werden ignoriert', () => {
    const d = new HeadGestureDetector();
    expect(d.push({ t: 0, pitch: Number.NaN, yaw: 0 })).toBeNull();
  });
});
