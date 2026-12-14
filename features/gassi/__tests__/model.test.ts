import {
  clampGoal, countMarks, currentStreak, dailyAmounts, defaultGoal, formatAmount, formatClock, formatKm, formatMinutes,
  ingestWalkFixes, isGassiSessionType, judgeWalkFix, longestStreak, marksForStorage, parseGassiData, parseGoal,
  resolveGoal, routeForStorage, walkAmount, walkBadgeStats, walkDistanceM, walkDurationS, weekProgress, weekStartMs,
  type Fix, type WalkLite,
} from '../model';
import type { HomeZone } from '@/features/home-zone/zones';

const LAT = 47.37, LNG = 8.54;
const M_LAT = 1 / 111_320;
/** Punkt `north` Meter nördlich von LAT/LNG, Zeit in Sekunden. */
const at = (north: number, sec: number, accuracy: number | null = 5): Fix => ({ lat: LAT + north * M_LAT, lng: LNG, t: 1_000_000 + sec * 1000, accuracy });
/** Gerade Strecke nach Norden: alle 3 s 4 m (≈ 4,8 km/h). */
const line = (from: number, n: number, t0 = 0) => Array.from({ length: n }, (_, i) => at(from + i * 4, t0 + i * 3));

describe('Gassi: Sitzungstyp', () => {
  it('nur «gassi» ist ein Spaziergang', () => {
    expect(isGassiSessionType('gassi')).toBe(true);
    for (const t of ['track', 'zughund', 'mantrail', null, undefined, 'Gassi']) expect(isGassiSessionType(t)).toBe(false);
  });
});

describe('Gassi: GPS-Filter für Gehtempo', () => {
  it('nimmt normale Punkte, verwirft ungenaue, doppelte und Sprünge', () => {
    expect(judgeWalkFix(null, at(0, 0))).toBe('accept');
    expect(judgeWalkFix(null, at(0, 0, 80))).toBe('inaccurate');
    expect(judgeWalkFix(at(0, 0), at(1, 0.5))).toBe('duplicate');
    expect(judgeWalkFix(at(0, 0), at(4, 3))).toBe('accept');
    expect(judgeWalkFix(at(0, 0), at(200, 3))).toBe('jump');          // 240 km/h
    expect(judgeWalkFix(null, { lat: 0, lng: 0, t: 1, accuracy: 5 })).toBe('invalid');
    expect(judgeWalkFix(null, { lat: NaN, lng: 8, t: 1, accuracy: 5 })).toBe('invalid');
  });

  it('ein einzelner Ausreisser bleibt draussen, die Aufnahme läuft danach normal weiter', () => {
    const fixes = [...line(0, 5), at(500, 15), ...line(20, 5, 18)];
    const r = ingestWalkFixes([], [], fixes, 1000);
    expect(r.points).toHaveLength(10);
    expect(r.points.some(p => p.lat > LAT + 400 * M_LAT)).toBe(false);
  });

  it('nach einem Funkloch mit neuer Position bleibt die Aufnahme nicht für immer stehen', () => {
    const before = line(0, 3);
    const after = line(800, 4, 12);                         // 800 m weiter, zusammenpassende Punkte über 9 s
    const r = ingestWalkFixes(before, [], after, 1000);
    expect(r.points.length).toBe(7);
    expect(r.candidates).toHaveLength(0);
  });

  it('hält die Höchstzahl an Punkten ein', () => {
    expect(ingestWalkFixes([], [], line(0, 50), 10).points).toHaveLength(10);
  });
});

describe('Gassi: Strecke und Dauer', () => {
  it('zählt die Strecke, aber keine Lücken über 2 Minuten', () => {
    expect(walkDistanceM(line(0, 11))).toBe(40);
    const gap = [...line(0, 3), ...line(100, 3, 300)];      // 5 Minuten Lücke dazwischen
    expect(walkDistanceM(gap)).toBe(16);
  });

  it('Dauer ohne Pausen, nie negativ', () => {
    expect(walkDurationS(0, 600_000, 60_000)).toBe(540);
    expect(walkDurationS(1000, 0, 0)).toBe(0);
  });
});

