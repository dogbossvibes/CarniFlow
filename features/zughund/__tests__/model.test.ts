import { getDiscipline } from '@/constants/disciplines';
import { ALLE_SPARTEN } from '@/constants/sparten';
import {
  checkIssues, compactRoute, distanceM, dogLoad, emptyCheck, fastestSplit, heatLevel, isZughundSession, judgeFix,
  needsHealthEntry, paceSecPerKm, parseZughundData, routeStats, showsSpeed, speedKmh, ZUGHUND_CATEGORY,
  announceStepKm, asksPads, asksTechnique, GEAR_BY_DISCIPLINE, gearLabelKey, keepAllowed, liveMode, maxSpeedKmh, pauseStats,
  displayElevationGain, elevationGain, restSplit,
  PULL_DISCIPLINES, PULL_GEAR, PULL_SURFACES, SURFACES_BY_DISCIPLINE,
  allowsFree, discLabelKey, DOG_MODES, gearOffered, isFree, PULL_HARNESSES,
  type Fix, type ZughundData,
} from '../model';

// Gerade Strecke nach Norden: 1° Breite ≈ 111 195 m.
const M_PER_DEG = 111_195;
function line(meters: number, stepM: number, secPerStep: number, alt?: (i: number) => number | null): Fix[] {
  const n = Math.floor(meters / stepM);
  return Array.from({ length: n + 1 }, (_, i) => ({
    lat: 47 + (i * stepM) / M_PER_DEG, lng: 8, t: 1_000_000 + i * secPerStep * 1000, accuracy: 5, altitude: alt ? alt(i) : null,
  }));
}

const valid: ZughundData = {
  version: 1, discipline: 'canicross', dogIds: ['d1'], gear: ['xback'], surfaces: ['forest'],
  heat: { tempC: 4, humidity: 82, level: 'good' }, distanceM: 5000, durationS: 1591, movingS: 1500,
  elevationGainM: 46, splitsS: [331, 315, 291, 320, 334], route: [[47, 8, 0, 400], [47.001, 8, 20, 402]],
  checks: [{ ...emptyCheck('d1'), paws: 'red' }],
  technique: null, maxSpeedKmh: null, dogMode: 'pull', pauseCount: null, pauseS: null,
};

describe('Sparte Zughundesport', () => {
  it('ist eine eigene Sparte mit dem Label aus «Meine Sparten»', () => {
    const d = getDiscipline('zughund')!;
    expect(d.label).toBe(ZUGHUND_CATEGORY);
    expect(ALLE_SPARTEN.some(s => s.label === d.label)).toBe(true);
    expect(d.exercises).toEqual(expect.arrayContaining(['Canicross', 'Bikejöring']));
    expect(d.exercises[d.exercises.length - 1]).toBe('Eigene Übung');
  });
  it('erkennt nur den eigenen Sitzungstyp', () => {
    expect(isZughundSession({ type: 'zughund' })).toBe(true);
    expect(isZughundSession({ type: 'track' })).toBe(false);
    expect(isZughundSession({ type: 'mantrail' })).toBe(false);
    expect(isZughundSession(null)).toBe(false);
  });
});

describe('parseZughundData', () => {
  it('liest einen gültigen Stand unverändert', () => {
    expect(parseZughundData(JSON.parse(JSON.stringify(valid)))).toEqual(valid);
  });
  it('lehnt fremde Versionen und fehlende Disziplin ab', () => {
    expect(parseZughundData({ ...valid, version: 2 })).toBeNull();
    expect(parseZughundData({ ...valid, discipline: 'rennen' })).toBeNull();
    expect(parseZughundData(null)).toBeNull();
    expect(parseZughundData('x')).toBeNull();
  });
  it('wirft unbekannte Werte weg statt zu scheitern', () => {
    const d = parseZughundData({ ...valid, gear: ['xback', 'rakete', 'xback'], surfaces: 'wald', route: [[47, 8, 0], ['a'], [99, 8, 1]],
      checks: [{ dogId: 'd1', paws: 'blau', healthConditionId: '' }, { paws: 'ok' }], splitsS: [300, -1, 'x'], dogIds: ['a', 'a', 'b', 'c', 'd', 'e'] })!;
    expect(d.gear).toEqual(['xback']);
    expect(d.surfaces).toEqual([]);
    expect(d.route).toEqual([[47, 8, 0, null]]);
    expect(d.checks).toEqual([emptyCheck('d1')]);
    expect(d.splitsS).toEqual([300]);
    expect(d.dogIds).toEqual(['a', 'b', 'c', 'd']);
  });
});

