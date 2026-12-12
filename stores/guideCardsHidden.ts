import { useEffect, useSyncExternalStore } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';

// ──────────────────────────────────────────────────────────────────────────
// Anleitungs-Karten (Vereinshub, Trainer Hub, Geteilte Hunde, Hundeprofil):
// welche die Person mit «×» ausgeblendet hat. Lokal pro Konto (AsyncStorage,
// Key `guide_cards_hidden:<userId>`), KEINE DB-Änderung, keine Kundendaten.
// Fehlender oder kaputter Wert → alle Karten sichtbar.
// ──────────────────────────────────────────────────────────────────────────

export const GUIDE_CARD_IDS = ['club', 'trainer', 'care-shared', 'care-dog'] as const;
export type GuideCardId = typeof GUIDE_CARD_IDS[number];

export const keyForUser = (userId?: string | null) => `guide_cards_hidden:${userId || 'anon'}`;

/** Nur bekannte, doppelte entfernt. Alles andere zählt nicht. */
export function sanitizeHidden(raw: unknown): GuideCardId[] {
  const out: GuideCardId[] = [];
  if (Array.isArray(raw)) {
    for (const x of raw) if ((GUIDE_CARD_IDS as readonly unknown[]).includes(x) && !out.includes(x as GuideCardId)) out.push(x as GuideCardId);
  }
  return out;
}

let currentUserId: string | null = null;
let hydratedFor: string | null | undefined = undefined;
let state: GuideCardId[] = [];
const listeners = new Set<() => void>();
const emit = () => { for (const l of listeners) l(); };

async function hydrate(userId: string | null) {
  currentUserId = userId;
  try {
    const raw = await AsyncStorage.getItem(keyForUser(userId));
    state = sanitizeHidden(raw ? JSON.parse(raw) : null);
  } catch { state = []; }
  hydratedFor = userId;
  emit();
}

function set(next: GuideCardId[]) {
  state = next;
  emit();
  AsyncStorage.setItem(keyForUser(currentUserId), JSON.stringify(state)).catch(() => { /* best-effort */ });
}

/** «×» an einer Karte. */
export function hideGuideCard(id: GuideCardId) {
  if (!state.includes(id)) set([...state, id]);
}

/** Schalter im Hilfe-Center: an = alle zeigen, aus = alle ausblenden. */
export function setAllGuideCardsVisible(visible: boolean) {
  set(visible ? [] : [...GUIDE_CARD_IDS]);
}

const subscribe = (cb: () => void) => { listeners.add(cb); return () => { listeners.delete(cb); }; };
const getSnapshot = () => state;

/** Ausgeblendete Karten des Kontos. `hydrated` erst true, wenn der Speicher geladen ist. */
export function useGuideCardsHidden(userId: string | null | undefined): { hidden: GuideCardId[]; hydrated: boolean } {
  const hidden = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  useEffect(() => {
    const uid = userId ?? null;
    if (hydratedFor !== uid) void hydrate(uid);
  }, [userId]);
  return { hidden, hydrated: hydratedFor === (userId ?? null) };
}

/** Nur für Tests. */
export function __resetGuideCardsHiddenForTests() {
  currentUserId = null; hydratedFor = undefined; state = []; emit();
}
