import { calendarDaysUntil, earliestExpiry, expiryBadge, isUrgent } from '../expiry';

const now = new Date(2026, 11, 12, 22, 39); // Sa 12.12.2026, 22:39 Ortszeit

describe('Ablaufanzeige «Geteilt»', () => {
  it('zählt Kalendertage, nicht 24-Stunden-Blöcke', () => {
    expect(calendarDaysUntil(new Date(2026, 11, 13, 0, 30).toISOString(), now)).toBe(1);
    expect(calendarDaysUntil(new Date(2026, 11, 12, 23, 59).toISOString(), now)).toBe(0);
  });

  it('färbt nur heute und morgen ein', () => {
    const today = expiryBadge(new Date(2026, 11, 12, 23, 59).toISOString(), now);
    const tomorrow = expiryBadge(new Date(2026, 11, 13, 12).toISOString(), now);
    const later = expiryBadge(new Date(2026, 11, 17, 12).toISOString(), now);
    expect(today).toEqual({ kind: 'today' });
    expect(tomorrow).toEqual({ kind: 'tomorrow' });
    expect(later).toEqual({ kind: 'days', count: 5 });
    expect([today, tomorrow, later].map(isUrgent)).toEqual([true, true, false]);
  });

  it('zeigt nach 30 Tagen das Datum und ohne Enddatum nichts', () => {
    expect(expiryBadge(new Date(2027, 2, 1).toISOString(), now)?.kind).toBe('date');
    expect(expiryBadge(null, now)).toBeNull();
    expect(expiryBadge('kein datum', now)).toBeNull();
  });

  it('nimmt das früheste Enddatum und überspringt unbegrenzte', () => {
    expect(earliestExpiry([null, '2026-12-17T10:00:00Z', '2026-12-13T10:00:00Z'])).toBe('2026-12-13T10:00:00Z');
    expect(earliestExpiry([null, undefined])).toBeNull();
  });
});
