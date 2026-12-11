import type { ClubPackage } from '@/lib/purchases';

// Karte «Für Vereine» auf der Pläne-Seite: reine Logik, damit sie testbar ist.
// Zeigt nur, was der Store wirklich anbietet. Ohne Store-Produkte (Expo Go, offline,
// noch nicht angelegt) bleiben die bekannten Stufen stehen, aber ohne Preis.

/** Angebotene Stufen laut store-abos-final.md (nur Verein Plus). */
export const CLUB_OFFER_FALLBACK_SEATS: readonly number[] = [6, 15, 30, 60];

export interface ClubOfferSummary {
  seats: number[];
  /** Store-Preis der kleinsten Monatsstufe, z. B. «CHF 25.00». null = unbekannt, dann kein Preis zeigen. */
  fromPrice: string | null;
}

export function clubOfferSummary(packages: readonly ClubPackage[]): ClubOfferSummary {
  const plus = packages.filter(p => p.tier === 'club_plus');
  const pool = plus.length > 0 ? plus : packages;
  const monthly = pool.filter(p => p.period === 'monthly').sort((a, b) => a.seats - b.seats);
  const seats = [...new Set(pool.map(p => p.seats))].sort((a, b) => a - b);
  return {
    seats: seats.length > 0 ? seats : [...CLUB_OFFER_FALLBACK_SEATS],
    fromPrice: monthly.find(p => p.priceString)?.priceString ?? null,
  };
}
