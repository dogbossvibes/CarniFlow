import type { AppLocale } from '@/i18n';
import type { AdultSizeClass } from '@/services/weightBodyService';
import { PUPPY_SIZE_RANGES } from '@/features/dogs/puppyGrowth';
import { FCI_BREEDS } from './fciBreeds.generated';
import { BASIC_BREEDS, MIX_BREEDS, MIXED_BREED_ID, OTHER_BREEDS } from './extraBreeds';
import type { BreedEntry, WeightRange } from './types';

// Rassenliste für das Feld «Rasse» (Hund hinzufügen, Profil bearbeiten, Onboarding).
// Wichtig: dogs.breed bleibt Freitext. Die Liste macht nur Vorschläge; gespeichert wird
// der gewählte Name in der App-Sprache, eigene Eingaben bleiben unverändert möglich.

export type { BreedEntry, WeightRange } from './types';
export { MIXED_BREED_ID, UNKNOWN_BREED_ID } from './extraBreeds';

export const ALL_BREEDS: readonly BreedEntry[] = [...BASIC_BREEDS, ...FCI_BREEDS, ...MIX_BREEDS, ...OTHER_BREEDS];

const BY_ID = new Map(ALL_BREEDS.map((entry) => [entry.id, entry]));
const LANGS = ['de', 'fr', 'it', 'en'] as const;

export function getBreed(id: string | null | undefined): BreedEntry | null {
  return id ? BY_ID.get(id) ?? null : null;
}

/** Name in der App-Sprache (Schweizerdeutsch nutzt die deutschen Namen). */
export function breedDisplayName(entry: BreedEntry, locale: AppLocale): string {
  if (locale === 'gsw') return entry.gsw ?? entry.de;
  return entry[locale] ?? entry.de;
}

/** Name ohne Zusatz in Klammern, z. B. für die Elternrassen eines Mischlings. */
export function breedShortName(entry: BreedEntry, locale: AppLocale): string {
  return breedDisplayName(entry, locale).replace(/\s*\([^)]*\)\s*/g, ' ').trim();
}

/** «Mischling» in der App-Sprache. Wird nicht mehr vorbelegt: neue Hunde starten mit leerer Rasse. */
export function defaultBreedName(locale: AppLocale): string {
  return breedDisplayName(BY_ID.get(MIXED_BREED_ID)!, locale);
}

