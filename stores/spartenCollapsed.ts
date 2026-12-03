import { type CollapsedChoice, useStoredCollapsedChoice } from '@/stores/dogListCollapsed';

// ──────────────────────────────────────────────────────────────────────────
// Profil, Karte „Meine Sparten“: gemerkte Wahl ein-/ausgeklappt.
// Lokal pro Konto (AsyncStorage, Key `profile_sparten_collapsed:<userId>`),
// KEINE DB-Änderung; die aktiven Sparten selbst bleiben unberührt.
// Fehlender oder kaputter Wert → Standard.
// ──────────────────────────────────────────────────────────────────────────

export const spartenKeyForUser = (userId?: string | null) => `profile_sparten_collapsed:${userId || 'anon'}`;

// Standard: eingeklappt, sobald mindestens eine Sparte aktiv ist.
// Ohne aktive Sparte immer offen, damit man direkt eine einschalten kann.
export function isSpartenCollapsed(choice: CollapsedChoice | null, activeCount: number): boolean {
  if (activeCount < 1) return false;
  return choice !== 'expanded';
}

export function useSpartenCollapsed(userId: string | null | undefined) {
  return useStoredCollapsedChoice(spartenKeyForUser(userId));
}
