import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { AppState, Linking } from 'react-native';
import {
  PARTNER_OFFERS, PARTNER_UTM, SPORT_TIP_INTERVAL_MS, activeOffers, isOfferActive, localDayKey, primaryOffer,
  shouldShowSportTip, withUtm,
} from '../offers';
import { msUntilNextOfferStart } from '../useActiveOffers';
import { partnerResources } from '../i18n';
import { partnerKeys, readSportTipState, setPartnerTipsEnabled } from '../storage';
import { PartnerHomeCard } from '../components/PartnerHomeCard';
import { PartnerSportTip } from '../components/PartnerSportTip';

const mockPush = jest.fn();
const mockTrack = jest.fn();
// Die echte Freigabe-Liste ist leer (Pokusa zurückgehalten); hier gilt alles als freigegeben,
// damit Zeitraum und Anzeige geprüft werden. Die echte Liste prüft der eigene Test unten.
jest.mock('../release', () => ({ isPartnerReleased: () => true }));
jest.mock('@/lib/session-context', () => ({ useSession: () => ({ user: { id: 'U1' } }) }));
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush }) }));
jest.mock('@expo/vector-icons', () => ({ Ionicons: () => null }));
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k: string) => k }) }));
jest.mock('@/features/training-groups/registerResources', () => ({ registerGroupResources: () => {} }));
jest.mock('@/lib/usageStats', () => ({ trackUsage: (...a: unknown[]) => mockTrack(...a) }));
jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(async () => true) }));

const pokusa = PARTNER_OFFERS[0];