export function normalizeBreedText(text: string): string {
  return text
    .toLowerCase()
    .replace(/ß/g, 'ss')
    .replace(/œ/g, 'oe')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

type Indexed = { entry: BreedEntry; terms: { text: string; words: string[]; lang: string | null }[] };

const INDEX: Indexed[] = ALL_BREEDS.map((entry) => {
  const raw: { text: string; lang: string | null }[] = [
    ...LANGS.map((lang) => ({ text: entry[lang], lang })),
    ...(entry.gsw ? [{ text: entry.gsw, lang: 'gsw' }] : []),
    ...(entry.aliases ?? []).map((text) => ({ text, lang: null })),
  ];
  const seen = new Set<string>();
  const terms: Indexed['terms'] = [];
  for (const item of raw) {
    const text = normalizeBreedText(item.text);
    if (!text || seen.has(`${item.lang}:${text}`)) continue;
    seen.add(`${item.lang}:${text}`);
    terms.push({ text, words: text.split(' '), lang: item.lang });
  }
  return { entry, terms };
});

/** Rangfolge eines Begriffs: -1 genau gleich, 0 Anfang, 1 Wortanfang, 2 irgendwo; null = kein Treffer. */
function termScore(term: Indexed['terms'][number], query: string, tokens: string[]): number | null {
  if (term.text === query) return -1;
  if (term.text.startsWith(query)) return 0;
  if (wordsInOrder(term.words, tokens)) return 1;
  if (tokens.length === 1 && query.length >= 4 && term.text.includes(query)) return 2;
  return null;
}

/** Jedes Suchwort passt auf den Anfang eines eigenen Wortes, in derselben Reihenfolge. */
function wordsInOrder(words: string[], tokens: string[]): boolean {
  let at = 0;
  for (const token of tokens) {
    while (at < words.length && !words[at].startsWith(token)) at += 1;
    if (at >= words.length) return false;
    at += 1;
  }
  return true;
}

const KIND_ORDER: Record<string, number> = { basic: 0, fci: 1, mix: 2, other: 3 };

// Häufige Rassen kommen bei gleich guten Treffern zuerst (sonst alphabetisch),
// z. B. «Pastore» → zuerst Pastore tedesco statt Pastore americano miniatura.
const POPULAR_ORDER = [
  'fci-166', 'fci-15-malinois', 'fci-15', 'fci-122', 'fci-111', 'fci-342', 'fci-297', 'fci-45', 'fci-101', 'fci-253',
  'fci-172', 'fci-86', 'fci-218', 'fci-148', 'fci-345', 'fci-161', 'fci-143', 'fci-147', 'fci-270', 'fci-223',
  'fci-136', 'fci-65', 'fci-208', 'fci-144', 'fci-347', 'fci-190', 'fci-183', 'fci-5', 'fci-235', 'fci-61',
];
const POPULAR = new Map(POPULAR_ORDER.map((id, index) => [id, index]));
const popularity = (id: string) => POPULAR.get(id) ?? POPULAR_ORDER.length;

export type BreedSuggestion = { entry: BreedEntry; name: string; matchedOther: boolean };

/**
 * Vorschläge für die Eingabe. Gesucht wird in allen Sprachen und Suchbegriffen;
 * zuerst kommen Treffer im Namen der App-Sprache, dann Wortanfänge, dann der Rest.
 */
export function searchBreeds(query: string, locale: AppLocale, limit = 8): BreedSuggestion[] {
  const q = normalizeBreedText(query);
  if (!q) return BASIC_BREEDS.map((entry) => ({ entry, name: breedDisplayName(entry, locale), matchedOther: false }));
  const tokens = q.split(' ');
  const ownLang = locale === 'gsw' ? 'de' : locale;
  const hits: { entry: BreedEntry; rank: number; matchedOther: boolean }[] = [];
  for (const { entry, terms } of INDEX) {
    let best: { rank: number; matchedOther: boolean } | null = null;
    for (const term of terms) {
      const score = termScore(term, q, tokens);
      if (score === null) continue;
      const own = term.lang === ownLang || (locale === 'gsw' && term.lang === 'gsw');
      // Eigene Sprache zuerst; Suchbegriffe (Kurzformen) zählen wie die eigene Sprache, aber knapp dahinter.
      const rank = score * 3 + (own ? 0 : term.lang === null ? 1 : 2);
      if (!best || rank < best.rank) best = { rank, matchedOther: !own };
    }
    if (best) hits.push({ entry, ...best });
  }
  hits.sort((a, b) => a.rank - b.rank
    || (popularity(a.entry.id) - popularity(b.entry.id))
    || (KIND_ORDER[a.entry.kind ?? 'fci'] - KIND_ORDER[b.entry.kind ?? 'fci'])
    || breedDisplayName(a.entry, locale).localeCompare(breedDisplayName(b.entry, locale), locale === 'gsw' ? 'de' : locale));
  return hits.slice(0, limit).map(({ entry, matchedOther }) => ({ entry, name: breedDisplayName(entry, locale), matchedOther }));
}

/**
 * Führt einen gespeicherten Freitext (dogs.breed) auf einen Listeneintrag zurück.
 * Passt nur bei genau gleichem Namen oder Suchbegriff in irgendeiner Sprache
 * (Gross-/Kleinschreibung, Akzente und Satzzeichen egal). Sonst null.
 */
export function resolveBreedId(text: string | null | undefined): string | null {
  const q = normalizeBreedText(text ?? '');
  if (!q) return null;
  for (const { entry, terms } of INDEX) {
    if (terms.some((term) => term.text === q)) return entry.id;
  }
  return null;
}

function representativeKg(range: WeightRange | undefined): number | null {
  if (!range) return null;
  const [min, max] = range;
  if (min !== null && max !== null) return (min + max) / 2;
  return min ?? max ?? null;
}

/** Grössenklasse wie in der Welpenkurve: erste Klasse mit min ≤ Gewicht < max. */
export function sizeClassForAdultWeight(kg: number): AdultSizeClass | null {
  if (!Number.isFinite(kg) || kg <= 0) return null;
  for (const [size, range] of Object.entries(PUPPY_SIZE_RANGES) as [AdultSizeClass, { min: number | null; max: number | null }][]) {
    if ((range.min === null || kg >= range.min) && (range.max === null || kg < range.max)) return size;
  }
  return null;
}

/**
 * Vorschlag für die erwartete Endgrösse aus dem Gewicht laut FCI-Standard.
 * Nur Vorauswahl: nie automatisch speichern. Mischling, unbekannte Rasse, Mischungen
 * und Rassen ohne Gewicht im Standard → null (dann bleibt die Auswahl von Hand).
 * Ohne Geschlecht: Angabe für beide, sonst Mittel aus Rüde und Hündin.
 */
export function suggestedAdultSizeClass(breedId: string | null | undefined, sex: 'male' | 'female' | null | undefined): AdultSizeClass | null {
  const weight = getBreed(breedId)?.weightKg;
  if (!weight) return null;
  let kg: number | null = null;
  if (sex) kg = representativeKg(weight[sex]) ?? representativeKg(weight.any);
  else {
    kg = representativeKg(weight.any);
    if (kg === null) {
      const male = representativeKg(weight.male), female = representativeKg(weight.female);
      kg = male !== null && female !== null ? (male + female) / 2 : null;
    }
  }
  return kg === null ? null : sizeClassForAdultWeight(kg);
}

/** Kurzform für dogs.breed (Freitext) → Grössenvorschlag oder null. */
export function suggestedAdultSizeClassForBreedText(text: string | null | undefined, sex: 'male' | 'female' | null | undefined): AdultSizeClass | null {
  return suggestedAdultSizeClass(resolveBreedId(text), sex);
}
