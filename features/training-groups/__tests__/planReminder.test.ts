import { isReminderMinutes, parsePlanReminder, reminderAtMs, reminderKey, REMINDER_OPTIONS } from '../plans/reminder';

describe('Trainingserinnerung', () => {
  it('kennt nur die Werte, die der Server erlaubt', () => {
    expect(REMINDER_OPTIONS).toEqual([null, 60, 120, 180, 720, 1440, 2880]);
    expect(isReminderMinutes(1440)).toBe(true);
    expect(isReminderMinutes(5)).toBe(false);
    expect(isReminderMinutes('60')).toBe(false);
  });
  it('liest die Antwort und schützt vor Unbekanntem', () => {
    expect(parsePlanReminder({ minutes: 60, sent: false })).toEqual({ minutes: 60, sent: false });
    expect(parsePlanReminder({ minutes: null, sent: true })).toEqual({ minutes: null, sent: true });
    expect(parsePlanReminder({ minutes: 7 })).toBeNull();
    expect(parsePlanReminder(null)).toBeNull();
  });
  it('Text-Schlüssel und Zeitpunkt', () => {
    expect(reminderKey(null)).toBe('rem.none');
    expect(reminderKey(2880)).toBe('rem.2880');
    expect(reminderAtMs(10 * 3_600_000, 60)).toBe(9 * 3_600_000);
    expect(reminderAtMs(1, null)).toBeNull();
  });
});
