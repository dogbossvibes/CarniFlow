import { formatIsoDay } from '../format';

describe('formatIsoDay', () => {
  it('zeigt einen DB-Kalendertag im Schweizer Format', () => {
    expect(formatIsoDay('2026-11-23', 'de')).toBe('23.11.2026');
  });

  it('nimmt auch einen Zeitstempel und zeigt nur den Tag', () => {
    expect(formatIsoDay('2026-01-05T22:30:00Z', 'de')).toBe('05.01.2026');
  });

  it('lässt unbekannte Formate und leere Werte unverändert', () => {
    expect(formatIsoDay('gestern', 'de')).toBe('gestern');
    expect(formatIsoDay(null, 'de')).toBe('');
    expect(formatIsoDay(undefined, 'de')).toBe('');
  });
});
