// «Ganzer Fortschritt» (Agility, Obedience, Mondioring): Entscheid der Nutzerin 2026-12-15.
// Newbie sieht auf der Fortschritts-Seite nur die neuesten Trainings, Active (und alles,
// was isPro ergibt: Founder, Trainer, Verein Plus, Lifetime) sieht alle.
// Nur eine Ansicht: Es wird nichts gelöscht oder verändert, alle Trainings bleiben
// gespeichert und erscheinen nach einem Upgrade sofort wieder im Fortschritt.
export const NEWBIE_PROGRESS_SESSIONS = 3;

/** Trainings für die Fortschritts-Seite. Erwartet die Liste neueste zuerst. */
export function progressSessionsFor<T>(sessions: readonly T[], isPro: boolean): T[] {
  return isPro ? [...sessions] : sessions.slice(0, NEWBIE_PROGRESS_SESSIONS);
}
