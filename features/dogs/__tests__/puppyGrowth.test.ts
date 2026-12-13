import { PUPPY_SIZE_RANGES, PUPPY_STUDY_BREED_KG, PUPPY_FIRST_WEEK, PUPPY_LAST_WEEK, hasPuppyCurve, puppyAgeWeeks, puppyCentilesAt, puppyCurveDogs, puppyCurveRelevant, puppyGrowthBand, puppyGrowthStatus } from '@/features/dogs/puppyGrowth';
import { weightChart, weightDay } from '@/features/dogs/weightJournal';

const day = (iso: string) => weightDay(iso)!;

describe('puppyGrowth', () => {
  it('liefert nur für 12 bis 104 Wochen und Klassen bis 40 kg Werte', () => {
    expect(puppyCentilesAt('l', 'male', PUPPY_FIRST_WEEK - 0.1)).toBeNull();
    expect(puppyCentilesAt('l', 'male', PUPPY_LAST_WEEK + 0.1)).toBeNull();
    expect(puppyCentilesAt('xxl', 'male', 30)).toBeNull();
    expect(puppyCentilesAt(null, 'male', 30)).toBeNull();
    expect(hasPuppyCurve('xl')).toBe(true);
    expect(hasPuppyCurve('xxl')).toBe(false);
  });

  it('Perzentile sind geordnet und steigen mit dem Alter', () => {
    for (const size of ['xs', 's', 'm', 'l', 'xl'] as const) for (const sex of ['male', 'female', null] as const) {
      let before = 0;
      for (let week = PUPPY_FIRST_WEEK; week <= PUPPY_LAST_WEEK; week += 0.5) {
        const c = puppyCentilesAt(size, sex, week)!;
        expect(c.p2).toBeLessThanOrEqual(c.p9);
        expect(c.p9).toBeLessThan(c.p50);
        expect(c.p50).toBeLessThan(c.p91);
        expect(c.p91).toBeLessThanOrEqual(c.p98);
        expect(c.p50).toBeGreaterThanOrEqual(before);
        before = c.p50;
      }
    }
  });

  it('Mittelwerte stimmen grob mit der Grössenklasse überein (2 Jahre)', () => {
    const median = (size: 'xs' | 's' | 'm' | 'l' | 'xl') => puppyCentilesAt(size, null, PUPPY_LAST_WEEK)!.p50;
    expect(median('xs')).toBeLessThan(6.5);
    expect(median('s')).toBeGreaterThan(6.5); expect(median('s')).toBeLessThan(9);
    expect(median('m')).toBeGreaterThan(9); expect(median('m')).toBeLessThan(15);
    expect(median('l')).toBeGreaterThan(15); expect(median('l')).toBeLessThan(30);
    expect(median('xl')).toBeGreaterThan(30); expect(median('xl')).toBeLessThan(40);
    // Rüden sind im Mittel schwerer als Hündinnen.
    expect(puppyCentilesAt('l', 'male', 52)!.p50).toBeGreaterThan(puppyCentilesAt('l', 'female', 52)!.p50);
    // Ohne Geschlecht: Mittel beider Kurven.
    const both = puppyCentilesAt('l', null, 52)!.p50;
    expect(both).toBeCloseTo((puppyCentilesAt('l', 'male', 52)!.p50 + puppyCentilesAt('l', 'female', 52)!.p50) / 2, 5);
    expect(puppyCurveDogs('l', null)).toBeGreaterThan(puppyCurveDogs('l', 'male'));
  });

  it('rechnet Alter in Wochen und erkennt junge Hunde', () => {
    expect(puppyAgeWeeks('2026-01-01', day('2026-01-15'))).toBe(2);
    expect(puppyAgeWeeks('2026-01-01', day('2025-12-01'))).toBeNull();
    expect(puppyAgeWeeks(null, day('2026-01-15'))).toBeNull();
    expect(puppyAgeWeeks('kaputt', day('2026-01-15'))).toBeNull();
    expect(puppyCurveRelevant('2025-06-01', day('2026-12-12'))).toBe(true);
    expect(puppyCurveRelevant('2023-06-01', day('2026-12-12'))).toBe(false);
  });

  it('ordnet eine Messung ein', () => {
    const birth = '2026-01-01';
    const at = (weeks: number) => new Date(day(birth) + weeks * 7 * 86_400_000).toISOString().slice(0, 10);
    const c = puppyCentilesAt('l', 'female', 26)!;
    expect(puppyGrowthStatus(birth, 'l', 'female', { entry_date: at(26), weight_kg: c.p50 })).toBe('typical');
    expect(puppyGrowthStatus(birth, 'l', 'female', { entry_date: at(26), weight_kg: c.p2 * 0.9 })).toBe('below');
    expect(puppyGrowthStatus(birth, 'l', 'female', { entry_date: at(26), weight_kg: (c.p2 + c.p9) / 2 })).toBe('low');
    expect(puppyGrowthStatus(birth, 'l', 'female', { entry_date: at(26), weight_kg: (c.p91 + c.p98) / 2 })).toBe('high');
    expect(puppyGrowthStatus(birth, 'l', 'female', { entry_date: at(26), weight_kg: c.p98 * 1.1 })).toBe('above');
    expect(puppyGrowthStatus(birth, 'l', 'female', { entry_date: at(8), weight_kg: 5 })).toBeNull();
    expect(puppyGrowthStatus(birth, 'xxl', 'female', { entry_date: at(26), weight_kg: 5 })).toBeNull();
    expect(puppyGrowthStatus(null, 'l', 'female', { entry_date: at(26), weight_kg: 5 })).toBeNull();
  });

  it('Band deckt nur den Altersbereich im Zeitraum ab und fliesst in die Kurve ein', () => {
    const birth = '2026-01-01';
    expect(puppyGrowthBand(birth, 'l', 'male', day('2026-01-10'), day('2026-02-01'))).toEqual([]);
    const band = puppyGrowthBand(birth, 'l', 'male', day('2026-02-01'), day('2026-12-01'));
    expect(band[0].day).toBe(day(birth) + 12 * 7 * 86_400_000);
    expect(band.at(-1)!.day).toBe(day('2026-12-01'));
    expect(band.every(point => point.low < point.mid && point.mid < point.high)).toBe(true);
    const entry = (id: string, date: string, weight: number) => ({ id, entry_date: date, weight_kg: weight, note: null });
    const series = [entry('a', '2026-04-01', 10), entry('b', '2026-12-01', 26)].map(e => ({ entry: e, day: day(e.entry_date) }));
    const chart = weightChart(series as never, 300, 200, 1, null, band)!;
    expect(chart.growth).not.toBeNull();
    expect(chart.growth!.area.endsWith('Z')).toBe(true);
    // Skala umfasst das Band.
    expect(Math.min(...chart.ticks.map(tick => tick.value))).toBeLessThanOrEqual(Math.min(...band.filter(p => p.day >= series[0].day).map(p => p.low)));
    expect(weightChart(series as never, 300, 200, 1, null, [])!.growth).toBeNull();
  });

  it('Studien-Rassengewicht liegt innerhalb der Klassengrenzen', () => {
    for (const [size, range] of Object.entries(PUPPY_STUDY_BREED_KG) as [keyof typeof PUPPY_STUDY_BREED_KG, { min: number; max: number }][]) {
      const bounds = PUPPY_SIZE_RANGES[size];
      expect(range.min).toBeLessThan(range.max);
      expect(range.min).toBeGreaterThanOrEqual(bounds.min ?? 0);
      expect(range.max).toBeLessThanOrEqual(bounds.max!);
    }
  });
});