describe('Gassi: Datenschutz beim Speichern der Route', () => {
  const zone: HomeZone = { id: 'z', lat: LAT, lng: LNG, radiusM: 100 };
  const walk = line(0, 101);                                 // 0 … 400 m nach Norden, Start mitten in der Heimzone

  it('«Ohne Heimzone»: kein gespeicherter Punkt liegt in der Heimzone', () => {
    const r = routeForStorage(walk, walk[0].t, 'noHome', [zone]);
    expect(r.homeCut).toBe(true);
    const all = r.route.flat();
    expect(all.length).toBeGreaterThan(10);
    for (const [lat] of all) expect((lat - LAT) / M_LAT).toBeGreaterThan(100);
  });

  it('«Ganz» speichert auch die Punkte zu Hause, «Nur Zeit + km» gar keine', () => {
    const full = routeForStorage(walk, walk[0].t, 'full', [zone]);
    expect(full.homeCut).toBe(false);
    expect(full.route.flat()[0][0]).toBeCloseTo(LAT, 6);
    expect(routeForStorage(walk, walk[0].t, 'none', [zone])).toEqual({ route: [], homeCut: false });
  });

  it('ohne festgelegte Heimzone wird die Route ganz gespeichert (und der Rückblick sagt das)', () => {
    const r = routeForStorage(walk, walk[0].t, 'noHome', []);
    expect(r.homeCut).toBe(false);
    expect(r.route.flat()[0][0]).toBeCloseTo(LAT, 6);
    expect(r.route.flat().length).toBeGreaterThan(30);
  });

  it('eine Verbindungslinie quer durch die Heimzone wird getrennt, nicht gezeichnet', () => {
    const across = [at(-200, 0), at(-150, 30), at(150, 60), at(200, 90)];   // Sprung von Süd nach Nord über das Zuhause
    const r = routeForStorage(across, across[0].t, 'noHome', [zone], 1);
    expect(r.homeCut).toBe(true);
    expect(r.route).toHaveLength(2);
  });

  it('Pipi/Kot: Ort nur ausserhalb der Heimzone und nur, wenn die Route gespeichert wird', () => {
    const marks = [
      { kind: 'pee' as const, t: 10, lat: LAT, lng: LNG },
      { kind: 'poo' as const, t: 200, lat: LAT + 300 * M_LAT, lng: LNG },
    ];
    const noHome = marksForStorage(marks, 'noHome', [zone]);
    expect(noHome[0]).toMatchObject({ lat: null, lng: null });
    expect(noHome[1].lat).not.toBeNull();
    expect(marksForStorage(marks, 'none', [zone]).every(m => m.lat == null && m.lng == null)).toBe(true);
    expect(countMarks(noHome)).toEqual({ pee: 1, poo: 1 });
  });

  it('verändert die Aufnahme selbst nicht', () => {
    const copy = JSON.stringify(walk);
    routeForStorage(walk, walk[0].t, 'noHome', [zone]);
    expect(JSON.stringify(walk)).toBe(copy);
  });
});

describe('Gassi: robustes Lesen gespeicherter Spaziergänge', () => {
  it('liest gültige Angaben und ignoriert Unsinn', () => {
    const d = parseGassiData({
      version: 1, dogIds: ['a', 'b', 'a', 5], distanceM: 3120, durationS: 2460, tempC: 6, routeMode: 'noHome',
      route: [[[47.4, 8.5, 0], ['x', 1, 2]], 'kaputt'], homeCut: true, marks: [{ kind: 'pee', t: 10 }, { kind: 'xx', t: 1 }], note: '  weich ',
      zukunft: 'neues Feld',
    });
    expect(d).toMatchObject({ dogIds: ['a', 'b'], distanceM: 3120, durationS: 2460, homeCut: true, note: 'weich' });
    expect(d?.route).toEqual([[[47.4, 8.5, 0]]]);
    expect(d?.marks).toEqual([{ kind: 'pee', t: 10, lat: null, lng: null }]);
    expect(parseGassiData({ version: 2 })).toBeNull();
    expect(parseGassiData(null)).toBeNull();
  });
});

