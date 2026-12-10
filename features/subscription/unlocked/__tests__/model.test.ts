import { headline, memberWelcomeKey, parseUnlockedParams, shouldOfferMemberWelcome, unlockedView } from '../model';
import { unlockedParamsForPurchase } from '../purchaseParams';
import { unlockedResources } from '../i18n';

const t = (k: string, v?: Record<string, string | number>) => (unlockedResources.de as Record<string, string>)[k].replace(/\{(\w+)\}/g, (_, n) => String(v?.[n] ?? ''));

describe('Seite «Was du jetzt tun kannst»', () => {
  it('liest Parameter robust und fällt auf Active zurück', () => {
    const p = parseUnlockedParams({ kind: 'quatsch', until: 'x', seats: '-3' });
    expect(p).toMatchObject({ kind: 'active', untilMs: null, seats: null, plus: false, period: null });
  });

  it('Active: Funktionen und drei Startknöpfe, Fertig geht zurück', () => {
    const v = unlockedView(parseUnlockedParams({ kind: 'active', period: 'yearly' }));
    expect(v.activeIncluded).toBe(false);
    expect(v.actions.map(a => a.key)).toEqual(['actDog', 'actOffline', 'actGroup']);
    expect(v.done).toBeNull();
  });

  it('Verein Plus: Active ist dabei, Hinweis auf eigenes Active möglich, Knöpfe zur Gruppe', () => {
    const p = parseUnlockedParams({ kind: 'club', plus: '1', seats: '15', group: 'g1', title: 'Testverein', period: 'monthly', price: 'CHF 45.00' });
    const v = unlockedView(p);
    expect(v.activeIncluded).toBe(true);
    expect(v.canWarnOwnActive).toBe(true);
    expect(v.actions.map(a => a.key)).toEqual(['actInvite', 'actTrainingDay', 'actComputer']);
    expect(v.actions[0].route).toEqual({ pathname: '/groups/[id]', params: { id: 'g1', focus: 'invite' } });
    expect(v.done).toEqual({ pathname: '/club-hub' });
    expect(headline(p, t, () => '')).toEqual({ title: 'Verein Plus 15 ist aktiv', sub: '«Testverein» · Monatlich · CHF 45.00' });
  });

  it('Verein ohne Plus: kein Active-Kasten', () => {
    const v = unlockedView(parseUnlockedParams({ kind: 'club', seats: '6', group: 'g1' }));
    expect(v.activeIncluded).toBe(false);
    expect(v.canWarnOwnActive).toBe(false);
  });

  it('Trainer: Active inklusive, Weg zum Dashboard', () => {
    const v = unlockedView(parseUnlockedParams({ kind: 'trainer' }));
    expect(v.activeIncluded).toBe(true);
    expect(v.done).toEqual({ pathname: '/trainer/dashboard' });
  });

  it('Mitglied: Willkommen mit Gruppennamen, zurück in die Gruppe', () => {
    const p = parseUnlockedParams({ kind: 'member', group: 'g2', title: 'Hundesport' });
    expect(p.plus).toBe(true);
    expect(unlockedView(p).done).toEqual({ pathname: '/groups/[id]', params: { id: 'g2' } });
    expect(headline(p, t, () => '').title).toBe('Willkommen bei «Hundesport»');
  });

  it('Mitglied-Willkommen nur für Plus-Mitglieder mit Platz, nicht für die Leitung', () => {
    expect(shouldOfferMemberWelcome({ tier: 'club_plus', mySeat: true }, false)).toBe(true);
    expect(shouldOfferMemberWelcome({ tier: 'club_plus', mySeat: true }, true)).toBe(false);
    expect(shouldOfferMemberWelcome({ tier: 'club_plus', mySeat: true, seatLimit: 15 }, false)).toBe(false);
    expect(shouldOfferMemberWelcome({ tier: 'club_plus', mySeat: false }, false)).toBe(false);
    expect(shouldOfferMemberWelcome({ tier: 'club', mySeat: true }, false)).toBe(false);
    expect(shouldOfferMemberWelcome(null, false)).toBe(false);
    expect(memberWelcomeKey('u', 'g')).toBe('anyvo.clubPlusWelcome.v1:u:g');
  });

  it('Kaufparameter: Laufzeit aus Produkt, Preis aus Paket, nur künftiges Ablaufdatum', () => {
    const pkgs = [{ productId: 'anyvo_active_yearly', priceString: 'CHF 55.00' }];
    const future = new Date(Date.now() + 86400000).toISOString();
    const p = unlockedParamsForPurchase('active', { productId: 'anyvo_active_yearly', expiration: future }, pkgs);
    expect(p).toMatchObject({ kind: 'active', period: 'yearly', price: 'CHF 55.00' });
    expect(Number(p.until)).toBeGreaterThan(Date.now());
    expect(unlockedParamsForPurchase('trainer', { productId: 'x', expiration: '2000-01-01' }, pkgs)).toEqual({ kind: 'trainer', period: 'monthly' });
  });

  it('alle Sprachen haben dieselben Schlüssel und Platzhalter', () => {
    const keys = Object.keys(unlockedResources.de).sort();
    for (const msgs of Object.values(unlockedResources)) {
      expect(Object.keys(msgs).sort()).toEqual(keys);
      for (const k of keys) {
        const ph = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort();
        expect(ph((msgs as Record<string, string>)[k])).toEqual(ph((unlockedResources.de as Record<string, string>)[k]));
      }
    }
  });
});
