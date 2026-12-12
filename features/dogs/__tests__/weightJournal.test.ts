import { journalMeasurements, previousMeasurements, sparkline, sparklineSeries, strongWeightLoss, weightChart, weightDay, weightPeriodChange, weightSeries, weightTrendLine } from '../weightJournal';
import type { DogHealthEntryRow } from '@/services/dogHub';

function row(id: string, entry_date: string, weight_kg: number | null): DogHealthEntryRow {
  return { id, dog_id: 'dog', entry_date, weight_kg, created_at: `${entry_date}T12:00:00Z`, load_level: 'mittel', is_rest_day: false, is_intense: true, note: 'Original note' };
}

it('keeps equal and same-day measurements distinct, with all original fields and input order untouched', () => {
  const entries = [row('second', '2026-10-15', 31.6), row('load-only', '2026-10-16', null), row('first', '2026-10-01', 31.6)];
  const snapshot = JSON.stringify(entries);
  const measurements = journalMeasurements(entries);
  expect(measurements.map(entry => entry.id)).toEqual(['first', 'second']);
  expect(measurements[1]).toBe(entries[0]);
  expect(JSON.stringify(entries)).toBe(snapshot);
});

it('validates actual calendar days and accepts legacy ISO timestamps without interpreting them in UTC-local time', () => {
  expect(weightDay('2024-02-29')).toBe(Date.UTC(2024, 1, 29));
  expect(weightDay('2026-10-01T09:00:00Z')).toBe(Date.UTC(2026, 9, 1));
  for (const invalid of ['2026-02-29', '2026-02-31', '2026-13-01', '2026-01-00', 'not-a-date']) expect(weightDay(invalid)).toBeNull();
});

it('uses calendar months, clamps month-end, and never drops rows from the measurement history when filtering a chart', () => {
  const entries = journalMeasurements([row('before', '2026-02-27', 31), row('boundary', '2026-02-28', 31.2), row('today', '2026-03-31', 31.3), row('future', '2026-04-01', 31.4)]);
  expect(weightSeries(entries, 'month', new Date(2026, 2, 31)).map(value => value.entry.id)).toEqual(['boundary', 'today']);
  expect(weightSeries(entries, 'all', new Date(2026, 2, 31))).toHaveLength(4);
  expect(entries).toHaveLength(4);
});

it('keeps undated legacy measurements in history while excluding only their undrawable chart points', () => {
  const entries = journalMeasurements([row('unknown', 'legacy date', 22), row('valid', '2026-10-01', 23)]);
  expect(entries).toHaveLength(2);
  expect(weightSeries(entries, 'all').map(value => value.entry.id)).toEqual(['valid']);
});

it('positions points by elapsed calendar time rather than equally spaced sample indices', () => {
  const series = weightSeries(journalMeasurements([row('a', '2026-10-01', 31), row('b', '2026-10-02', 32), row('c', '2026-10-11', 33)]), 'all');
  const chart = weightChart(series, 320, 200)!;
  expect((chart.points[1].x - chart.points[0].x) / (chart.points[2].x - chart.points[0].x)).toBeCloseTo(0.1);
});

it.each([[0.12, 0.15], [31.6, 31.6], [105, 112], [-1, 2]])('uses a finite kilogram scale for %j, without the old 100-point ceiling', (...weights) => {
  const entries = journalMeasurements(weights.map((value, i) => row(String(i), `2026-10-0${i + 1}`, value)));
  const chart = weightChart(weightSeries(entries, 'all'), 320, 240)!;
  expect(chart.path).not.toMatch(/NaN|Infinity/);
  for (const point of chart.points) {
    expect(point.y).toBeGreaterThanOrEqual(0);
    expect(point.y).toBeLessThanOrEqual(chart.bottom);
  }
});

it('supports a single measurement and same-day measurements without fabricating an interval or invalid coordinates', () => {
  const entries = journalMeasurements([row('a', '2026-10-01', 31.6), row('b', '2026-10-01', 31.7)]);
  for (const values of [entries.slice(0, 1), entries]) {
    const chart = weightChart(weightSeries(values, 'all'), 320, 200)!;
    expect(chart.path).not.toMatch(/NaN|Infinity/);
    expect(new Set(chart.points.map(point => point.x)).size).toBe(1);
  }
  expect(weightChart([], 320, 200)).toBeNull();
});

it('uses readable rounded kilogram ticks instead of arbitrary thousandths', () => {
  const entries = journalMeasurements([row('a', '2026-10-01', 31.6), row('b', '2026-10-31', 32.4)]);
  const chart = weightChart(weightSeries(entries, 'all'), 320, 200)!;
  expect(chart.ticks.map(tick => Number(tick.value.toFixed(3)))).toEqual([31.4, 32, 32.6]);
});

