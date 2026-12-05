// Vereins-Abo (Spec 6, Teil B1): Store-Produkte der Abo-Gruppe «Verein» auf dem Gerät.
// Gleiche Liste wie der Server (supabase/functions/_shared/club-products.ts, Test prüft das).
// Diese Produkte gehören nie zum persönlichen Abo: Sie zählen nicht als «aktuelles Abo»
// und werden nie als altes Produkt für einen Android-Wechsel benutzt.
export const CLUB_ENTITLEMENT = 'club';

const CLUB_STEP_KEYS = ['club_6', 'club_12', 'club_20', 'clubplus_15', 'clubplus_30', 'clubplus_60'] as const;
const CLUB_PERIODS = ['monthly', 'yearly'] as const;

export const CLUB_STORE_PRODUCT_IDS: readonly string[] = Object.freeze(CLUB_STEP_KEYS.flatMap((key) =>
  CLUB_PERIODS.flatMap((period) => [`anyvo_${key}_${period}`, `anyvo_${key}:${period}`])));

const CLUB_SET = new Set(CLUB_STORE_PRODUCT_IDS);

/** Exakter Treffer (Apple-ID oder Google `abo:basisplan`), kein Präfix-Raten. */
export function isClubStoreProduct(id: string | null | undefined): boolean {
  return !!id && CLUB_SET.has(id);
}
