import { useEffect, useSyncExternalStore } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { TranslationKey } from '@/i18n';

// ──────────────────────────────────────────────────────────────────────────
// «Wie lebst du mit deinem Hund?» — Wahl pro Nutzer (12.12.2026).
// Lokal (AsyncStorage), Key `dog_lifestyle:<userId>` — KEINE DB-Migration.
// Gleiches Muster wie stores/onboarding.ts. Die Wahl steuert nur die
// STANDARD-Startseite und den ersten Schritt im Onboarding; sie berührt keine
// Kundendaten und keine gespeicherte Startseiten-Einstellung.
// ──────────────────────────────────────────────────────────────────────────

export type DogLifestyle = 'alltag' | 'sport' | 'beides' | 'trainer';
export const DOG_LIFESTYLES: DogLifestyle[] = ['alltag', 'sport', 'beides', 'trainer'];

// Texte je Wahl (Onboarding, Profil, Einstellung).
export const LIFESTYLE_LABEL: Record<DogLifestyle, { title: TranslationKey; sub: TranslationKey }> = {
  alltag:  { title: 'lifestyle.alltag',  sub: 'lifestyle.alltagSub' },
  sport:   { title: 'lifestyle.sport',   sub: 'lifestyle.sportSub' },
  beides:  { title: 'lifestyle.beides',  sub: 'lifestyle.beidesSub' },
  trainer: { title: 'lifestyle.trainer', sub: 'lifestyle.trainerSub' },
};

export const lifestyleKeyForUser = (userId?: string | null) => `dog_lifestyle:${userId || 'anon'}`;

// Unbekannt/beschädigt → null (= bisheriges Verhalten, wie Hundesport).
export function sanitizeLifestyle(raw: unknown): DogLifestyle | null {
  return typeof raw === 'string' && (DOG_LIFESTYLES as string[]).includes(raw) ? (raw as DogLifestyle) : null;
}

// Braucht diese Wahl die Sparten-Auswahl im Onboarding? Nur «Alltag» nicht.
export function lifestyleNeedsSparten(value: DogLifestyle | null): boolean {
  return value !== 'alltag';
}

// Zeigt die Startseite Alltags-Inhalte (Fälligkeiten, Alltags-Zahlen oben)?
export function lifestyleShowsEveryday(value: DogLifestyle | null): boolean {
  return value === 'alltag' || value === 'beides';
}

let currentUserId: string | null = null;
let hydratedFor: string | null | undefined = undefined;
let state: DogLifestyle | null = null;
// Snapshot als Objekt, damit auch «geladen, aber nichts gewählt» (null → null)
// ein neues Rendern auslöst.
let snapshot: { value: DogLifestyle | null; for: string | null | undefined } = { value: null, for: undefined };
const listeners = new Set<() => void>();
const emit = () => { snapshot = { value: state, for: hydratedFor }; for (const l of listeners) l(); };

async function hydrate(userId: string | null) {
  currentUserId = userId;
  let next: DogLifestyle | null = null;
  try {
    next = sanitizeLifestyle(await AsyncStorage.getItem(lifestyleKeyForUser(userId)));
  } catch { next = null; }
  // Zwischenzeitlicher Nutzerwechsel: veraltetes Ergebnis verwerfen.
  if (currentUserId !== userId) return;
  state = next;
  hydratedFor = userId;
  emit();
}

// Wahl speichern. `userId` ausdrücklich, damit nie unter einem anderen
// (oder «anon») Konto gespeichert wird, auch wenn der Store noch lädt.
export function setDogLifestyle(userId: string, value: DogLifestyle | null) {
  if (currentUserId === userId) {
    state = value;
    hydratedFor = userId;
    emit();
  }
  const key = lifestyleKeyForUser(userId);
  const write = value ? AsyncStorage.setItem(key, value) : AsyncStorage.removeItem(key);
  write.catch(() => { /* best-effort */ });
}

const subscribe = (cb: () => void) => { listeners.add(cb); return () => { listeners.delete(cb); }; };
const getSnapshot = () => snapshot;

// Hook: hydriert pro Nutzer. Vor dem Laden `null` (= bisheriges Verhalten).
export function useDogLifestyle(userId: string | null | undefined): { lifestyle: DogLifestyle | null; hydrated: boolean } {
  const snap = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  useEffect(() => {
    const uid = userId ?? null;
    if (hydratedFor !== uid) void hydrate(uid);
  }, [userId]);
  const hydrated = snap.for === (userId ?? null);
  return { lifestyle: hydrated ? snap.value : null, hydrated };
}

// Nur für Tests: Modulzustand zurücksetzen.
export function __resetDogLifestyleForTests() {
  currentUserId = null;
  hydratedFor = undefined;
  state = null;
  snapshot = { value: null, for: undefined };
}