describe('Gassi: Wochenziel', () => {
  const NOW = new Date(2026, 11, 10, 18, 0).getTime();        // Donnerstag, 10.12.2026
  const mon = new Date(2026, 11, 7, 7, 0);
  const iso = (d: Date) => d.toISOString();
  const walkOn = (day: Date, min: number, km: number, dogIds = ['malu']): WalkLite => ({ id: `${day.getTime()}`, startedAt: iso(day), dogIds, distanceM: km * 1000, durationS: min * 60 });

  it('Woche beginnt am Montag 00:00 Ortszeit', () => {
    const ws = new Date(weekStartMs(NOW));
    expect([ws.getDay(), ws.getHours(), ws.getDate()]).toEqual([1, 0, 7]);
    expect(weekStartMs(new Date(2026, 11, 13, 23, 59).getTime())).toBe(ws.getTime());   // Sonntag gehört dazu
  });

  it('Startwert nach Alter, Ziele werden auf sinnvolle Grenzen gebracht', () => {
    expect(defaultGoal('2026-06-01', NOW)).toEqual({ unit: 'min', target: 150 });       // Welpe
    expect(defaultGoal('2015-01-01', NOW)).toEqual({ unit: 'min', target: 210 });       // Senior
    expect(defaultGoal('2020-01-01', NOW)).toEqual({ unit: 'min', target: 300 });
    expect(defaultGoal(null, NOW)).toEqual({ unit: 'min', target: 300 });
    expect(clampGoal({ unit: 'min', target: 5 }).target).toBe(30);
    expect(clampGoal({ unit: 'km', target: 999 }).target).toBe(200);
    expect(parseGoal({ unit: 'km', target: '20' })).toEqual({ unit: 'km', target: 20 });
    expect(parseGoal({ unit: 'xx', target: 1 })).toBeNull();
    expect(resolveGoal({ malu: { unit: 'km', target: 20 } }, 'malu', null, NOW)).toEqual({ unit: 'km', target: 20 });
  });

  it('Fortschritt zählt nur diese Woche und nur Spaziergänge mit diesem Hund', () => {
    const walks = [
      walkOn(mon, 60, 3, ['malu', 'nyame']),
      walkOn(new Date(2026, 11, 9, 17, 0), 45, 2.5),
      walkOn(new Date(2026, 11, 6, 9, 0), 500, 30),            // Sonntag davor: andere Woche
      walkOn(new Date(2026, 11, 8, 9, 0), 90, 5, ['nyame']),
    ];
    const p = weekProgress(walks, 'malu', { unit: 'min', target: 300 }, NOW);
    expect(p.done).toBe(105);
    expect(p.ratio).toBeCloseTo(0.35);
    expect(p.reached).toBe(false);
    expect(weekProgress(walks, 'nyame', { unit: 'km', target: 8 }, NOW)).toMatchObject({ done: 8, reached: true, ratio: 1 });
    expect(weekProgress(walks, 'malu', { unit: 'none', target: 0 }, NOW)).toMatchObject({ done: 105, ratio: 0, reached: false });
    expect(dailyAmounts(walks, 'malu', 'min', NOW)).toEqual([60, 0, 45, 0, 0, 0, 0]);
    expect(walkAmount({ distanceM: 1500, durationS: 90 }, 'km')).toBe(1.5);
  });

  it('Serie: Wochen in Folge mit erreichtem Ziel; laufende Woche zählt erst, wenn erreicht', () => {
    const goal = { unit: 'min' as const, target: 60 };
    const w = (y: number, m: number, d: number, min: number) => walkOn(new Date(y, m, d, 10, 0), min, 1);
    const walks = [w(2026, 10, 16, 70), w(2026, 10, 23, 70), w(2026, 10, 30, 70), w(2026, 11, 7, 30)];
    expect(currentStreak(walks, 'malu', goal, NOW)).toBe(3);                 // diese Woche erst 30 min
    expect(currentStreak([...walks, w(2026, 11, 9, 40)], 'malu', goal, NOW)).toBe(4);
    expect(currentStreak([w(2026, 10, 16, 70)], 'malu', goal, NOW)).toBe(0); // Lücke
    expect(longestStreak([w(2026, 9, 5, 70), w(2026, 9, 12, 70), w(2026, 10, 16, 70)], 'malu', goal)).toBe(2);
    expect(currentStreak(walks, 'malu', { unit: 'none', target: 0 }, NOW)).toBe(0);
  });

  it('Abzeichen-Werte: Strecke je Spaziergang einmal, beste Serie über die Hunde', () => {
    const goal = { malu: { unit: 'min' as const, target: 60 } };
    const walks = [walkOn(new Date(2026, 10, 30, 9), 70, 4, ['malu', 'nyame']), walkOn(new Date(2026, 11, 7, 9), 70, 3, ['malu'])];
    const dogs = [{ id: 'malu' }, { id: 'nyame', birth_date: null }];
    expect(walkBadgeStats(walks, goal, dogs, null, NOW)).toEqual({ meters: 7000, bestStreak: 2 });
    expect(walkBadgeStats(walks, goal, dogs, 'nyame', NOW)).toEqual({ meters: 4000, bestStreak: 0 });
  });
});

describe('Gassi: Anzeige', () => {
  it('formatiert Zeit, km und Uhr', () => {
    expect(formatMinutes(41)).toBe('41 min');
    expect(formatMinutes(205)).toBe('3:25 h');
    expect(formatKm(3120, true)).toBe('3,12');
    expect(formatKm(3120, false)).toBe('3.12');
    expect(formatAmount(11.04, 'km', true)).toBe('11,0 km');
    expect(formatAmount(300, 'min', true)).toBe('5:00 h');
    expect(formatClock(1421)).toBe('23:41');
    expect(formatClock(3912)).toBe('1:05:12');
  });
});

describe('parseGoal / clampGoal mit «automatisch» (Review Charge 67 S1)', () => {
  const { parseGoal, clampGoal } = jest.requireActual('../model') as typeof import('../model');
  it('Konto-Zeile mit leerem unit wird «automatisch» mit Zusatzangaben', () => {
    expect(parseGoal({ unit: null, target: 0, training: 3 })).toEqual({ unit: 'min', target: 0, auto: true, training: 3 });
  });
  it('fehlendes oder unbekanntes unit bleibt ungültig', () => {
    expect(parseGoal({ target: 300 })).toBeNull();
    expect(parseGoal({ unit: 'h', target: 3 })).toBeNull();
  });
  it('clampGoal behält «automatisch» als Platzhalter', () => {
    expect(clampGoal({ unit: 'min', target: 840, auto: true, pullKm: 10 })).toEqual({ unit: 'min', target: 0, auto: true, pullKm: 10 });
  });
});
