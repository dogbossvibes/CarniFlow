import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { yearlyNoticeFreeMonths, yearlyNoticeKey } from '../yearlyNotice';
import { YearlyOfferCard } from '../components/YearlyOfferCard';

const mockPush = jest.fn();
let mockCaps = { isPro: true, isTrainerModule: false };
let mockStorePlan: string | null = 'active';
let mockProduct: string | null = 'anyvo_active_monthly_10:anyvo-active-monthly-400';
let mockPkgs: { productId: string; priceString: string; raw: unknown }[] = [];
jest.mock('@/hooks/useSession', () => ({ useSession: () => ({ session: { user: { id: 'U1' } } }) }));
jest.mock('@/hooks/useCapabilities', () => ({ useCapabilities: () => mockCaps }));
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush }) }));
jest.mock('@expo/vector-icons', () => ({ Ionicons: () => null }));
jest.mock('@/i18n', () => ({ useT: () => ({ t: (k: string) => k }) }));
jest.mock('@/lib/purchases', () => ({
  ensurePurchasesConfigured: async () => true,
  isPurchaseAccountCurrent: () => true,
  getPackages: async () => mockPkgs,
  getCurrentStoreSubscription: async () => ({ ok: true, plan: mockStorePlan }),
  getActiveStoreProductId: async () => mockProduct,
  canonicalStoreProduct: (id: string) => ({ 'anyvo_active_monthly_10:anyvo-active-monthly-400': 'anyvo_active_monthly_10', 'anyvo_active_monthly_10:yearly': 'anyvo_active_yearly' } as Record<string, string>)[id] ?? id,
}));

const both = () => [
  { productId: 'anyvo_active_monthly_10', priceString: 'CHF 5.00', raw: { product: { price: 5 } } },
  { productId: 'anyvo_active_yearly', priceString: 'CHF 55.00', raw: { product: { price: 55 } } },
];
const base = { seen: false, storePlan: 'active', currentProduct: 'anyvo_active_monthly_10', monthlyPrice: 5, yearlyPrice: 55, hasYearlyPackage: true };

describe('Hinweis «Neu: Active jährlich» – Regel', () => {
  it('nur Active monatlich mit Jahrespaket und echtem Rabatt', () => {
    expect(yearlyNoticeFreeMonths(base)).toBe(1);
    expect(yearlyNoticeFreeMonths({ ...base, seen: true })).toBeNull();
    expect(yearlyNoticeFreeMonths({ ...base, hasYearlyPackage: false })).toBeNull();
    expect(yearlyNoticeFreeMonths({ ...base, currentProduct: 'anyvo_active_yearly' })).toBeNull();
    expect(yearlyNoticeFreeMonths({ ...base, currentProduct: null })).toBeNull();
    for (const p of ['trainer', 'founder_active', null]) expect(yearlyNoticeFreeMonths({ ...base, storePlan: p })).toBeNull();
    expect(yearlyNoticeFreeMonths({ ...base, yearlyPrice: 60 })).toBeNull();
  });
});

describe('YearlyOfferCard', () => {
  let tree: ReturnType<typeof TestRenderer.create>;
  beforeEach(async () => {
    await AsyncStorage.clear();
    mockPush.mockReset(); mockCaps = { isPro: true, isTrainerModule: false };
    mockStorePlan = 'active'; mockProduct = 'anyvo_active_monthly_10:anyvo-active-monthly-400'; mockPkgs = both();
  });
  afterEach(() => act(() => tree?.unmount()));
  const mount = async () => { await act(async () => { tree = TestRenderer.create(<YearlyOfferCard />); }); };
  const byLabel = (l: string) => tree.root.findAll(n => n.props.accessibilityLabel === l && typeof n.props.onPress === 'function')[0];

  it('zeigt sich für Active monatlich; ✕ blendet dauerhaft aus', async () => {
    await mount();
    expect(byLabel('premium.yearlyNoticeCta')).toBeDefined();
    await act(async () => byLabel('premium.yearlyNoticeClose').props.onPress());
    expect(tree.toJSON()).toBeNull();
    expect(await AsyncStorage.getItem(yearlyNoticeKey('U1'))).not.toBeNull();
    act(() => tree.unmount()); await mount();
    expect(tree.toJSON()).toBeNull();
  });
  it('Wechseln öffnet die Abo-Seite und blendet aus', async () => {
    await mount();
    await act(async () => byLabel('premium.yearlyNoticeCta').props.onPress());
    expect(mockPush).toHaveBeenCalledWith('/premium');
    expect(await AsyncStorage.getItem(yearlyNoticeKey('U1'))).not.toBeNull();
  });
  it('nicht ohne Jahrespaket, nicht bei Jahresabo, Trainer oder Newbie', async () => {
    mockPkgs = both().slice(0, 1); await mount(); expect(tree.toJSON()).toBeNull(); act(() => tree.unmount());
    mockPkgs = both(); mockProduct = 'anyvo_active_monthly_10:yearly'; await mount(); expect(tree.toJSON()).toBeNull(); act(() => tree.unmount());
    mockProduct = 'anyvo_active_monthly_10'; mockCaps = { isPro: true, isTrainerModule: true }; await mount(); expect(tree.toJSON()).toBeNull(); act(() => tree.unmount());
    mockCaps = { isPro: false, isTrainerModule: false }; await mount(); expect(tree.toJSON()).toBeNull();
  });
});
