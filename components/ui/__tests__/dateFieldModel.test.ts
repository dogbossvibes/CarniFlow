import {
  initialMonth, isDayAllowed, monthAllowed, monthWeeks, quickDays, resolveQuickMode, validDateOrNull, withDay, yearPageStart,
} from '../dateFieldModel';

const NOW = new Date(2026, 11, 12, 18, 30);

describe('dateFieldModel', () => {
  it('validDateOrNull: ungültige Daten gelten als leer, gültige bleiben unverändert', () => {
    expect(validDateOrNull(new Date(Number.NaN))).toBeNull();
    expect(validDateOrNull(new Date('kein Datum'))).toBeNull();
    expect(validDateOrNull(null)).toBeNull();
    expect(validDateOrNull(undefined)).toBeNull();
    const d = new Date(2026, 11, 12, 7, 45);
    expect(validDateOrNull(d)).toBe(d);
  });

  it('Grenzen gelten als ganzer Tag (maximumDate = jetzt erlaubt den ganzen heutigen Tag)', () => {
    const max = new Date(2026, 11, 12, 8, 0);
    expect(isDayAllowed(new Date(2026, 11, 12, 23, 59), undefined, max)).toBe(true);
    expect(isDayAllowed(new Date(2026, 11, 13), undefined, max)).toBe(false);
    expect(isDayAllowed(new Date(2026, 11, 11), new Date(2026, 11, 11, 22, 0))).toBe(true);
  });

  it('leitet die Schnellwahl aus den Grenzen ab', () => {
    expect(resolveQuickMode('auto', NOW, undefined, NOW)).toBe('past');
    expect(resolveQuickMode('auto', NOW, NOW)).toBe('future');
    expect(resolveQuickMode('auto', NOW, new Date(2026, 0, 1))).toBe('future');
    expect(resolveQuickMode('auto', NOW)).toBe('past');
    expect(resolveQuickMode('none', NOW, NOW)).toBe('none');
  });

  it('liefert Schnellwahl-Tage nur innerhalb der Grenzen', () => {
    expect(quickDays('past', NOW).map(q => q.key)).toEqual(['today', 'yesterday', 'dayBefore']);
    expect(quickDays('future', NOW).map(q => q.key)).toEqual(['today', 'tomorrow']);
    expect(quickDays('future', NOW, NOW, NOW).map(q => q.key)).toEqual(['today']);
    expect(quickDays('none', NOW)).toEqual([]);
  });

  it('setzt den Tag, ohne Uhrzeit oder Ausgangswert zu verändern; über Monatsenden korrekt', () => {
    const base = new Date(2026, 0, 31, 9, 15);
    const next = withDay(base, 2026, 1, 28);
    expect([next.getMonth(), next.getDate(), next.getHours(), next.getMinutes()]).toEqual([1, 28, 9, 15]);
    expect(base.getMonth()).toBe(0);
  });

  it('baut Monatswochen mit Montag zuerst', () => {
    const dec = monthWeeks(2026, 11); // 1.12.2026 = Dienstag
    expect(dec[0]).toEqual([null, 1, 2, 3, 4, 5, 6]);
    expect(dec.flat().filter(Boolean)).toHaveLength(31);
    expect(monthWeeks(2024, 1).flat().filter(Boolean)).toHaveLength(29); // Schaltjahr
    expect(monthWeeks(2026, 1)[0][6]).toBe(1); // 1.2.2026 = Sonntag
  });

  it('prüft Monate gegen Grenzen und wählt den Startmonat', () => {
    expect(monthAllowed(2027, 0, undefined, NOW)).toBe(false);
    expect(monthAllowed(2026, 11, NOW)).toBe(true);
    expect(initialMonth(null, NOW, new Date(2027, 2, 5))).toEqual({ year: 2027, month: 2 });
    expect(initialMonth(new Date(2015, 3, 1), NOW, undefined, NOW)).toEqual({ year: 2015, month: 3 });
    expect(yearPageStart(2026)).toBe(2016);
    expect(yearPageStart(2015)).toBe(2004);
  });
});
