import { repeatStarts } from '../plans/repeat';

describe('Wiederkehrende Trainingstage', () => {
  const first = new Date(2026, 9, 14, 18, 0).getTime(); // Mi 14.10.2026 18:00, vor der Zeitumstellung
  it('ohne Wiederholung nur der erste Termin', () => {
    expect(repeatStarts(first, 'none')).toEqual([first]);
  });
  it('wöchentlich bleibt 18:00 auch nach der Zeitumstellung', () => {
    const all = repeatStarts(first, 'w4').map(ms => new Date(ms));
    expect(all).toHaveLength(4);
    expect(all.map(d => [d.getDate(), d.getMonth(), d.getHours(), d.getMinutes()])).toEqual([
      [14, 9, 18, 0], [21, 9, 18, 0], [28, 9, 18, 0], [4, 10, 18, 0],
    ]);
  });
  it('alle 2 Wochen und 12 Mal', () => {
    expect(repeatStarts(first, 'b4').map(ms => new Date(ms).getDate())).toEqual([14, 28, 11, 25]);
    expect(repeatStarts(first, 'w12')).toHaveLength(12);
  });
});
