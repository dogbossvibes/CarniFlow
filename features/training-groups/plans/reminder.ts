// Trainingserinnerung: Trainer:in wählt, wie lange vor dem Training die Teilnehmenden eine
// Push bekommen (Server 20261217120000_trainer_web_reminders.sql, nur diese Werte erlaubt).

export const REMINDER_OPTIONS = [null, 60, 120, 180, 720, 1440, 2880] as const;
export type ReminderMinutes = typeof REMINDER_OPTIONS[number];
export type ReminderKey = `rem.${'none' | 60 | 120 | 180 | 720 | 1440 | 2880}`;

export function isReminderMinutes(value: unknown): value is ReminderMinutes {
  return value === null || (typeof value === 'number' && (REMINDER_OPTIONS as readonly (number | null)[]).includes(value));
}

export function reminderKey(minutes: ReminderMinutes): ReminderKey {
  return minutes === null ? 'rem.none' : `rem.${minutes}`;
}

export interface PlanReminder { minutes: ReminderMinutes; sent: boolean }

/** Antwort von plan_reminder_get; null bei fremdem Plan oder älterem Server. */
export function parsePlanReminder(raw: unknown): PlanReminder | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const minutes = r.minutes ?? null;
  if (!isReminderMinutes(minutes)) return null;
  return { minutes, sent: r.sent === true };
}

/** Zeitpunkt der Erinnerung (ms) oder null. */
export function reminderAtMs(startsAtMs: number, minutes: ReminderMinutes): number | null {
  return minutes === null ? null : startsAtMs - minutes * 60_000;
}
