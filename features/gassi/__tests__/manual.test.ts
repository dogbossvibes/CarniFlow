import { buildManualWalk, missingDogIds, toggleDogSelection, parseGassiData, parseKmInput, walkBadgeStats, weekProgress, MANUAL_LIMITS, type WalkLite } from '../model';

// Spaziergang nachtragen (13.12.2026): reine Prüfung und Umwandlung, Abzeichen ohne Nachträge.

const NOW = new Date(2026, 11, 13, 21, 0).getTime();          // So 13.12.2026 21:00 Ortszeit
const base = { dogIds: ['malus'], startMs: new Date(2026, 11, 12, 18, 30).getTime(), durationMin: 45, km: null, pee: 0, poo: 0, note: null };

describe('Gassi: nachtragen', () => {
  it('baut einen Spaziergang ohne Route mit Kennzeichen', () => {
    const r = buildManualWalk({ ...base, km: 2.5, pee: 2, poo: 1, note: '  Waldrunde ' }, NOW);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.data).toMatchObject({ manual: true, routeMode: 'none', route: [], homeCut: false, distanceM: 2500, durationS: 2700, note: 'Waldrunde', dogIds: ['malus'] });
    expect(r.data.marks.filter(m => m.kind === 'pee')).toHaveLength(2);
    expect(r.data.marks.every(m => m.lat === null && m.lng === null)).toBe(true);
    expect(Date.parse(r.endedAt) - Date.parse(r.startedAt)).toBe(2700_000);
    // Übersteht das Lesen wie eine gespeicherte Zeile (Kennzeichen bleibt).
    expect(parseGassiData(JSON.parse(JSON.stringify(r.data)))?.manual).toBe(true);
  });

  it('ohne Strecke: 0 m, Fehlerfälle', () => {
    const ok = buildManualWalk(base, NOW);
    expect(ok.ok && ok.data.distanceM).toBe(0);
    expect(buildManualWalk({ ...base, dogIds: [] }, NOW)).toEqual({ ok: false, error: 'noDog' });
    expect(buildManualWalk({ ...base, startMs: NOW + 3_600_000 }, NOW)).toEqual({ ok: false, error: 'future' });
    expect(buildManualWalk({ ...base, startMs: NOW - 400 * 86_400_000 }, NOW)).toEqual({ ok: false, error: 'tooOld' });
    // Start vor 10 Minuten, Dauer 45 Minuten: das Ende läge in der Zukunft.
    expect(buildManualWalk({ ...base, startMs: NOW - 10 * 60_000 }, NOW)).toEqual({ ok: false, error: 'endFuture' });
    expect(buildManualWalk({ ...base, startMs: NOW - 45 * 60_000 }, NOW).ok).toBe(true);
    expect(buildManualWalk({ ...base, durationMin: 2 }, NOW)).toEqual({ ok: false, error: 'duration' });
    expect(buildManualWalk({ ...base, durationMin: 601 }, NOW)).toEqual({ ok: false, error: 'duration' });
    expect(buildManualWalk({ ...base, km: NaN }, NOW)).toEqual({ ok: false, error: 'km' });
    expect(buildManualWalk({ ...base, km: 61 }, NOW)).toEqual({ ok: false, error: 'km' });
  });

  it('höchstens 4 Hunde, Pipi/Kot begrenzt', () => {
    const r = buildManualWalk({ ...base, dogIds: ['a', 'b', 'c', 'd', 'e', 'a'], pee: 99, poo: -3 }, NOW);
    expect(r.ok && r.data.dogIds).toEqual(['a', 'b', 'c', 'd']);
    expect(r.ok && r.data.marks).toHaveLength(MANUAL_LIMITS.marks.max);
  });

  it('aufgezeichnete Spaziergänge haben kein Kennzeichen', () => {
    const rec = parseGassiData({ version: 1, dogIds: ['x'], distanceM: 100, durationS: 60, routeMode: 'none', route: [], marks: [] });
    expect(rec && 'manual' in rec).toBe(false);
    expect(parseGassiData({ version: 1, dogIds: ['x'], manual: 'yes' })?.manual).toBeUndefined();
  });

  it('km-Eingabe mit Komma oder Punkt', () => {
    expect(parseKmInput('2,5')).toBe(2.5);
    expect(parseKmInput(' 3.25 ')).toBe(3.25);
    expect(parseKmInput('')).toBeNull();
    expect(parseKmInput('abc')).toBeNaN();
    expect(parseKmInput('.')).toBeNaN();
    expect(parseKmInput('1,234')).toBeNaN();
  });

  it('zählt fürs Wochenziel und die Serie, aber nicht für die km-Abzeichen', () => {
    const fri = new Date(2026, 11, 11, 18).toISOString();
    const walks: WalkLite[] = [
      { id: 'gps', startedAt: fri, dogIds: ['malus'], distanceM: 3000, durationS: 1800 },
      { id: 'man', startedAt: fri, dogIds: ['malus'], distanceM: 5000, durationS: 3600, manual: true },
    ];
    expect(weekProgress(walks, 'malus', { unit: 'min', target: 90 }, NOW).reached).toBe(true);
    expect(weekProgress(walks, 'malus', { unit: 'km', target: 8 }, NOW).done).toBe(8);
    const stats = walkBadgeStats(walks, { malus: { unit: 'min', target: 90 } }, [{ id: 'malus' }], null, NOW);
    expect(stats).toEqual({ meters: 3000, bestStreak: 1 });
  });
});

// Review #599, S3: Hund im Nachtrag, der nicht (mehr) in der Hundeliste ist.
describe('Gassi nachtragen: Hund nicht mehr in der Liste', () => {
  it('findet die fehlenden Hunde in gespeicherter Reihenfolge, ohne Doppelte', () => {
    expect(missingDogIds(['weg', 'bella', 'fort', 'weg'], ['bella', 'rocky'])).toEqual(['weg', 'fort']);
    expect(missingDogIds(['bella'], ['bella', 'rocky'])).toEqual([]);
    expect(missingDogIds([], ['bella'])).toEqual([]);
  });

  it('ohne Änderung bleibt die gespeicherte Auswahl samt fehlendem Hund und Reihenfolge erhalten', () => {
    const saved = ['weg', 'bella'];
    const r = buildManualWalk({ ...base, dogIds: saved }, NOW);
    expect(r.ok && r.data.dogIds).toEqual(['weg', 'bella']);
  });

  it('der fehlende Hund lässt sich abwählen und wieder anwählen', () => {
    const off = toggleDogSelection(['weg', 'bella'], 'weg');
    expect(off).toEqual({ ids: ['bella'], full: false });
    expect(toggleDogSelection(off.ids, 'weg')).toEqual({ ids: ['bella', 'weg'], full: false });
  });

  it('Grenze von 4: voll mit fehlendem Hund → kein weiterer; nach dem Abwählen ist wieder Platz', () => {
    const full = ['weg', 'a', 'b', 'c'];
    expect(toggleDogSelection(full, 'd')).toEqual({ ids: full, full: true });
    const freed = toggleDogSelection(full, 'weg').ids;
    expect(toggleDogSelection(freed, 'd')).toEqual({ ids: ['a', 'b', 'c', 'd'], full: false });
  });
});
