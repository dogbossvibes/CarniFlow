import { DISCIPLINES, type Discipline } from '@/constants/disciplines';
import { MANTRAIL_CATEGORY } from '@/features/mantrailing/model';
import type { HomeQuickActionId } from '@/stores/homeScreenConfig';
import { SPARTE_QUICK_ACTION } from '@/stores/sparteQuickActions';

// Welche Sparten jemand sieht: Fährte immer, sonst die unter «Meine Sparten» im
// Profil aktiven (profiles.aktive_sparten), «Eigene» zuletzt. Eine Quelle für den
// Training-Tab (components/training/SpartenList) und die Sparten-Schnellzugriffe
// auf der Startseite (17.12.2026).
export function availableSparten(aktive: readonly string[]): Discipline[] {
  return DISCIPLINES.filter(d => {
    if (d.key === 'faehrte' || d.key === 'eigene') return true;
    if (d.key === 'mantrailing') return aktive.includes(MANTRAIL_CATEGORY);
    return aktive.includes(d.label);
  });
}

/**
 * Sparten-Schnellzugriffe, die auf der Startseite wählbar sind: eine Aktion je
 * Sparte aus dem Profil (Reihenfolge wie im Training-Tab). «Eigene» hat keinen
 * Schnellzugriff. Ohne geladenes Profil gilt der Standard (DEFAULT_SPARTEN).
 * «Unterordnung» ist wie «Fährten» immer dabei: Die Kachel gab es schon vor den
 * Sparten-Schnellzugriffen, unabhängig vom Profil. Wer z. B. nur «IGP» oder
 * «Begleithund» aktiv hat, soll sie nicht verlieren.
 */
export function selectableSparteQuickActions(aktive: readonly string[]): HomeQuickActionId[] {
  const available = new Set(availableSparten(aktive).map(d => d.key));
  return DISCIPLINES
    .filter(d => d.key === 'unterordnung' || available.has(d.key))
    .map(d => SPARTE_QUICK_ACTION[d.key])
    .filter((id): id is HomeQuickActionId => !!id);
}
