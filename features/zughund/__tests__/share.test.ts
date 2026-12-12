import {
  boundsFromMap, exportPlan, fitBounds, homeZoneFog, joinNames, mapEdgePadding, mapFitCoords, mercatorProjector, outsideHomeZones, shareRoute, shareSize, shareStats, EMPTY_ROUTE,
} from '../share/model';
import { mergeRuns, type ZughundSummary } from '../history';
import type { RouteTuple } from '../model';

jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/features/training/repositories/localTrainingRepository', () => ({}));
jest.mock('../localRepository', () => ({ getDeletedZughundIds: jest.fn() }));

// Gerade Strecke nach Osten, ~11 m je Punkt; Punkte 0–4 liegen in der Heimzone.
const route: RouteTuple[] = Array.from({ length: 20 }, (_, i) => [47, 8 + i * 0.00015, i * 4, 400] as RouteTuple);
const zone = { id: 'z', lat: 47, lng: 8, radiusM: 50 };
const box = { x: 0, y: 0, w: 1000, h: 500 };
const f = { clock: (s: number) => `${s}s`, pace: (p: number | null) => `p${p}`, oneDecimal: (v: number | null) => (v == null ? '–' : v.toFixed(1)) };

describe('Teilen: Heimzone', () => {
  it('schneidet Punkte in der Heimzone weg', () => {
    const parts = outsideHomeZones(route, [zone]);
    const kept = parts.flat();
    expect(kept.length).toBeLessThan(route.length);
    for (const p of kept) expect(Math.abs(p[1] - 8) * 76_000).toBeGreaterThan(50);
  });

  it('trennt, wenn eine Verbindung die Zone quert, auch ohne Punkt darin', () => {
    const across: RouteTuple[] = [[47, 7.998, 0, null], [47, 7.997, 4, null], [47, 8.002, 8, null], [47, 8.003, 12, null]];
    const parts = outsideHomeZones(across, [{ ...zone, radiusM: 100 }]);
    expect(parts).toHaveLength(2);
  });

  it('zeigt keine Route, solange die Heimzonen nicht geladen sind oder wenn ausgeschaltet', () => {
    expect(shareRoute(route, null, box)).toBe(EMPTY_ROUTE);
    expect(shareRoute(route, [], box, false)).toBe(EMPTY_ROUTE);
  });

  it('lässt den Start in der Heimzone weg und zeichnet in das Rechteck', () => {
    const r = shareRoute(route, [zone], box);
    expect(r.lines.length).toBeGreaterThan(0);
    expect(r.start).toBeNull();
    expect(r.end).not.toBeNull();
    for (const l of r.lines) for (const pt of l.points.split(' ')) {
      const [x, y] = pt.split(',').map(Number);
      expect(x).toBeGreaterThanOrEqual(0); expect(x).toBeLessThanOrEqual(1000);
      expect(y).toBeGreaterThanOrEqual(0); expect(y).toBeLessThanOrEqual(500);
    }
    const free = shareRoute(route, [], box);
    expect(free.start).not.toBeNull();
  });
});

describe('Teilen: Werte', () => {
  const base = { distanceM: 6000, durationS: 1800, maxSpeedKmh: 31.4, elevationGainM: 120 };
  it('Canicross: Zeit, Tempo, km/h', () => {
    expect(shareStats({ ...base, discipline: 'canicross' }, f).map(s => s.key)).toEqual(['time', 'pace', 'speed']);
  });
  it('Bike: Zeit, km/h, Höchsttempo', () => {
    const s = shareStats({ ...base, discipline: 'bikejoring' }, f);
    expect(s.map(x => x.key)).toEqual(['time', 'speed', 'maxSpeed']);
    expect(s[2].value).toBe('31.4');
  });
  it('Dogtrekking: Zeit, km/h, Höhenmeter', () => {
    expect(shareStats({ ...base, discipline: 'dogtrekking' }, f)[2]).toEqual({ key: 'climb', value: '+120' });
  });
  it('Grössen und Namen', () => {
    expect(shareSize('route', 'story')).toEqual({ width: 1080, height: 1920 });
    expect(shareSize('sticker', 'story')).toEqual({ width: 1080, height: 1080 });
    expect(joinNames(['Yam'], 'und')).toBe('Yam');
    expect(joinNames(['Yam', 'Malu', 'Nala'], 'und')).toBe('Yam, Malu und Nala');
  });
});

