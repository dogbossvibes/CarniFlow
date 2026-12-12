import { bodyConditionGroup, comfortStatus, parseComfortRange, sortedScores, trainingWeeks } from '../bodyCondition';
import { normalizeScores, normalizeSettings, isMissingTable } from '@/services/weightBodyService';

jest.mock('@/lib/supabase', () => ({ supabase: {} }));

it('ordnet die 9 Stufen den vier Bildern zu', () => {
  expect([1, 3, 4, 5, 6, 7, 8, 9].map(bodyConditionGroup)).toEqual(['thin', 'thin', 'ideal', 'ideal', 'heavy', 'heavy', 'obese', 'obese']);
  expect(bodyConditionGroup(0)).toBeNull();
});

it('Wohlfühlbereich: innen, darüber, darunter, offene Grenzen', () => {
  expect(comfortStatus(25.01, 24, 25.5)).toEqual({ state: 'in', difference: 0 });
  expect(comfortStatus(26, 24, 25.5)!.state).toBe('above');
  expect(comfortStatus(26, 24, 25.5)!.difference).toBeCloseTo(0.5);
  expect(comfortStatus(23, 24, null)!.state).toBe('below');
  expect(comfortStatus(99, 24, null)!.state).toBe('in');
  expect(comfortStatus(25, null, null)).toBeNull();
  expect(comfortStatus(null, 24, 25)).toBeNull();
});

it('prüft die Eingabe «von/bis» und erlaubt leere Grenzen', () => {
  expect(parseComfortRange('24', '25,5')).toEqual({ min: 24, max: 25.5 });
  expect(parseComfortRange('', '25')).toEqual({ min: null, max: 25 });
  expect(parseComfortRange('', '')).toEqual({ min: null, max: null });
  expect(parseComfortRange('26', '25')).toBe('invalid');
  expect(parseComfortRange('25', '25')).toBe('invalid');
  expect(parseComfortRange('abc', '')).toBe('invalid');
  expect(parseComfortRange('-1', '')).toBe('invalid');
});

it('Training pro Woche: Montag bis Sonntag, leere Wochen als 0, Minuten zu Stunden', () => {
  const first = Date.UTC(2026, 10, 4), last = Date.UTC(2026, 10, 20); // Mi 4.11. bis Fr 20.11.
  const weeks = trainingWeeks([{ date: '2026-11-02', minutes: 60 }, { date: '2026-11-08', minutes: 30 }, { date: '2026-11-18', minutes: 90 }, { date: 'kaputt', minutes: 10 }], first, last);
  expect(weeks.map(week => new Date(week.start).getUTCDay())).toEqual([1, 1, 1]);
  expect(weeks.map(week => week.hours)).toEqual([1.5, 0, 1.5]);
  expect(trainingWeeks([], last, first)).toEqual([]);
});

it('normalisiert Datenbankzeilen ohne Werte zu erfinden', () => {
  expect(normalizeSettings({ dog_id: 'd', owner_id: 'u', comfort_min_kg: '24.00', comfort_max_kg: null, adult_size_class: 'l', updated_at: 'x' }))
    .toMatchObject({ comfort_min_kg: 24, comfort_max_kg: null, adult_size_class: 'l' });
  expect(normalizeSettings({ dog_id: 'd', adult_size_class: 'riesig' })!.adult_size_class).toBeNull();
  expect(normalizeSettings(null)).toBeNull();
  expect(normalizeScores([{ id: 'a', scored_on: '2026-12-01', score: 5 }, { id: 'b', scored_on: '2026-12-01', score: 12 }, { id: 'c', score: 4 }]).map(row => row.id)).toEqual(['a']);
});

it('erkennt eine fehlende Migration als «nicht verfügbar»', () => {
  expect(isMissingTable({ code: 'PGRST205', message: 'Could not find the table' })).toBe(true);
  expect(isMissingTable({ code: '42501', message: 'permission denied' })).toBe(false);
  expect(isMissingTable(null)).toBe(false);
});

it('sortiert Einschätzungen nach Datum, dann Erfassungszeit, ohne Einträge zu verlieren', () => {
  const rows = normalizeScores([{ id: 'b', scored_on: '2026-12-01', score: 6, created_at: '2026-12-02' }, { id: 'a', scored_on: '2026-10-01', score: 5, created_at: '2026-10-01' }, { id: 'c', scored_on: '2026-12-01', score: 5, created_at: '2026-12-01' }]);
  expect(sortedScores(rows).map(row => row.id)).toEqual(['a', 'c', 'b']);
});