describe('Hitzeampel (IFSS-Richtwerte)', () => {
  it('Canicross: gut unter 18 °C, Vorsicht bis unter 25 °C, danach zu warm', () => {
    expect(heatLevel(17.9, 50, 'canicross')).toBe('good');
    expect(heatLevel(18, 50, 'canicross')).toBe('caution');
    expect(heatLevel(25, 50, 'canicross')).toBe('hot');
  });
  it('übrige Disziplinen: gut unter 16 °C, ab 22 °C zu warm', () => {
    expect(heatLevel(15, 50, 'bikejoring')).toBe('good');
    expect(heatLevel(16, 50, 'scooter')).toBe('caution');
    expect(heatLevel(22, 50, 'bikejoring')).toBe('hot');
  });
  it('schwüle Luft macht eine Stufe strenger, aber nicht bei Kälte', () => {
    expect(heatLevel(12, 90, 'bikejoring')).toBe('caution');
    expect(heatLevel(17, 90, 'bikejoring')).toBe('hot');
    expect(heatLevel(4, 95, 'canicross')).toBe('good');
  });
  it('ohne Temperatur keine Aussage', () => {
    expect(heatLevel(null, 50, 'canicross')).toBeNull();
    expect(heatLevel(Number.NaN, 50, 'canicross')).toBeNull();
  });
});

describe('judgeFix', () => {
  const a: Fix = { lat: 47, lng: 8, t: 1000, accuracy: 5, altitude: null };
  it('nimmt den ersten guten Punkt an', () => expect(judgeFix(null, a)).toBe('accept'));
  it('verwirft ungenaue, doppelte, ungültige und unmögliche Punkte', () => {
    expect(judgeFix(null, { ...a, accuracy: 80 })).toBe('inaccurate');
    expect(judgeFix(a, { ...a, t: 1200 })).toBe('duplicate');
    expect(judgeFix(null, { ...a, lat: 0, lng: 0 })).toBe('invalid');
    // 500 m in 2 s = 900 km/h
    expect(judgeFix(a, { ...a, lat: 47 + 500 / M_PER_DEG, t: 3000 })).toBe('jump');
  });
  it('lässt Bikejöring-Tempo zu (35 km/h)', () => {
    const d = (35 / 3.6) * 2;   // 2 s
    expect(judgeFix(a, { ...a, lat: 47 + d / M_PER_DEG, t: 3000 })).toBe('accept');
  });
});

describe('routeStats', () => {
  it('misst Strecke, Splits pro km und Bewegungszeit', () => {
    // 3 km, alle 10 m ein Punkt, 3 s pro 10 m → 300 s pro km
    const s = routeStats(line(3010, 10, 3));
    expect(s.distanceM).toBeGreaterThan(2990);
    expect(s.distanceM).toBeLessThan(3020);
    expect(s.splitsS).toHaveLength(3);
    for (const x of s.splitsS) expect(Math.abs(x - 300)).toBeLessThanOrEqual(2);
    expect(Math.abs(s.movingS - 903)).toBeLessThanOrEqual(5);
    expect(s.elevationGainM).toBeNull();
  });
  it('zieht Pausen von der Dauer ab und zählt Höhenmeter mit Rauschfilter', () => {
    const alt = (i: number) => 400 + i * 0.5 + (i % 2 ? 1 : 0);   // steigt 0.5 m je Punkt, Rauschen 1 m
    const s = routeStats(line(1000, 10, 3, alt), 60);
    expect(s.durationS).toBe(300 - 60);
    // Geglättet: an den Enden geht je ein halbes Fenster verloren, Rauschen zählt nicht.
    expect(s.elevationGainM).toBeGreaterThanOrEqual(40);
    expect(s.elevationGainM).toBeLessThanOrEqual(51);
  });
  it('zählt springende GPS-Höhe auf flacher Strecke nicht als Anstieg (Lauf 09.12.: +682 auf 1,78 km)', () => {
    let seed = 7;
    const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    const noisy = line(1780, 4, 1, () => 450 + (rnd() - 0.5) * 24);   // ±12 m Rauschen, jede Sekunde
    const s = routeStats(noisy);
    expect(s.elevationGainM).toBeLessThanOrEqual(10);
  });
  it('erkennt einen echten Anstieg trotz Rauschen', () => {
    let seed = 3;
    const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    const climb = line(3000, 5, 1, i => 400 + i * 0.1 + (rnd() - 0.5) * 16);   // 60 m hoch über 600 s
    const g = elevationGain(climb)!;
    expect(g).toBeGreaterThanOrEqual(50);
    expect(g).toBeLessThanOrEqual(66);
  });
  it('elevationGain: ohne Höhen null, ein Punkt 0', () => {
    expect(elevationGain([{ t: 0, altitude: null }])).toBeNull();
    expect(elevationGain([{ t: 0, altitude: 400 }])).toBe(0);
  });
  it('Anzeige rechnet Höhenmeter aus der gespeicherten Route neu, ohne Höhen bleibt der gespeicherte Wert', () => {
    const flat = Array.from({ length: 400 }, (_, i) => [47 + i * 1e-5, 8, i, 450 + (i % 2 ? 9 : -9)] as [number, number, number, number]);
    expect(displayElevationGain({ route: flat, elevationGainM: 682 })).toBeLessThanOrEqual(5);
    expect(displayElevationGain({ route: [[47, 8, 0, null], [47.001, 8, 20, null]], elevationGainM: 12 })).toBe(12);
    expect(displayElevationGain({ route: [], elevationGainM: null })).toBeNull();
  });
  it('restSplit: Reststück nach dem letzten vollen km', () => {
    const route: [number, number, number, number | null][] = [[47, 8, 0, null], [47.01, 8, 487, null]];
    expect(restSplit({ route, distanceM: 1780, splitsS: [196] })).toEqual({ m: 780, s: 291 });
    expect(restSplit({ route, distanceM: 1030, splitsS: [196] })).toBeNull();
    expect(restSplit({ route: [], distanceM: 1780, splitsS: [196] })).toBeNull();
  });
  it('ohne Punkte nichts', () => {
    expect(routeStats([])).toEqual({ distanceM: 0, durationS: 0, movingS: 0, elevationGainM: null, splitsS: [] });
  });
});