describe('Verlauf: gelöschte Läufe', () => {
  const run = (id: string, source: 'local' | 'remote', startedAt: string): ZughundSummary =>
    ({ id, source, startedAt, discipline: 'canicross', dogMode: 'pull', dogIds: [], distanceM: 0, durationS: 0, checks: [] });
  it('blendet die Serverkopie eines hier gelöschten Laufs bis zum Sync aus', () => {
    const list = mergeRuns([run('a', 'local', '2026-12-05')], [run('a', 'remote', '2026-12-05'), run('b', 'remote', '2026-12-04'), run('c', 'remote', '2026-12-06')], ['b']);
    expect(list.map(r => `${r.id}:${r.source}`)).toEqual(['c:remote', 'a:local']);
  });
});

describe('Teilen: Karte im Hintergrund', () => {
  const b = { north: 47.001, south: 46.999, east: 8.004, west: 7.999 };
  it('legt Punkte nach Web-Mercator genau auf das Kartenbild', () => {
    const p = mercatorProjector(b, 1080, 1920);
    expect(p(47.001, 7.999)).toEqual({ x: 0, y: 0 });
    expect(p(46.999, 8.004)).toEqual({ x: 1080, y: 1920 });
    const mid = p(47, 8.0015);
    expect(mid.x).toBeCloseTo(540, 0);
    expect(Math.abs(mid.y - 960)).toBeLessThan(2);
  });
  it('liest die Grenzen von react-native-maps und verwirft Unsinn', () => {
    expect(boundsFromMap({ northEast: { latitude: 47.001, longitude: 8.004 }, southWest: { latitude: 46.999, longitude: 7.999 } })).toEqual(b);
    expect(boundsFromMap({ northEast: { latitude: 46, longitude: 8 }, southWest: { latitude: 47, longitude: 7 } })).toBeNull();
    expect(boundsFromMap(null)).toBeNull();
  });
  it('mit Projektion liegt die Route auf der Karte statt im Rechteck, Heimzone bleibt weg', () => {
    const wide = { north: 47.002, south: 46.998, east: 8.004, west: 7.996 };
    const r = shareRoute(route, [zone], box, true, mercatorProjector(wide, 1080, 1080));
    expect(r.lines.length).toBeGreaterThan(0);
    expect(r.start).toBeNull();
    const xs = r.lines.flatMap(l => l.points.split(' ').map(q => Number(q.split(',')[0])));
    expect(Math.min(...xs)).toBeGreaterThan(540);   // Heimzone (Osten ab 8.0) fehlt, Rest rechts der Mitte
  });
  it('deckt jede Heimzone im Bild mit Sicherheitsrand zu, Zonen ausserhalb nicht', () => {
    const p = mercatorProjector(b, 1080, 1920);
    const fog = homeZoneFog([zone, { id: 'far', lat: 48, lng: 9, radiusM: 200 }], p, 1080, 1920);
    expect(fog).toHaveLength(1);
    // 50 m sind hier ~427 px Höhe je 100 m → Radius ≈ 213 px × 1,6.
    expect(fog[0].r).toBeGreaterThan(300);
    expect(fog[0].x).toBeCloseTo(p(47, 8).x, 0);
  });
  it('legt den Kartenausschnitt nur auf die gezeigten Routenteile', () => {
    const c = mapFitCoords(route, [zone]);
    expect(c.length).toBeLessThan(route.length);
    expect(c.every(q => Math.abs(q.longitude - 8) * 76_000 > 50)).toBe(true);
    expect(mapFitCoords(route, null)).toEqual([]);
  });
  it('rechnet den Kartenrand aus dem Feld der Vorlage', () => {
    expect(mapEdgePadding({ x: 90, y: 240, w: 900, h: 900 }, 1080, 1920, 300, 533)).toEqual({ top: 67, left: 25, right: 25, bottom: 217 });
  });
});

