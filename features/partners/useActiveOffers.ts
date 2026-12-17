import { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { activeOffers, PARTNER_OFFERS, type PartnerOffer } from './offers';

/** Millisekunden bis zum nächsten Angebotsstart mit Uhrzeit (höchstens 24 h voraus), sonst null. */
export function msUntilNextOfferStart(now: number = Date.now(), offers: readonly Pick<PartnerOffer, 'startsOn'>[] = PARTNER_OFFERS): number | null {
  const waits = offers
    .filter(o => o.startsOn.includes('T'))
    .map(o => Date.parse(o.startsOn) - now)
    .filter(ms => ms > 0 && ms <= 86_400_000);
  return waits.length ? Math.min(...waits) : null;
}

const same = (a: PartnerOffer[], b: PartnerOffer[]) => a.length === b.length && a.every((o, i) => o === b[i]);

/** Gerade gültige Partner-Angebote. Rechnet neu, wenn die App wieder vorne ist oder der
 * Startzeitpunkt erreicht wird: Startseite und Profil bleiben sonst auf dem alten Stand. */
export function useActiveOffers(): PartnerOffer[] {
  const [offers, setOffers] = useState<PartnerOffer[]>(() => activeOffers());
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const plan = () => {
      if (timer) clearTimeout(timer);
      const wait = msUntilNextOfferStart();
      timer = wait === null ? null : setTimeout(refresh, wait + 500);
    };
    function refresh() {
      const next = activeOffers();
      setOffers(prev => (same(prev, next) ? prev : next));
      plan();
    }
    plan();
    const sub = AppState.addEventListener('change', state => { if (state === 'active') refresh(); });
    return () => { if (timer) clearTimeout(timer); sub.remove(); };
  }, []);
  return offers;
}
