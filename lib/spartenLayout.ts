import AsyncStorage from '@react-native-async-storage/async-storage';

// Reihenfolge und ausgeblendete Sparten der Sparten-Liste im Training-Tab.
//
// Nur eine Anzeige-Einstellung, lokal auf dem Gerät je Benutzerkonto
// (Entscheid Nutzerin 2026-12-02: vorerst kein Konto-Sync, keine DB-Änderung).
// «Ausblenden» versteckt nur die Karte – Trainings, Einträge und das Profil
// (`aktive_sparten`) bleiben unverändert. Fehlt oder ist der gespeicherte Wert
// kaputt, gilt einfach die Standard-Reihenfolge; es wird nie etwas gelöscht.

export interface SpartenLayout {
  order: string[];
  hidden: string[];
}

export const EMPTY_LAYOUT: SpartenLayout = { order: [], hidden: [] };

const KEY_PREFIX = 'anyvo.training.sparten-layout.v1:';
export const layoutKey = (userId: string) => `${KEY_PREFIX}${userId}`;

const strings = (v: unknown): string[] =>
  Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === 'string'))] : [];

export function parseLayout(raw: string | null | undefined): SpartenLayout {
  if (!raw) return EMPTY_LAYOUT;
  try {
    const v = JSON.parse(raw) as { order?: unknown; hidden?: unknown };
    return { order: strings(v?.order), hidden: strings(v?.hidden) };
  } catch {
    return EMPTY_LAYOUT;
  }
}

/**
 * Sortiert die verfügbaren Sparten nach der gespeicherten Reihenfolge.
 * Neue Sparten (noch nicht gespeichert) behalten ihren Standardplatz
 * relativ zueinander und kommen hinter die bekannten. Gespeicherte, aber
 * nicht mehr verfügbare Sparten werden ignoriert (nicht gelöscht).
 */
export function orderKeys(available: readonly string[], layout: SpartenLayout): string[] {
  const known = layout.order.filter(k => available.includes(k));
  const rest = available.filter(k => !known.includes(k));
  return [...known, ...rest];
}

export function visibleKeys(available: readonly string[], layout: SpartenLayout): string[] {
  return orderKeys(available, layout).filter(k => !layout.hidden.includes(k));
}

/** Verschiebt `key` innerhalb der sichtbaren Liste an Position `to`. */
export function moveKey(available: readonly string[], layout: SpartenLayout, key: string, to: number): SpartenLayout {
  const all = orderKeys(available, layout);
  const visible = all.filter(k => !layout.hidden.includes(k));
  const from = visible.indexOf(key);
  if (from < 0) return layout;
  const target = Math.max(0, Math.min(visible.length - 1, to));
  const nextVisible = [...visible];
  nextVisible.splice(from, 1);
  nextVisible.splice(target, 0, key);
  // Ausgeblendete behalten ihren Platz in der Gesamtliste.
  let i = 0;
  const order = all.map(k => (layout.hidden.includes(k) ? k : nextVisible[i++]));
  // Auch gespeicherte, gerade nicht verfügbare Sparten behalten (z. B. Mantrailing im Profil aus).
  const keep = layout.order.filter(k => !order.includes(k));
  return { ...layout, order: [...order, ...keep] };
}

export function hideKey(layout: SpartenLayout, key: string): SpartenLayout {
  return layout.hidden.includes(key) ? layout : { ...layout, hidden: [...layout.hidden, key] };
}

export function showKey(layout: SpartenLayout, key: string): SpartenLayout {
  return { ...layout, hidden: layout.hidden.filter(k => k !== key) };
}

export async function loadLayout(userId: string): Promise<SpartenLayout> {
  try {
    return parseLayout(await AsyncStorage.getItem(layoutKey(userId)));
  } catch {
    return EMPTY_LAYOUT;
  }
}

export async function saveLayout(userId: string, layout: SpartenLayout): Promise<void> {
  try {
    await AsyncStorage.setItem(layoutKey(userId), JSON.stringify(layout));
  } catch {
    // Anzeige-Einstellung: Fehler beim Speichern ist nicht kritisch.
  }
}