describe('fitBounds: Ausschnitt selbst berechnen', () => {
  const box = { x: 90, y: 240, w: 900, h: 900 };
  const coords = [{ latitude: 47.3700, longitude: 8.5400 }, { latitude: 47.3790, longitude: 8.5500 }];
  it('Route liegt genau im Feld, Bild hat das Seitenverhältnis W × H', () => {
    const f = fitBounds(coords, box, 1080, 1920)!;
    const p = mercatorProjector(f.bounds, 1080, 1920);
    const a = p(coords[0].latitude, coords[0].longitude), b = p(coords[1].latitude, coords[1].longitude);
    for (const q of [a, b]) {
      expect(q.x).toBeGreaterThanOrEqual(box.x - 1); expect(q.x).toBeLessThanOrEqual(box.x + box.w + 1);
      expect(q.y).toBeGreaterThanOrEqual(box.y - 1); expect(q.y).toBeLessThanOrEqual(box.y + box.h + 1);
    }
    // Die längere Seite füllt das Feld (eng gezoomt).
    expect(Math.max(Math.abs(b.x - a.x) / box.w, Math.abs(b.y - a.y) / box.h)).toBeGreaterThan(0.99);
    expect(f.region.latitudeDelta).toBeCloseTo(f.bounds.north - f.bounds.south, 10);
    expect(f.region.latitude).toBeCloseTo((f.bounds.north + f.bounds.south) / 2, 10);
  });
  it('sehr kurze Route: mindestens 250 m im Feld', () => {
    const f = fitBounds([{ latitude: 47.37, longitude: 8.54 }, { latitude: 47.37001, longitude: 8.54001 }], box, 1080, 1920)!;
    const widthM = (f.bounds.east - f.bounds.west) * 111_320 * Math.cos((47.37 * Math.PI) / 180) * (box.w / 1080);
    expect(widthM).toBeGreaterThan(240);
  });
  it('ohne Punkte oder ohne Feld: null', () => {
    expect(fitBounds([], box, 1080, 1920)).toBeNull();
    expect(fitBounds(coords, { x: 0, y: 0, w: 0, h: 0 }, 1080, 1920)).toBeNull();
  });
});

describe('exportPlan: geteiltes Bild hat genau W × H Pixel', () => {
  // Nachbildung von react-native-svg: iOS-Leinwand = Grösse in Punkten × Faktor, Android = Pixel;
  // gezeichnet wird in der Grösse der Ansicht (Punkte × Faktor).
  it.each([['ios', 3], ['ios', 2], ['android', 2.625], ['android', 3.5]] as const)('%s, Faktor %s', (os, ratio) => {
    for (const [W, H] of [[1080, 1920], [1080, 1080]]) {
      const p = exportPlan(W, H, os, ratio);
      const canvasPx = os === 'ios' ? { w: p.dataUrlSize.width * ratio, h: p.dataUrlSize.height * ratio } : { w: p.dataUrlSize.width, h: p.dataUrlSize.height };
      const drawnPx = { w: p.viewWidth * ratio, h: p.viewWidth * (H / W) * ratio };
      expect(canvasPx.w).toBeCloseTo(W, 0); expect(canvasPx.h).toBeCloseTo(H, 0);
      expect(drawnPx.w).toBeCloseTo(canvasPx.w, 0); expect(drawnPx.h).toBeCloseTo(canvasPx.h, 0);
    }
  });
});