describe('Tempo und Anzeige', () => {
  it('rechnet min/km und km/h', () => {
    expect(paceSecPerKm(5000, 1500)).toBe(300);
    expect(speedKmh(10000, 1800)).toBe(20);
    expect(paceSecPerKm(10, 100)).toBeNull();
  });
  it('Rad und Scooter zeigen km/h, Läufe min/km', () => {
    expect(showsSpeed('bikejoring')).toBe(true);
    expect(showsSpeed('scooter')).toBe(true);
    expect(showsSpeed('canicross')).toBe(false);
  });
  it('findet den schnellsten Kilometer', () => {
    expect(fastestSplit([331, 315, 291, 320])).toBe(2);
    expect(fastestSplit([])).toBeNull();
  });
});

describe('compactRoute', () => {
  it('behält Start und Ende, dünnt dichte Punkte aus und rundet', () => {
    const pts = line(100, 1, 1);
    const r = compactRoute(pts, 5);
    expect(r[0]).toEqual([47, 8, 0, null]);
    expect(r[r.length - 1][2]).toBe(100);
    expect(r.length).toBeLessThanOrEqual(22);
  });
  it('hält die Obergrenze ein', () => {
    expect(compactRoute(line(20000, 5, 1), 5, 100)).toHaveLength(100);
  });
  it('Abstand bleibt plausibel', () => {
    const r = compactRoute(line(1000, 10, 3));
    expect(distanceM({ lat: r[0][0], lng: r[0][1] }, { lat: r[r.length - 1][0], lng: r[r.length - 1][1] })).toBeGreaterThan(990);
  });
});

describe('dogLoad', () => {
  const now = Date.parse('2026-12-04T17:00:00Z');
  const day = 86_400_000;
  const at = (daysAgo: number, km: number, dogIds = ['d1']) => ({ dogIds, startedAt: new Date(now - daysAgo * day).toISOString(), distanceM: km * 1000 });
  it('ohne Vorwochen kein Vergleich', () => {
    expect(dogLoad([at(1, 5)], 'd1', now)).toEqual({ weekKm: 5, avgKm: null, changePct: null, level: 'ok' });
    expect(dogLoad([], 'd1', now).level).toBe('none');
  });
  it('im grünen Bereich bei leichtem Anstieg', () => {
    const runs = [at(1, 7), at(3, 7.8), at(8, 13), at(15, 13), at(22, 13), at(29, 12.6)];
    const l = dogLoad(runs, 'd1', now);
    expect(l.weekKm).toBe(14.8);
    expect(l.avgKm).toBe(12.9);
    expect(l.changePct).toBe(15);
    expect(l.level).toBe('ok');
  });
  it('Hinweis bei deutlich mehr als sonst', () => {
    const l = dogLoad([at(1, 10), at(2, 10), at(10, 10), at(20, 10)], 'd1', now);
    expect(l.level).toBe('high');
  });
  it('zählt nur Läufe dieses Hundes', () => {
    expect(dogLoad([at(1, 10, ['d2'])], 'd1', now).weekKm).toBe(0);
  });
});

