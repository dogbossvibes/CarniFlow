import { applyWebInput } from '../DateField.web';

describe('Datumsfeld im Browser', () => {
  const base = new Date(2026, 11, 6, 18, 30, 0, 0);
  it('Datum übernimmt Tag, Uhrzeit bleibt', () => {
    const d = applyWebInput('2027-01-15', 'date', base)!;
    expect([d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes()]).toEqual([2027, 0, 15, 18, 30]);
  });
  it('Zeit übernimmt Stunde und Minute, Datum bleibt', () => {
    const d = applyWebInput('07:45', 'time', base)!;
    expect([d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes()]).toEqual([2026, 11, 6, 7, 45]);
  });
  it('leeres oder ungültiges Feld ändert nichts', () => {
    expect(applyWebInput('', 'date', base)).toBeNull();
    expect(applyWebInput('2026-02-31', 'date', base)).toBeNull();
    expect(applyWebInput('25:00', 'time', base)).toBeNull();
  });
  it('ohne bisherigen Wert entsteht ein Datum', () => {
    expect(applyWebInput('2026-12-24', 'date', null)!.getDate()).toBe(24);
  });
  it('verändert den bisherigen Wert nicht', () => {
    applyWebInput('2030-01-01', 'date', base);
    expect(base.getFullYear()).toBe(2026);
  });
});
