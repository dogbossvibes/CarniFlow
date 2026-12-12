import { loadDocumentDraft, saveDocumentDraft } from '@/features/training/documentation/draft';
import { classById, classesFor, type RingSport, type Rulebook } from './catalog';

// Zuletzt gewähltes Regelwerk (Obedience) und Klasse je Hund und Sparte. Nur eine
// Anzeige-Einstellung auf diesem Gerät; ohne Eintrag gilt Schweiz (SKG) und die
// erste Klasse. Kein Kundendatum: Verlust würde nur die Vorauswahl zurücksetzen.

export interface RingPrefs { rulebook: Rulebook; classes: Record<string, string> }
export const DEFAULT_PREFS: RingPrefs = { rulebook: 'ch', classes: {} };

const key = (owner: string) => `ring_prefs_v1:${encodeURIComponent(owner)}`;

export function parsePrefs(raw: unknown): RingPrefs {
  const o = raw && typeof raw === 'object' ? raw as Record<string, unknown> : {};
  const rulebook: Rulebook = o.rulebook === 'vdh' || o.rulebook === 'fci' ? o.rulebook : 'ch';
  const classes: Record<string, string> = {};
  if (o.classes && typeof o.classes === 'object') {
    for (const [k, v] of Object.entries(o.classes as Record<string, unknown>)) {
      if (typeof v === 'string' && classById(v)) classes[k] = v;
    }
  }
  return { rulebook, classes };
}

export async function loadPrefs(owner: string): Promise<RingPrefs> {
  try { return parsePrefs(await loadDocumentDraft<unknown>(key(owner))); } catch { return DEFAULT_PREFS; }
}

export function savePrefs(owner: string, prefs: RingPrefs): Promise<void> {
  return saveDocumentDraft(key(owner), prefs).catch(() => {});
}

/** Gewählte Klasse für Hund + Sparte; passt sie nicht zum Regelwerk, die gleichwertige oder erste. */
export function chosenClass(prefs: RingPrefs, sport: RingSport, dogId: string | null, lastUsed?: string | null): string {
  const list = classesFor(sport, prefs.rulebook);
  const saved = dogId ? prefs.classes[`${sport}:${dogId}`] : undefined;
  if (saved && list.some(c => c.id === saved)) return saved;
  // Beginners CH ↔ VDH: beim Wechsel des Regelwerks die Beginners-Klasse behalten.
  if (saved && classById(saved)?.id.includes('beginner')) {
    const b = list.find(c => c.id.includes('beginner'));
    if (b) return b.id;
  }
  // Ohne Auswahl: die zuletzt trainierte Klasse dieses Hundes, sonst die erste.
  if (lastUsed && list.some(c => c.id === lastUsed)) return lastUsed;
  return list[0].id;
}