describe('Gewichtsverlauf-Auswertung (12.12.2026)', () => {
  const malu = journalMeasurements([
    row('a', '2026-09-26', 24.4), row('b', '2026-10-10', 24.55), row('c', '2026-10-24', 24.7),
    row('d', '2026-11-07', 24.95), row('e', '2026-11-21', 24.85), row('f', '2026-12-05', 24.9), row('g', '2026-12-12', 25.01),
  ]);

  it('rechnet die Veränderung im gewählten Zeitraum von erster bis letzter Messung, mit Prozent und pro Monat', () => {
    const change = weightPeriodChange(weightSeries(malu, 'quarter', new Date(2026, 11, 12)))!;
    expect(change.from.id).toBe('a');
    expect(change.to.id).toBe('g');
    expect(change.delta).toBeCloseTo(0.61);
    expect(change.percent).toBeCloseTo(2.5, 1);
    expect(change.days).toBe(77);
    expect(change.perMonth).toBeCloseTo(0.61 / (77 / 30.4375));
  });

  it('liefert keine Veränderung bei nur einem Messtag und kein «pro Monat» unter 4 Wochen', () => {
    expect(weightPeriodChange(weightSeries(malu.slice(-1), 'all'))).toBeNull();
    expect(weightPeriodChange(weightSeries(journalMeasurements([row('x', '2026-10-01', 20), row('y', '2026-10-01', 21)]), 'all'))).toBeNull();
    expect(weightPeriodChange(weightSeries(malu.slice(-2), 'all'))!.perMonth).toBeNull();
  });

  it('zeichnet eine Trendlinie erst ab drei Messtagen und ohne ungültige Koordinaten', () => {
    const chart = weightChart(weightSeries(malu, 'all'), 320, 200)!;
    const line = weightTrendLine(chart.points)!;
    expect(line.x1).toBe(chart.points[0].x);
    expect(line.y2).toBeLessThan(line.y1); // Gewicht steigt → Linie geht nach oben
    expect(weightTrendLine(weightChart(weightSeries(malu.slice(0, 2), 'all'), 320, 200)!.points)).toBeNull();
  });

  it('findet zu jeder Messung die vorherige Messung, die erste hat keine', () => {
    const previous = previousMeasurements(malu);
    expect(previous.get('a')).toBeUndefined();
    expect(previous.get('e')?.id).toBe('d');
  });

  it('Mini-Kurve: 3 Monate, sonst die letzten Messungen; ohne zwei Punkte keine Kurve', () => {
    expect(sparklineSeries(malu, new Date(2026, 11, 12)).period).toBe('quarter');
    const old = journalMeasurements([row('o1', '2025-01-01', 20), row('o2', '2025-06-01', 21)]);
    expect(sparklineSeries(old, new Date(2026, 11, 12))).toMatchObject({ period: 'all' });
    expect(sparklineSeries(old, new Date(2026, 11, 12)).series).toHaveLength(2);
    const shape = sparkline(weightSeries(malu, 'all'), 112, 44)!;
    expect(shape.line).not.toMatch(/NaN|Infinity/);
    expect(sparkline(weightSeries(malu.slice(0, 1), 'all'), 112, 44)).toBeNull();
    const flat = sparkline(weightSeries(journalMeasurements([row('f1', '2026-10-01', 20), row('f2', '2026-11-01', 20)]), 'all'), 112, 44)!;
    expect(flat.line).not.toMatch(/NaN|Infinity/);
  });

  it('meldet deutliche Abnahme erst über 10 % unter dem Höchstwert der letzten 3 Monate, Zunahme nie', () => {
    const losing = journalMeasurements([row('l1', '2026-10-15', 25), row('l2', '2026-11-12', 24), row('l3', '2026-12-10', 22.3)]);
    const loss = strongWeightLoss(losing)!;
    expect(loss.from.id).toBe('l1');
    expect(loss.percent).toBeCloseTo(10.8, 1);
    expect(strongWeightLoss(journalMeasurements([row('m1', '2026-10-15', 25), row('m2', '2026-12-10', 22.5)]))).toBeNull(); // genau 10 %
    expect(strongWeightLoss(malu)).toBeNull();
    // Höchstwert älter als 3 Monate zählt nicht
    expect(strongWeightLoss(journalMeasurements([row('n1', '2026-06-01', 30), row('n2', '2026-11-01', 26), row('n3', '2026-12-10', 25.5)]))).toBeNull();
    // Messungen ohne gültiges Datum werden ignoriert, nicht entfernt
    const legacy = journalMeasurements([row('z', 'legacy date', 40), row('l4', '2026-12-10', 22.3)]);
    expect(strongWeightLoss(legacy)).toBeNull();
    expect(legacy).toHaveLength(2);
  });
});

it('nimmt den Wohlfühlbereich in die Skala auf und liefert eine gemeinsame Zeitachse', () => {
  const series = weightSeries(journalMeasurements([row('a', '2026-10-01', 24.4), row('b', '2026-12-01', 25)]), 'all');
  const chart = weightChart(series, 320, 200, 1, { min: 22, max: 26 })!;
  expect(chart.ticks[0].value).toBeLessThanOrEqual(22);
  expect(chart.ticks[2].value).toBeGreaterThanOrEqual(26);
  expect(chart.band!.top).toBeLessThan(chart.band!.bottom);
  expect(chart.xOfDay(chart.firstDay)).toBeCloseTo(chart.points[0].x);
  expect(chart.xOfDay(chart.lastDay)).toBeCloseTo(chart.points[1].x);
  expect(weightChart(series, 320, 200)!.band).toBeNull();
  const open = weightChart(series, 320, 200, 1, { min: null, max: 26 })!;
  expect(open.band!.minY).toBeNull();
  expect(open.band!.bottom).toBe(open.bottom);
});
