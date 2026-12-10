import AsyncStorage from '@react-native-async-storage/async-storage';
import { memberWelcomeKey } from './model';

// Mitglied-Willkommen (Verein Plus) einmal pro Konto und Gruppe, nur auf dem Gerät gemerkt.
// «Gesehen» wird erst gespeichert, wenn die Seite wirklich angezeigt wird (markMemberWelcomeSeen
// beim Öffnen der Seite). Die Sperre im Speicher verhindert, dass die Seite in derselben
// App-Sitzung doppelt geöffnet wird, solange der Merker noch nicht geschrieben ist.
// Schlüssel unverändert (anyvo.clubPlusWelcome.v1:<uid>:<group>), bestehende Merker gelten weiter.

const opened = new Set<string>();

/** true, wenn die Seite jetzt geöffnet werden soll; merkt sich nichts dauerhaft. */
export async function shouldShowMemberWelcome(userId: string, groupId: string): Promise<boolean> {
  const key = memberWelcomeKey(userId, groupId);
  if (opened.has(key)) return false;
  try {
    return !await AsyncStorage.getItem(key);
  } catch {
    return false;
  }
}

/** Unmittelbar vor dem Öffnen: sperrt ein zweites Öffnen; false = schon geöffnet. */
export function claimMemberWelcome(userId: string, groupId: string): boolean {
  const key = memberWelcomeKey(userId, groupId);
  if (opened.has(key)) return false;
  opened.add(key);
  return true;
}

/** Beim Anzeigen der Willkommensseite: dauerhaft als gesehen merken. */
export async function markMemberWelcomeSeen(userId: string, groupId: string): Promise<void> {
  const key = memberWelcomeKey(userId, groupId);
  opened.add(key);
  try { await AsyncStorage.setItem(key, '1'); } catch { /* nächstes Mal erneut */ }
}

/** Nur für Tests. */
export function resetMemberWelcomeLockForTests(): void {
  opened.clear();
}
