import {
  addMinutes, createHint, dayStrip, deadlineDay, durationOf, knownPlaces, listState, nextWeek, slotExists, sortSlots,
} from '../createModel';
import { stepSeats } from '@/features/trainings/SeatStepper';

const slot = (datum: string, von: string, bis = von, ort = '') => ({ datum, von, bis, ort });
const NOW = new Date(2026, 11, 9, 21, 0).getTime();

it('Ende aus Beginn und Dauer, bleibt am selben Tag', () => {
  expect(addMinutes('10:00', 120)).toBe('12:00');
  expect(addMinutes('17:30', 90)).toBe('19:00');
  expect(addMinutes('23:00', 180)).toBe('23:59');
  expect(addMinutes('', 60)).toBe('');
  expect(durationOf('10:00', '11:30')).toBe(90);
  expect(durationOf('10:02', '19:03')).toBeNull();
  expect(durationOf('10:00', '10:00')).toBeNull();
});

it('Tagesleiste beginnt heute und läuft über den Monatswechsel', () => {
  const days = dayStrip(NOW, 30);
  expect(days[0].getDate()).toBe(9);
  expect(days[23].getMonth()).toBe(0);
  expect(days[23].getFullYear()).toBe(2027);
});

it('sortiert nach Tag und Beginn, erkennt Doppelte, nächste Woche über Jahreswechsel', () => {
  const a = slot('27.12.2026', '02:04'); const b = slot('13.12.2026', '14:00'); const c = slot('13.12.2026', '10:00');
  expect(sortSlots([a, b, c])).toEqual([c, b, a]);
  expect(slotExists([a, b], slot('13.12.2026', '14:00', '16:00'))).toBe(true);
  expect(slotExists([a, b], slot('13.12.2026', '14:00'), 1)).toBe(false);
  expect(nextWeek(a)?.datum).toBe('03.01.2027');
  expect(nextWeek(slot('', '10:00'))).toBeNull();
  expect(knownPlaces([slot('13.12.2026', '10:00', '12:00', ' Windisch '), slot('14.12.2026', '10:00', '12:00', 'Windisch'), slot('20.12.2026', '14:00', '16:00', 'Wald')])).toEqual(['Windisch', 'Wald']);
});

it('Frist: keine, Tage vor dem ersten Vorschlag (nie vor heute), eigenes Datum', () => {
  const slots = [slot('20.12.2026', '14:00'), slot('13.12.2026', '10:00')];
  expect(deadlineDay('none', slots, null, NOW)).toBeNull();
  expect(deadlineDay(1, slots, null, NOW)).toEqual(new Date(2026, 11, 12));
  expect(deadlineDay(3, slots, null, NOW)).toEqual(new Date(2026, 11, 10));
  expect(deadlineDay(3, [slot('10.12.2026', '10:00')], null, NOW)).toEqual(new Date(2026, 11, 9));
  expect(deadlineDay(1, [], null, NOW)).toBeNull();
  const own = new Date(2026, 11, 11);
  expect(deadlineDay('custom', slots, own, NOW)).toBe(own);
});

it('Hinweis nennt, was fehlt, in der Reihenfolge der Seite', () => {
  const ok = { titel: 'Seminar', arten: [], slots: [slot('13.12.2026', '10:00')], recipients: 1, trainerName: 'Lea' };
  expect(createHint(ok)).toBeNull();
  expect(createHint({ ...ok, titel: ' ' })).toBe('needTitle');
  expect(createHint({ ...ok, titel: '', arten: ['IGP'] })).toBeNull();
  expect(createHint({ ...ok, recipients: 0 })).toBe('needRecipients');
  expect(createHint({ ...ok, slots: [] })).toBe('needDates');
  expect(createHint({ ...ok, slots: [slot('13.12.2026', '')] })).toBe('needDates');
  expect(createHint({ ...ok, trainerName: '' })).toBe('needName');
});

it('Stand in «Meine Umfragen»', () => {
  expect(listState({ status: 'offen', festgelegt: false, antwortBis: null }, NOW)).toBe('open');
  expect(listState({ status: 'offen', festgelegt: false, antwortBis: new Date(NOW - 1000).toISOString() }, NOW)).toBe('overdue');
  expect(listState({ status: 'abgeschlossen', festgelegt: true, antwortBis: null }, NOW)).toBe('fixed');
  expect(listState({ status: 'abgeschlossen', festgelegt: false, antwortBis: null }, NOW)).toBe('closed');
});

it('Plätze: Minus und Plus bleiben zwischen 1 und dem Höchstwert', () => {
  expect(stepSeats(10, 1, 200)).toBe(11);
  expect(stepSeats(1, -1, 200)).toBe(1);
  expect(stepSeats(200, 1, 200)).toBe(200);
});
