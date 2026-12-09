import { PRODUCT_IDS, yearlyFreeMonths } from '@/features/subscription/plans';

// Einmaliger Hinweis «Neu: Active jährlich» für bestehende Active-Monatszahler:innen
// (Wunsch der Nutzerin 09.12.2026, Mockup freigegeben). Rein lokal pro Konto
// (AsyncStorage), keine DB, keine Push-Nachricht.
export const yearlyNoticeKey = (userId: string) => `active_yearly_notice_seen:${userId}`;

export interface YearlyNoticeInput {
  seen: boolean;
  storePlan: string | null;              // frisch aus dem Store (getCurrentStoreSubscription)
  currentProduct: string | null;          // kanonische Produkt-ID des eigenen Abos
  monthlyPrice: unknown;
  yearlyPrice: unknown;
  hasYearlyPackage: boolean;
}

/** Zeigen nur bei Active monatlich, Jahrespaket im Angebot und echtem Rabatt. Sonst null. */
export function yearlyNoticeFreeMonths(i: YearlyNoticeInput): number | null {
  if (i.seen || !i.hasYearlyPackage) return null;
  if (i.storePlan !== 'active' || i.currentProduct !== PRODUCT_IDS.activeMonthly) return null;
  const months = yearlyFreeMonths(i.monthlyPrice, i.yearlyPrice);
  return months != null && months >= 1 ? months : null;
}
