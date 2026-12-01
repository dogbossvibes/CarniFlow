import type { ExamTypeKey } from '@/features/exam-book/catalog';

// Offizielle Prüfungsorganisationen je Land (Konzept Prüfungsplaner, 30.11.2026).
//
// ANYVO ersetzt die offizielle Anmeldung nicht: Es öffnet nur die Seite der Organisation
// im Browser. Keine Schnittstelle, kein Auslesen, keine Daten an die Organisationen.
// Adressen aus einer Websuche vom 30.11.2026, am 30.11.2026 einzeln im Browser geprüft.
// Vor jeder Veröffentlichung erneut prüfen.
// Ids sind dauerhaft (stehen in gespeicherten Plänen) und dürfen nicht umbenannt werden.

export type CountryCode = 'CH' | 'DE' | 'AT' | 'LI' | 'LU' | 'FR' | 'IT' | 'BE' | 'NL' | 'GB' | 'US' | 'OTHER';
export const COUNTRIES: readonly CountryCode[] = ['CH', 'DE', 'AT', 'LI', 'LU', 'FR', 'IT', 'BE', 'NL', 'GB', 'US', 'OTHER'];
export const isCountry = (v: unknown): v is CountryCode => typeof v === 'string' && (COUNTRIES as readonly string[]).includes(v);

/** Was der Knopf tut: online anmelden, Termine ansehen, über den Verein, nur Infos. */
export type OrgLinkKind = 'register' | 'dates' | 'club' | 'info';

export interface ExamOrg {
  id: string;
  country: CountryCode | '*';
  name: string;
  url: string;
  kind: OrgLinkKind;
  /** Prüfungsarten, für die der Link passt; 'all' = alle. */
  examTypes: readonly ExamTypeKey[] | 'all';
}

const WORKING: readonly ExamTypeKey[] = ['igp', 'ifh', 'fh', 'bh'];

export const EXAM_ORGS: readonly ExamOrg[] = [
  { id: 'ch_tkgs', country: 'CH', name: 'TKGS', url: 'https://www.tkgs.ch/de/pruefungswesen', kind: 'register', examTypes: [...WORKING, 'mondioring'] },
  { id: 'ch_tkamo', country: 'CH', name: 'TKAMO', url: 'https://www.tkamo.ch', kind: 'info', examTypes: ['agility', 'obedience'] },
  { id: 'de_dvg', country: 'DE', name: 'DVG', url: 'https://dvg-hundesport.de/home/sportarten/gebrauchshundsport/termine.8a8181bf1fd023de011fd04bef7b002a.de.html', kind: 'dates', examTypes: WORKING },
  { id: 'de_dhv', country: 'DE', name: 'dhv', url: 'https://www.dhv-hundesport.de/termine', kind: 'dates', examTypes: 'all' },
  { id: 'de_sv', country: 'DE', name: 'SV', url: 'https://www.schaeferhunde.de', kind: 'club', examTypes: WORKING },
  { id: 'de_vdh', country: 'DE', name: 'VDH', url: 'https://www.vdh.de/hundesport/vielseitigkeitssport/', kind: 'info', examTypes: WORKING },
  { id: 'at_oekv_gh', country: 'AT', name: 'ÖKV Gebrauchshundesport', url: 'https://gebrauchshundesport.oekv.at/de/termine/', kind: 'dates', examTypes: WORKING },
  { id: 'at_oegv', country: 'AT', name: 'ÖGV', url: 'https://www.oegv.at/termine/oegv-veranstaltungen/', kind: 'dates', examTypes: WORKING },
  { id: 'at_oekv_caniva', country: 'AT', name: 'ÖKV (Caniva)', url: 'https://oekv.caniva.com', kind: 'register', examTypes: 'all' },
];

/** Für jedes Land ohne eigenen Eintrag: dort findet man den nationalen Verband. */
export const FALLBACK_ORG: ExamOrg = {
  id: 'fci_members', country: '*', name: 'FCI', url: 'https://www.fci.be/members/', kind: 'info', examTypes: 'all',
};

export const orgById = (id: string | null | undefined): ExamOrg | null =>
  !id ? null : id === FALLBACK_ORG.id ? FALLBACK_ORG : EXAM_ORGS.find(o => o.id === id) ?? null;

const fits = (o: ExamOrg, examType: string) => o.examTypes === 'all' || (o.examTypes as readonly string[]).includes(examType);

/**
 * Passende Organisationen für Land und Prüfungsart. Passende zuerst, dann die übrigen
 * des Landes. Ohne Eintrag im Land (oder ohne Land): nur der FCI-Rückfall.
 */
export function orgsFor(country: CountryCode | null, examType: string): ExamOrg[] {
  const own = country ? EXAM_ORGS.filter(o => o.country === country) : [];
  if (own.length === 0) return [FALLBACK_ORG];
  return [...own.filter(o => fits(o, examType)), ...own.filter(o => !fits(o, examType))];
}

/** Vorschlag für eine neue Prüfung: die erste passende Organisation, sonst der Rückfall. */
export function suggestedOrg(country: CountryCode | null, examType: string): ExamOrg {
  const list = orgsFor(country, examType);
  return list.find(o => fits(o, examType)) ?? FALLBACK_ORG;
}

/** Nur https-Adressen werden geöffnet oder gespeichert. */
export function cleanUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const t = raw.trim();
  if (!t || t.length > 500 || /\s/.test(t)) return null;
  const withScheme = /^https:\/\//i.test(t) ? t : /^[a-z][a-z0-9+.-]*:/i.test(t) ? null : `https://${t}`;
  if (!withScheme) return null;
  return /^https:\/\/[^/?#\s]+\.[^/?#\s]+/i.test(withScheme) ? withScheme : null;
}
