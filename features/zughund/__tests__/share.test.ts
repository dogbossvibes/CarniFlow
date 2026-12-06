import { joinNames, outsideHomeZones, shareRoute, shareSize, shareStats, EMPTY_ROUTE } from '../share/model';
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
    ({ id, source, startedAt, discipline: 'canicross', dogIds: [], distanceM: 0, durationS: 0, checks: [] });
  it('blendet die Serverkopie eines hier gelöschten Laufs bis zum Sync aus', () => {
    const list = mergeRuns([run('a', 'local', '2026-12-05')], [run('a', 'remote', '2026-12-05'), run('b', 'remote', '2026-12-04'), run('c', 'remote', '2026-12-06')], ['b']);
    expect(list.map(r => `${r.id}:${r.source}`)).toEqual(['c:remote', 'a:local']);
  });
});
