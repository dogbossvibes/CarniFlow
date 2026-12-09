// Vereins-Abo (Spec 6): Store-Produkte der Abo-Gruppe «Verein» auf dem Gerät.
// Gleiche Liste wie der Server (supabase/functions/_shared/club-products.ts, Test prüft das).
// Diese Produkte gehören nie zum persönlichen Abo: Sie zählen nicht als «aktuelles Abo»
// und werden nie als altes Produkt für einen persönlichen Android-Wechsel benutzt.
// Stufe und Plätze hier nur für die Anzeige; massgeblich ist der Server.
export const CLUB_ENTITLEMENT = 'club';
/** RevenueCat-Offering mit den Vereinspaketen (nicht «Current»). */
export const CLUB_OFFERING = 'verein';

export type ClubTier = 'club' | 'club_plus';
export type ClubPeriod = 'monthly' | 'yearly';
export interface ClubStep { tier: ClubTier; seats: number; key: string }
export interface ClubProductInfo extends ClubStep { period: ClubPeriod }

// Angebot ab 09.12.2026: nur Verein Plus 6/15/30/60. «Verein» (club_*) bleibt als Reserve erkannt.
export const CLUB_STEPS: readonly ClubStep[] = Object.freeze([
  { tier: 'club', seats: 6, key: 'club_6' },
  { tier: 'club', seats: 12, key: 'club_12' },
  { tier: 'club', seats: 20, key: 'club_20' },
  { tier: 'club_plus', seats: 6, key: 'clubplus_6' },
  { tier: 'club_plus', seats: 15, key: 'clubplus_15' },
  { tier: 'club_plus', seats: 30, key: 'clubplus_30' },
  { tier: 'club_plus', seats: 60, key: 'clubplus_60' },
]);
const CLUB_PERIODS: readonly ClubPeriod[] = ['monthly', 'yearly'];

const INFO = new Map<string, ClubProductInfo>(CLUB_STEPS.flatMap(step => CLUB_PERIODS.flatMap(period => [
  [`anyvo_${step.key}_${period}`, { ...step, period }] as const,
  [`anyvo_${step.key}:${period}`, { ...step, period }] as const,
])));

export const CLUB_STORE_PRODUCT_IDS: readonly string[] = Object.freeze([...INFO.keys()]);

/** Exakter Treffer (Apple-ID oder Google `abo:basisplan`), kein Präfix-Raten. */
export function isClubStoreProduct(id: string | null | undefined): boolean {
  return !!id && INFO.has(id);
}

export function clubProductInfo(id: string | null | undefined): ClubProductInfo | null {
  return (id && INFO.get(id)) || null;
}

/** Rang für Auf-/Abstufung: Verein Plus über Verein, dann nach Plätzen. */
export function clubRank(info: Pick<ClubStep, 'tier' | 'seats'>): number {
  return (info.tier === 'club_plus' ? 1000 : 0) + info.seats;
}