describe('Hundecheck', () => {
  it('Pfoten und Lahmheit gehören in die Gesundheitsakte, Atmung allein nicht', () => {
    expect(checkIssues({ ...emptyCheck('d'), paws: 'red', gait: 'lame', breath: 'fast' })).toEqual(['pawsRed', 'lame']);
    expect(checkIssues({ ...emptyCheck('d'), breath: 'fast' })).toEqual([]);
  });
  it('nach dem Übernehmen nicht nochmals', () => {
    expect(needsHealthEntry({ ...emptyCheck('d'), paws: 'injured' })).toBe(true);
    expect(needsHealthEntry({ ...emptyCheck('d'), paws: 'injured', healthConditionId: 'x' })).toBe(false);
  });
});

describe('Abzeichen «Im Geschirr» und Verlauf', () => {
  /* eslint-disable @typescript-eslint/no-require-imports */
  const { sessionToFeedItem } = require('@/services/trainingFeed');
  const { activityFromFeedItem, computeBadges } = require('@/features/badges/model');
  /* eslint-enable @typescript-eslint/no-require-imports */
  const session = (over: Record<string, unknown>) => ({
    id: 's1', owner_id: 'u', dog_id: 'd1', category: 'Zughundesport', title: 'Canicross', session_date: '2026-12-04',
    created_at: '2026-12-04T10:00:00Z', rating: null, notes: null, duration_minutes: null, ...over,
  });
  it('Zughund-Sitzung trägt Typ und Strecke, andere Sitzungen nicht', () => {
    expect(sessionToFeedItem(session({ type: 'zughund', distance_meters: 5000 }))).toMatchObject({ sessionType: 'zughund', distance_meters: 5000 });
    const mantrail = sessionToFeedItem(session({ type: 'mantrail', category: 'Mantrailing', distance_meters: 900 }));
    expect(mantrail.sessionType).toBeUndefined();
    expect(mantrail.distance_meters).toBeUndefined();
  });
  it('zählt Zughund-Kilometer, aber nie als Fährtenkilometer', () => {
    const acts = [
      activityFromFeedItem(sessionToFeedItem(session({ type: 'zughund', distance_meters: 20000 }))),
      activityFromFeedItem(sessionToFeedItem(session({ id: 's2', type: 'zughund', distance_meters: 6000, session_date: '2026-12-05' }))),
    ];
    const b = computeBadges(acts, []);
    const pull = b.badges.find((x: { def: { id: string } }) => x.def.id === 'pullKm');
    const track = b.badges.find((x: { def: { id: string } }) => x.def.id === 'trackKm');
    expect(pull.value).toBe(26);
    expect(pull.tier).toBe(1);
    expect(track.value).toBe(0);
  });
});

