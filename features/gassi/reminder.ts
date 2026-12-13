import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Notifications from 'expo-notifications';
import { weekStartMs } from './model';

// Erinnerung «Wochenziel wird knapp» (freiwillig, standardmässig aus).
//
// Eine einzige lokale Mitteilung am Sonntag um 10:00, nur wenn bei einem Hund mit Ziel
// weniger als 70 % erreicht sind. Sie wird bei jedem Öffnen der Startseite und nach jedem
// Spaziergang neu berechnet (ersetzt oder gelöscht). Nichts verlässt das Handy; die
// Einwilligung für Mitteilungen wird erst beim Einschalten erfragt.

export const REMINDER_ID = 'anyvo-gassi-goal-reminder';
export const REMINDER_THRESHOLD = 0.7;
const enabledKey = (userId: string) => `anyvo.gassi.reminder.v1.${userId}`;

export async function reminderEnabled(userId: string): Promise<boolean> {
  try { return (await AsyncStorage.getItem(enabledKey(userId))) === '1'; } catch { return false; }
}

/** Einschalten fragt nach der Erlaubnis für Mitteilungen. Liefert den neuen Stand. */
export async function setReminderEnabled(userId: string, on: boolean): Promise<boolean> {
  if (on) {
    try {
      const perm = await Notifications.getPermissionsAsync();
      if (perm.status !== 'granted' && (await Notifications.requestPermissionsAsync()).status !== 'granted') return false;
    } catch { return false; }
  }
  try { await AsyncStorage.setItem(enabledKey(userId), on ? '1' : '0'); } catch { /* bleibt aus */ }
  if (!on) await Notifications.cancelScheduledNotificationAsync(REMINDER_ID).catch(() => {});
  return on;
}

/** Nächster Sonntag 10:00 Ortszeit nach `nowMs` (oder heute, wenn es Sonntag vor 10 Uhr ist). Rein. */
export function nextSundayTen(nowMs: number): number {
  const d = new Date(nowMs);
  const add = (7 - d.getDay()) % 7;
  const at = new Date(d.getFullYear(), d.getMonth(), d.getDate() + add, 10, 0, 0, 0).getTime();
  return at > nowMs ? at : new Date(d.getFullYear(), d.getMonth(), d.getDate() + 7, 10, 0, 0, 0).getTime();
}

export interface ReminderDog { name: string; ratio: number; hasGoal: boolean; leftText: string }

/** Text der Erinnerung oder null, wenn kein Hund unter der Schwelle liegt. Rein. */
export function reminderBody(dogs: readonly ReminderDog[], line: (d: ReminderDog) => string): string | null {
  const low = dogs.filter(d => d.hasGoal && d.ratio < REMINDER_THRESHOLD);
  return low.length ? low.map(line).join(' · ') : null;
}

/** Plant die Erinnerung neu (oder löscht sie). Nur wenn eingeschaltet; Fehler sind still. */
export async function syncGoalReminder(
  userId: string, title: string, body: string | null, genericBody: string, nowMs = Date.now(),
): Promise<void> {
  if (!userId || !(await reminderEnabled(userId))) return;
  await Notifications.cancelScheduledNotificationAsync(REMINDER_ID).catch(() => {});
  const at = nextSundayTen(nowMs);
  // Fällt der Termin schon in die nächste Woche (Sonntag nach 10 Uhr), kennt niemand deren
  // Stand: dann ein allgemeiner Text statt veralteter Zahlen.
  const sameWeek = weekStartMs(at) === weekStartMs(nowMs);
  const text = sameWeek ? body : genericBody;
  if (!text) return;
  try {
    await Notifications.scheduleNotificationAsync({
      identifier: REMINDER_ID,
      content: { title, body: text, sound: false, data: { type: 'gassi' } },
      trigger: { type: 'date', date: new Date(at) } as unknown as Notifications.NotificationTriggerInput,
    });
  } catch { /* Erinnerung ist Komfort */ }
}
