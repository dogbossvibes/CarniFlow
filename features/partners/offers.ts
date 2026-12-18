// Partner-Vorteile (Kooperation Pokusa, 17.12.2026, Mockups pokusa/mockup-*.png).
//
// Reine Daten und Regeln, ohne React und ohne Speicher: so lassen sie sich
// einfach testen. Die App zeigt nur einen Rabattcode für den Shop des Partners
// und öffnet dessen Webseite. Es geht nichts an den Partner (keine Konto-ID im Link).
//
// Wichtig (Apple-Regel 3.1.1): Hier wird nichts in ANYVO freigeschaltet. Die
// 3 Gratismonate Active für Pokusa-Kundschaft laufen nur über Store-Angebotscodes
// (Apple/Google), eingelöst über «Code einlösen» auf der Abo-Seite.

import type { ImageSourcePropType } from 'react-native';
import { isPartnerReleased } from './release';

export type PartnerId = 'pokusa';

export interface PartnerProduct {
  id: string;
  /** Produktname, wie der Partner ihn schreibt (nicht übersetzt). */
  name: string;
  url: string;
  logo: ImageSourcePropType;
  icon: ImageSourcePropType;
}

export interface PartnerOffer {
  id: PartnerId;
  name: string;
  /** Kurzname für knappe Zeilen. */
  shortName: string;
  /** Rabattcode, den ANYVO-Kundschaft im Shop des Partners eingibt. */
  code: string;
  /** Rabatt in Prozent, nur für die Anzeige. */
  percent: number;
  shopUrl: string;
  /** Erster Tag (inklusive) und letzter Tag (inklusive), Format JJJJ-MM-TT. */
  startsOn: string;
  endsOn: string;
  logo: ImageSourcePropType;
  icon: ImageSourcePropType;
  product?: PartnerProduct;
}

// UTM-Kennung: Pokusa sieht in der eigenen Webanalyse, dass Besuche aus ANYVO kommen.
// Enthält bewusst nichts Persönliches.
export const PARTNER_UTM = 'utm_source=anyvo&utm_medium=app&utm_campaign=partner';

export function withUtm(url: string, content?: string): string {
  const hashAt = url.indexOf('#');
  const base = hashAt >= 0 ? url.slice(0, hashAt) : url;
  const hash = hashAt >= 0 ? url.slice(hashAt) : '';
  const sep = base.includes('?') ? '&' : '?';
  const extra = content ? `&utm_content=${encodeURIComponent(content)}` : '';
  return `${base}${sep}${PARTNER_UTM}${extra}${hash}`;
}

export const PARTNER_OFFERS: readonly PartnerOffer[] = [
  {
    id: 'pokusa',
    name: 'Pokusa for Health',
    shortName: 'Pokusa',
    code: 'ANYVO',
    percent: 15,
    shopUrl: 'https://pokusaforhealth.com/',
    // Freischaltung durch die Nutzerin: 18.12.2026, 12:00 Uhr Zürich.
    startsOn: '2026-12-18T12:00:00+01:00',
    endsOn: '2027-12-31',
    logo: require('@/assets/images/partners/pokusa.png'),
    icon: require('@/assets/images/partners/pokusa-icon.png'),
    product: {
      id: 'reboost',
      name: 'Pure Sports ReBoost',
      url: 'https://pokusaforhealth.com/1279-948-pure-sports-reboost-regeneration-fuer-aktive-hunde.html',
      logo: require('@/assets/images/partners/pure-sports.png'),
      icon: require('@/assets/images/partners/pure-sports-icon.png'),
    },
  },
];

/** Lokaler Kalendertag JJJJ-MM-TT (nicht UTC: ein Angebot endet um Mitternacht vor Ort). */
export function localDayKey(now: Date): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function isOfferActive(offer: Pick<PartnerOffer, 'startsOn' | 'endsOn'>, now: Date = new Date()): boolean {
  const day = localDayKey(now);
  // startsOn darf ein Tag (YYYY-MM-DD, ab Tagesbeginn lokal) oder ein Zeitpunkt mit Zeitzone sein
  // (z. B. 2026-12-18T12:00:00+01:00), damit ein Angebot zu einer bestimmten Uhrzeit erscheint.
  const started = offer.startsOn.includes('T')
    ? now.getTime() >= Date.parse(offer.startsOn)
    : day >= offer.startsOn;
  return started && day <= offer.endsOn;
}

export function activeOffers(now: Date = new Date(), offers: readonly PartnerOffer[] = PARTNER_OFFERS): PartnerOffer[] {
  return offers.filter(o => isPartnerReleased(o.id) && isOfferActive(o, now));
}

/** Das Angebot für die Futter-Zeile und den Sport-Tipp (heute nur Pokusa). */
export function primaryOffer(now: Date = new Date(), offers: readonly PartnerOffer[] = PARTNER_OFFERS): PartnerOffer | null {
  return activeOffers(now, offers)[0] ?? null;
}

// ── Sport-Tipp nach dem Training ─────────────────────────────────────────────
// Höchstens einmal in 7 Tagen, ✕ blendet ihn für immer aus, Schalter auf der
// Seite Partner-Vorteile schaltet alle Partner-Tipps aus.
export const SPORT_TIP_INTERVAL_MS = 7 * 24 * 60 * 60 * 1000;

export interface SportTipState {
  tipsEnabled: boolean;
  dismissed: boolean;
  /** Zeitpunkt (ms), an dem der Tipp zuletzt gezeigt wurde, oder null. */
  lastShownAt: number | null;
}

export function shouldShowSportTip(state: SportTipState, nowMs: number): boolean {
  if (!state.tipsEnabled || state.dismissed) return false;
  if (state.lastShownAt == null || !Number.isFinite(state.lastShownAt)) return true;
  // Uhr zurückgestellt (lastShownAt in der Zukunft): lieber nicht zeigen.
  if (state.lastShownAt > nowMs) return false;
  return nowMs - state.lastShownAt >= SPORT_TIP_INTERVAL_MS;
}