describe('je Sportart', () => {
  it('bietet passendes Material und passenden Untergrund an, alles aus den bekannten Listen', () => {
    expect(GEAR_BY_DISCIPLINE.canicross).toContain('waistbelt');
    expect(GEAR_BY_DISCIPLINE.bikejoring).toEqual(expect.arrayContaining(['antenna', 'helmet']));
    expect(GEAR_BY_DISCIPLINE.bikejoring).not.toContain('waistbelt');
    expect(GEAR_BY_DISCIPLINE.skijoring).toContain('skijorBelt');
    expect(GEAR_BY_DISCIPLINE.dogtrekking).toEqual(expect.arrayContaining(['trekHarness', 'dogPack']));
    expect(SURFACES_BY_DISCIPLINE.skijoring).toEqual(['loipe', 'piste', 'snowpath']);
    expect(SURFACES_BY_DISCIPLINE.dogtrekking).toContain('mountain');
    for (const d of PULL_DISCIPLINES) {
      for (const g of GEAR_BY_DISCIPLINE[d]) expect(PULL_GEAR).toContain(g);
      for (const x of SURFACES_BY_DISCIPLINE[d]) expect(PULL_SURFACES).toContain(x);
    }
  });
  it('behält beim Wechsel nur, was die neue Sportart anbietet', () => {
    expect(keepAllowed(['xback', 'waistbelt', 'bungee'], GEAR_BY_DISCIPLINE.bikejoring)).toEqual(['xback', 'bungee']);
    expect(keepAllowed(['forest', 'snow'], SURFACES_BY_DISCIPLINE.skijoring)).toEqual([]);
  });
  it('Antenne heisst beim Scooter anders', () => {
    expect(gearLabelKey('antenna', 'bikejoring')).toBe('gear.antenna');
    expect(gearLabelKey('antenna', 'scooter')).toBe('gear.antennaScooter');
    expect(gearLabelKey('xback', 'scooter')).toBe('gear.xback');
  });
  it('Anzeige, Ansage und Zusatzfragen', () => {
    expect(PULL_DISCIPLINES.map(liveMode)).toEqual(['pace', 'speed', 'speed', 'speed', 'trek']);
    expect(showsSpeed('skijoring')).toBe(true);
    expect(showsSpeed('canicross')).toBe(false);
    expect(announceStepKm('dogtrekking')).toBe(5);
    expect(announceStepKm('canicross')).toBe(1);
    expect(PULL_DISCIPLINES.filter(asksTechnique)).toEqual(['skijoring']);
    expect(PULL_DISCIPLINES.filter(asksPads)).toEqual(['dogtrekking']);
  });
  it('ältere Läufe ohne neue Felder bleiben lesbar', () => {
    const { technique: _t, maxSpeedKmh: _m, pauseCount: _p, pauseS: _s, dogMode: _d, ...old } = valid;
    const checks = old.checks.map(({ pads: _x, ...c }) => c);
    const parsed = parseZughundData({ ...old, checks })!;
    expect(parsed.technique).toBeNull();
    expect(parsed.maxSpeedKmh).toBeNull();
    expect(parsed.pauseCount).toBeNull();
    expect(parsed.dogMode).toBe('pull');
    expect(parsed.checks[0].pads).toBeNull();
    expect(parsed.checks[0].paws).toBe('red');
  });
  it('liest Technik, Höchsttempo, Pausen und Ballen', () => {
    const parsed = parseZughundData({ ...valid, discipline: 'skijoring', technique: 'skating', maxSpeedKmh: 24.5, pauseCount: 2, pauseS: 300,
      checks: [{ ...emptyCheck('d1'), pads: 'worn' }] })!;
    expect(parsed).toMatchObject({ technique: 'skating', maxSpeedKmh: 24.5, pauseCount: 2, pauseS: 300 });
    expect(parsed.checks[0].pads).toBe('worn');
    expect(parseZughundData({ ...valid, technique: 'telemark', maxSpeedKmh: 400 })).toMatchObject({ technique: null, maxSpeedKmh: null });
  });
});

describe('Höchsttempo', () => {
  it('mittelt über mindestens 10 s, ein einzelner Zacken zählt nicht', () => {
    // 20 km/h ≈ 5,56 m/s: 5 m pro Sekunde ≈ 18 km/h
    const pts = line(1000, 5, 1);
    expect(maxSpeedKmh(pts)).toBeCloseTo(18, 0);
    // ein 3-s-Sprint mit 15 m/s (54 km/h) mitten drin
    const spike = pts.map((p, i) => (i > 100 ? { ...p, lat: p.lat + (30 / M_PER_DEG) } : p));
    const v = maxSpeedKmh(spike)!;
    expect(v).toBeLessThan(30);
    expect(v).toBeGreaterThan(18);
  });
  it('ohne genug Zeit kein Wert', () => {
    expect(maxSpeedKmh(line(30, 5, 1))).toBeNull();
    expect(maxSpeedKmh([])).toBeNull();
  });
});

