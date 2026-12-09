/**
 * Vereins-Abo (Spec 6, Teil B1): Store-Produkte der Abo-Gruppe «Verein».
 *
 * Diese Produkte gehören NIE zum persönlichen Abo (Newbie/Active/Founder/Trainer).
 * Die persönliche Server-Prüfung überspringt sie vollständig, damit ein Vereinskauf
 * das persönliche Abo derselben Person weder ändert noch blockiert.
 * Stufe und Plätze kommen nur aus dieser Tabelle (nie aus der App); B2 nutzt sie.
 *
 * IDs laut Entscheid E1 vom 2026-12-04 (docs/specs/phase2/06-vereins-abo.md, Abschnitt 3).
 * Apple: `anyvo_club_6_monthly` …; Google: Abo `anyvo_club_6` mit Basisplan `monthly`/`yearly`,
 * in RevenueCat als `anyvo_club_6:monthly`. Die Liste in features/subscription/clubProducts.ts
 * muss gleich bleiben (Test prüft das).
 *
 * Angebot ab 09.12.2026: nur Verein Plus 6/15/30/60 (Entscheid Nutzerin). Die Stufen «Verein»
 * (club_6/12/20) bleiben als Reserve erkannt, werden aber nicht im Store angeboten.
 */
export type ClubTier = 'club' | 'club_plus';
export type ClubPeriod = 'monthly' | 'yearly';
export type ClubProduct = { tier: ClubTier; seatLimit: number; period: ClubPeriod };

/** Entitlement in RevenueCat, an dem nur die Vereinsprodukte hängen. */
export const CLUB_ENTITLEMENT = 'club';

const STEPS: { tier: ClubTier; key: string; seatLimit: number }[] = [
  { tier: 'club', key: 'club_6', seatLimit: 6 },
  { tier: 'club', key: 'club_12', seatLimit: 12 },
  { tier: 'club', key: 'club_20', seatLimit: 20 },
  { tier: 'club_plus', key: 'clubplus_6', seatLimit: 6 },
  { tier: 'club_plus', key: 'clubplus_15', seatLimit: 15 },
  { tier: 'club_plus', key: 'clubplus_30', seatLimit: 30 },
  { tier: 'club_plus', key: 'clubplus_60', seatLimit: 60 },
];

export const CLUB_PRODUCTS: Readonly<Record<string, ClubProduct>> = Object.freeze(
  Object.fromEntries(STEPS.flatMap(({ tier, key, seatLimit }) =>
    (['monthly', 'yearly'] as const).flatMap((period) => [
      [`anyvo_${key}_${period}`, { tier, seatLimit, period }],
      [`anyvo_${key}:${period}`, { tier, seatLimit, period }],
    ]))),
);

/** Exakter Treffer, kein Präfix-Raten: unbekannte Produkte bleiben fail-closed. */
export function clubProductOf(productId: unknown): ClubProduct | null {
  return typeof productId === 'string' && Object.hasOwn(CLUB_PRODUCTS, productId) ? CLUB_PRODUCTS[productId] : null;
}

export function isClubProduct(productId: unknown): boolean {
  return clubProductOf(productId) !== null;
}
