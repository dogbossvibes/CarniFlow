import { clubOfferSummary, CLUB_OFFER_FALLBACK_SEATS } from '../clubOffer';
import type { ClubPackage } from '@/lib/purchases';

const pkg = (tier: ClubPackage['tier'], seats: number, period: ClubPackage['period'], priceString: string): ClubPackage =>
  ({ id: `${tier}_${seats}_${period}`, productId: `${tier}_${seats}_${period}`, tier, seats, period, priceString, raw: null });

describe('Karte «Für Vereine» auf der Pläne-Seite', () => {
  it('ohne Store-Produkte: bekannte Stufen, kein Preis', () => {
    expect(clubOfferSummary([])).toEqual({ seats: [...CLUB_OFFER_FALLBACK_SEATS], fromPrice: null });
  });

  it('zeigt die Plus-Stufen aus dem Store und den Preis der kleinsten Monatsstufe', () => {
    const list = [pkg('club_plus', 30, 'monthly', 'CHF 79.00'), pkg('club_plus', 6, 'yearly', 'CHF 275.00'),
      pkg('club_plus', 6, 'monthly', 'CHF 25.00'), pkg('club', 12, 'monthly', 'CHF 25.00')];
    expect(clubOfferSummary(list)).toEqual({ seats: [6, 30], fromPrice: 'CHF 25.00' });
  });

  it('nur Jahresabos: Stufen ja, aber kein Monatspreis erfunden', () => {
    expect(clubOfferSummary([pkg('club_plus', 15, 'yearly', 'CHF 495.00')])).toEqual({ seats: [15], fromPrice: null });
  });
});
