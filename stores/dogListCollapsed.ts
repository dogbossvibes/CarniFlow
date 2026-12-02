import { useCallback, useEffect, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';

// ──────────────────────────────────────────────────────────────────────────
// Training-Tab, Karte „Deine Hunde“: gemerkte Wahl ein-/ausgeklappt.
// Lokal pro Konto (AsyncStorage, Key `training_dog_list_collapsed:<userId>`),
// KEINE DB-Änderung. Fehlender oder kaputter Wert → Standard (null).
// ──────────────────────────────────────────────────────────────────────────

export const keyForUser = (userId?: string | null) => `training_dog_list_collapsed:${userId || 'anon'}`;

export type CollapsedChoice = 'collapsed' | 'expanded';

// Gespeicherten Wert prüfen; alles Unbekannte zählt als „keine Wahl“.
export function parseChoice(raw: unknown): CollapsedChoice | null {
  return raw === 'collapsed' || raw === 'expanded' ? raw : null;
}

// Standard: ab zwei Hunden eingeklappt. Mit einem Hund immer ausgeklappt.
export function isCollapsed(choice: CollapsedChoice | null, dogCount: number): boolean {
  if (dogCount < 2) return false;
  return choice !== 'expanded';
}

export function useDogListCollapsed(userId: string | null | undefined) {
  const uid = userId ?? null;
  // `touched`: Wahl schon in dieser Sitzung getroffen → später fertig geladener
  // Speicherwert überschreibt sie nicht.
  type Loaded = { uid: string | null; choice: CollapsedChoice | null; touched: boolean };
  const [loaded, setLoaded] = useState<Loaded>({ uid, choice: null, touched: false });

  useEffect(() => {
    let alive = true;
    AsyncStorage.getItem(keyForUser(uid))
      .then(raw => parseChoice(raw), () => null)
      .then(choice => {
        if (alive) setLoaded(prev => (prev.uid === uid && prev.touched ? prev : { uid, choice, touched: false }));
      });
    return () => { alive = false; };
  }, [uid]);

  // Wert eines anderen Kontos nie anzeigen (Kontowechsel vor dem Laden).
  const choice = loaded.uid === uid ? loaded.choice : null;

  const setChoice = useCallback((next: CollapsedChoice) => {
    setLoaded({ uid, choice: next, touched: true });
    AsyncStorage.setItem(keyForUser(uid), next).catch(() => { /* best-effort */ });
  }, [uid]);

  return { choice, setChoice };
}