describe('Pausen', () => {
  it('zählt Halte ab 2 Minuten, nicht kurze Stopps und nicht den Schluss', () => {
    const go = (from: Fix, meters: number, t0: number): Fix[] => Array.from({ length: meters / 5 }, (_, i) => ({
      ...from, lat: from.lat + ((i + 1) * 5) / M_PER_DEG, t: t0 + (i + 1) * 2000,
    }));
    const stand = (at: Fix, seconds: number): Fix[] => Array.from({ length: seconds / 5 }, (_, i) => ({
      ...at, lat: at.lat + ((i % 2) * 3) / M_PER_DEG, t: at.t + (i + 1) * 5000,   // GPS-Rauschen 3 m
    }));
    let pts: Fix[] = [{ lat: 47, lng: 8, t: 1_000_000, accuracy: 5, altitude: null }];
    const add = (x: Fix[]) => { pts = pts.concat(x); };
    add(go(pts[pts.length - 1], 500, pts[pts.length - 1].t));
    add(stand(pts[pts.length - 1], 180));                      // Pause 3 min
    add(go(pts[pts.length - 1], 500, pts[pts.length - 1].t));
    add(stand(pts[pts.length - 1], 60));                       // kurzer Stopp
    add(go(pts[pts.length - 1], 500, pts[pts.length - 1].t));
    const last = pts[pts.length - 1];
    pts.push({ ...last, t: last.t + 600_000 });                // Pause-Knopf 10 min, dann weiter
    add(go(pts[pts.length - 1], 500, pts[pts.length - 1].t));
    add(stand(pts[pts.length - 1], 300));                      // Ziel
    const p = pauseStats(pts);
    expect(p.count).toBe(2);
    expect(p.totalS).toBeGreaterThanOrEqual(180 + 600 - 5);
    expect(p.totalS).toBeLessThan(180 + 600 + 20);
  });
  it('kurze Aufnahme: keine Pausen', () => {
    expect(pauseStats([])).toEqual({ count: 0, totalS: 0 });
  });
});

describe('Ballen und Krallen', () => {
  it('abgerieben oder eingerissen gehört in die Gesundheitsakte', () => {
    expect(checkIssues({ ...emptyCheck('d'), pads: 'worn' })).toEqual(['padsWorn']);
    expect(checkIssues({ ...emptyCheck('d'), pads: 'torn', paws: 'red' })).toEqual(['pawsRed', 'padsTorn']);
    expect(checkIssues({ ...emptyCheck('d'), pads: 'ok' })).toEqual([]);
  });
});

describe('Hund läuft frei mit und Geschirre', () => {
  it('Wahl nur bei Canicross und Bikejöring; frei zählt nur dort', () => {
    expect(PULL_DISCIPLINES.filter(allowsFree)).toEqual(['canicross', 'bikejoring']);
    expect(isFree('canicross', 'free')).toBe(true);
    expect(isFree('scooter', 'free')).toBe(false);
    expect(isFree('bikejoring', 'pull')).toBe(false);
  });
  it('Titel: «Joggen/Velo mit Hund» nur im freien Modus', () => {
    expect(discLabelKey('canicross', 'free')).toBe('disc.free.canicross');
    expect(discLabelKey('bikejoring', 'free')).toBe('disc.free.bikejoring');
    expect(discLabelKey('scooter', 'free')).toBe('disc.scooter');
    expect(discLabelKey('canicross', 'pull')).toBe('disc.canicross');
    expect(discLabelKey('canicross', undefined)).toBe('disc.canicross');
  });
  it('Angebot: Zug = vier Zuggeschirre + Material, frei = Mitlauf-Art ohne Zuggeschirr', () => {
    expect(gearOffered('canicross', 'pull')).toEqual(expect.arrayContaining(['xback', 'hback', 'vback', 'shortHarness', 'waistbelt']));
    const free = gearOffered('canicross', 'free');
    expect(free).toEqual(expect.arrayContaining(['offLeash', 'handLeash', 'beltLeash', 'booties']));
    expect(free.some(g => (PULL_HARNESSES as readonly string[]).includes(g))).toBe(false);
    expect(gearOffered('bikejoring', 'free')).toEqual(expect.arrayContaining(['bikeSpacer', 'helmet']));
    expect(gearOffered('bikejoring', 'free')).not.toContain('beltLeash');
    // Dogtrekking: nur das eigene Geschirr, kein Modus.
    expect(gearOffered('dogtrekking', 'free')).toEqual(GEAR_BY_DISCIPLINE.dogtrekking);
  });
  it('alle angebotenen Teile sind gültig und haben einen Text', () => {
    for (const d of PULL_DISCIPLINES) for (const mode of DOG_MODES) {
      for (const g of gearOffered(d, mode)) expect(PULL_GEAR).toContain(g);
    }
  });
  it('dogMode: unbekannt oder fehlend → pull (alte Läufe)', () => {
    const base = { version: 1, discipline: 'canicross', dogIds: [] };
    expect(parseZughundData({ ...base, dogMode: 'free' })?.dogMode).toBe('free');
    expect(parseZughundData({ ...base, dogMode: 'flying' })?.dogMode).toBe('pull');
  });
});