describe('Partner-Angebote: Regeln', () => {
  it('Pokusa-Code ist ANYVO, 15 %, nur Shop-Link ohne persönliche Angaben', () => {
    expect(pokusa.code).toBe('ANYVO');
    expect(pokusa.percent).toBe(15);
    expect(pokusa.shopUrl).toMatch(/^https:\/\/pokusaforhealth\.com\//);
    expect(pokusa.product?.url).toMatch(/^https:\/\/pokusaforhealth\.com\/.*reboost/);
  });

  it('Laufzeit gilt inklusive erstem und letztem Tag (lokale Zeit)', () => {
    const o = { startsOn: '2026-12-17', endsOn: '2027-12-31' };
    expect(isOfferActive(o, new Date(2026, 11, 16, 23, 59))).toBe(false);
    expect(isOfferActive(o, new Date(2026, 11, 17, 0, 0))).toBe(true);
    expect(isOfferActive(o, new Date(2027, 11, 31, 23, 59))).toBe(true);
    expect(isOfferActive(o, new Date(2028, 0, 1, 0, 0))).toBe(false);
    const noon = { startsOn: '2026-12-18T12:00:00+01:00', endsOn: '2027-12-31' };
    expect(isOfferActive(noon, new Date(Date.parse('2026-12-18T11:59:00+01:00')))).toBe(false);
    expect(isOfferActive(noon, new Date(Date.parse('2026-12-18T12:00:00+01:00')))).toBe(true);
    expect(activeOffers(new Date(Date.parse('2026-12-17T22:00:00+01:00')))).toHaveLength(0);
    expect(activeOffers(new Date(Date.parse('2026-12-18T12:30:00+01:00')))).toHaveLength(1);
    expect(localDayKey(new Date(2027, 0, 5))).toBe('2027-01-05');
  });

  it('ohne laufendes Angebot gibt es nichts zu zeigen', () => {
    expect(activeOffers(new Date(2030, 0, 1))).toEqual([]);
    expect(primaryOffer(new Date(2030, 0, 1))).toBeNull();
    expect(primaryOffer(new Date(2027, 5, 1))?.id).toBe('pokusa');
  });

  it('UTM-Kennung: an Pfad oder Query anhängen, Anker bleibt am Ende, nie eine Konto-ID', () => {
    expect(withUtm('https://x.com/a')).toBe(`https://x.com/a?${PARTNER_UTM}`);
    expect(withUtm('https://x.com/a?b=1', 'reboost_training')).toBe(`https://x.com/a?b=1&${PARTNER_UTM}&utm_content=reboost_training`);
    expect(withUtm('https://x.com/p.html#/1-inhalt_g-150_g')).toBe(`https://x.com/p.html?${PARTNER_UTM}#/1-inhalt_g-150_g`);
    expect(PARTNER_UTM).not.toMatch(/user|uid|id=/i);
  });

  it('Sport-Tipp: höchstens alle 7 Tage, nie nach ✕ oder mit Schalter aus', () => {
    const now = 10 * SPORT_TIP_INTERVAL_MS;
    const on = { tipsEnabled: true, dismissed: false, lastShownAt: null };
    expect(shouldShowSportTip(on, now)).toBe(true);
    expect(shouldShowSportTip({ ...on, lastShownAt: now - SPORT_TIP_INTERVAL_MS + 1 }, now)).toBe(false);
    expect(shouldShowSportTip({ ...on, lastShownAt: now - SPORT_TIP_INTERVAL_MS }, now)).toBe(true);
    expect(shouldShowSportTip({ ...on, lastShownAt: now + 1000 }, now)).toBe(false);
    expect(shouldShowSportTip({ ...on, dismissed: true }, now)).toBe(false);
    expect(shouldShowSportTip({ ...on, tipsEnabled: false }, now)).toBe(false);
  });

  it('Texte: alle 5 Sprachen vollständig, gleiche Platzhalter, keine Wirkversprechen', () => {
    const keys = Object.keys(partnerResources.de) as (keyof typeof partnerResources.de)[];
    const ph = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort();
    for (const lang of ['gsw', 'en', 'fr', 'it'] as const) {
      const dict = partnerResources[lang];
      expect(Object.keys(dict).sort()).toEqual([...keys].sort());
      for (const k of keys) {
        expect(dict[k].trim()).not.toBe('');
        expect([lang, k, ph(dict[k])]).toEqual([lang, k, ph(partnerResources.de[k])]);
      }
    }
    for (const lang of ['de', 'gsw', 'en', 'fr', 'it'] as const) {
      const all = Object.values(partnerResources[lang]).join(' ');
      expect(all).not.toMatch(/Regeneration|Müdigkeit|Muskel|fatigue|muscle|fatica|muscol|unterstützt/i);
      expect(all).not.toMatch(/ß/);
    }
  });
});

describe('Speicher: nur Anzeige-Merker pro Konto', () => {
  beforeEach(() => AsyncStorage.clear());
  it('Schalter aus/an und Zustand lesen', async () => {
    expect(await readSportTipState('U1')).toEqual({ tipsEnabled: true, dismissed: false, lastShownAt: null });
    await setPartnerTipsEnabled('U1', false);
    expect((await readSportTipState('U1')).tipsEnabled).toBe(false);
    expect((await readSportTipState('U2')).tipsEnabled).toBe(true);
    await setPartnerTipsEnabled('U1', true);
    expect(await AsyncStorage.getItem(partnerKeys.tipsOff('U1'))).toBeNull();
  });
});

describe('Startseiten-Hinweis und Sport-Tipp', () => {
  let tree: ReturnType<typeof TestRenderer.create>;
  beforeEach(async () => {
    await AsyncStorage.clear(); mockPush.mockReset(); mockTrack.mockReset();
    jest.useFakeTimers({ now: new Date(2027, 2, 1, 10, 0), doNotFake: ['nextTick', 'setImmediate'] });
  });
  afterEach(() => { act(() => tree?.unmount()); jest.useRealTimers(); });
  const byLabel = (l: string) => tree.root.findAll(n => n.props.accessibilityLabel === l && typeof n.props.onPress === 'function')[0];

  it('Startseite: einmal sichtbar, ✕ blendet dauerhaft aus', async () => {
    await act(async () => { tree = TestRenderer.create(<PartnerHomeCard />); });
    expect(byLabel('close')).toBeDefined();
    await act(async () => byLabel('close').props.onPress());
    expect(tree.toJSON()).toBeNull();
    expect(await AsyncStorage.getItem(partnerKeys.homeSeen('U1'))).not.toBeNull();
    act(() => tree.unmount());
    await act(async () => { tree = TestRenderer.create(<PartnerHomeCard />); });
    expect(tree.toJSON()).toBeNull();
  });

  it('Startseite: erscheint zum Startzeitpunkt und beim Zurückkehren ohne Neustart der App', async () => {
    const start = Date.parse('2026-12-18T12:00:00+01:00');
    expect(msUntilNextOfferStart(start - 60_000)).toBe(60_000);
    expect(msUntilNextOfferStart(start)).toBeNull();
    expect(msUntilNextOfferStart(start - 2 * 86_400_000)).toBeNull();
    // offen gelassen: der Zeitpunkt wird im Vordergrund erreicht
    jest.setSystemTime(start - 60_000);
    await act(async () => { tree = TestRenderer.create(<PartnerHomeCard />); });
    expect(tree.toJSON()).toBeNull();
    await act(async () => { jest.advanceTimersByTime(61_000); });
    expect(byLabel('close')).toBeDefined();
    act(() => tree.unmount());
    // aus dem Hintergrund zurückgeholt (Timer ruhen dort)
    let front: (s: string) => void = () => {};
    jest.spyOn(AppState, 'addEventListener').mockImplementationOnce(((_e: string, cb: (s: string) => void) => { front = cb; return { remove: jest.fn() }; }) as never);
    jest.setSystemTime(start - 3 * 86_400_000);
    await act(async () => { tree = TestRenderer.create(<PartnerHomeCard />); });
    expect(tree.toJSON()).toBeNull();
    jest.setSystemTime(start + 60_000);
    await act(async () => { front('active'); });
    expect(byLabel('close')).toBeDefined();
  });

  it('Startseite: «Ansehen» öffnet Partner-Vorteile', async () => {
    await act(async () => { tree = TestRenderer.create(<PartnerHomeCard />); });
    await act(async () => byLabel('homeCta: title').props.onPress());
    expect(mockPush).toHaveBeenCalledWith('/partner-vorteile');
  });

  it('Sport-Tipp: erscheint, dann eine Woche nicht; Tippen öffnet Produkt mit UTM', async () => {
    const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    await act(async () => { tree = TestRenderer.create(<PartnerSportTip context="training" />); });
    const link = tree.root.findAll(n => n.props.accessibilityRole === 'link' && typeof n.props.onPress === 'function')[0];
    expect(link).toBeDefined();
    await act(async () => link.props.onPress());
    expect(open).toHaveBeenCalledWith(expect.stringContaining('utm_source=anyvo'));
    expect(open.mock.calls[0][0]).toContain('utm_content=reboost_training');
    expect(mockTrack).toHaveBeenCalledWith('feature_used', 'partner_product');
    act(() => tree.unmount());
    await act(async () => { tree = TestRenderer.create(<PartnerSportTip context="training" />); });
    expect(tree.toJSON()).toBeNull();
    open.mockRestore();
  });

  it('Sport-Tipp: ✕ blendet für immer aus', async () => {
    await act(async () => { tree = TestRenderer.create(<PartnerSportTip context="zughund" />); });
    await act(async () => byLabel('tipClose').props.onPress());
    expect(tree.toJSON()).toBeNull();
    expect((await readSportTipState('U1')).dismissed).toBe(true);
  });
});

describe('Freigabe durch die Nutzerin', () => {
  it('Pokusa ist zurückgehalten: ohne Eintrag in RELEASED_PARTNER_IDS kein Angebot, auch nach dem Startzeitpunkt', () => {
    const real = jest.requireActual('../release') as typeof import('../release');
    expect(real.RELEASED_PARTNER_IDS).not.toContain('pokusa');
    expect(real.isPartnerReleased('pokusa')).toBe(false);
  });
});
