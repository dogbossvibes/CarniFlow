import React from 'react';
import renderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { offeredPeriods, offeredTiers, visiblePackages } from '../ClubPurchaseScreen';
import { ClubPurchaseEntry } from '../ClubPurchaseEntry';
import { GroupClubCard } from '@/features/training-groups/GroupClubCard';
import { parseGroupClub, parseGroupClubLastPlan } from '@/features/subscription/clubPlan';
import { clubProductInfo, clubRank } from '@/features/subscription/clubProducts';
import type { ClubPackage } from '@/lib/purchases';

const mockPush = jest.fn();
let mockPackages: unknown[] = [];
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush }), useLocalSearchParams: () => ({}) }));
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@expo/vector-icons', () => ({ Ionicons: 'Ionicons' }));
jest.mock('react-native-safe-area-context', () => ({ SafeAreaView: 'SafeAreaView' }));
jest.mock('@/components/ui/AnyvoButton', () => ({ AnyvoButton: 'AnyvoButton' }));
jest.mock('@/components/ui/AnyvoCard', () => ({ AnyvoCard: ({ children }: { children: React.ReactNode }) => children }));
jest.mock('@/features/contacts/ContactScreenHeader', () => ({ ContactScreenHeader: 'ContactScreenHeader' }));
jest.mock('@/hooks/useSession', () => ({ useSession: () => ({ user: { id: 'u1', user_metadata: {} } }) }));
jest.mock('@/i18n', () => ({ getLocale: () => 'de', useT: () => ({ t: (k: string) => k }) }));
jest.mock('@/i18n/format', () => ({ formatDate: () => '1. Juni 2027' }));
jest.mock('../i18n', () => ({ useClubHubT: () => (k: string, p?: Record<string, unknown>) => (p ? `${k}:${JSON.stringify(p)}` : k) }));
jest.mock('../clubStore', () => ({ useClubPackages: () => ({ packages: mockPackages, loading: false }), loadClubPackages: async () => mockPackages, openStoreSubscriptions: async () => true }));

const p = (productId: string, priceString = 'CHF 1'): ClubPackage => {
  const info = clubProductInfo(productId)!;
  return { id: productId, productId, tier: info.tier, seats: info.seats, period: info.period, priceString, raw: {} };
};

let tree: ReactTestRenderer;
afterEach(() => { act(() => tree?.unmount()); jest.clearAllMocks(); });
const buttons = () => tree.root.findAll(n => (n.type as unknown) === 'AnyvoButton');

describe('Produkte und Auswahl', () => {
  it('Rang: Verein Plus über Verein, dann Plätze', () => {
    expect(clubRank({ tier: 'club', seats: 20 })).toBeLessThan(clubRank({ tier: 'club_plus', seats: 15 }));
    expect(clubRank({ tier: 'club', seats: 6 })).toBeLessThan(clubRank({ tier: 'club', seats: 12 }));
    expect(clubProductInfo('anyvo_clubplus_30:yearly')).toEqual({ tier: 'club_plus', seats: 30, key: 'clubplus_30', period: 'yearly' });
    expect(clubProductInfo('anyvo_active_monthly_10')).toBeNull();
  });
  it('zeigt nur Pakete der gewählten Stufe und Laufzeit, nach Plätzen', () => {
    const all = ['anyvo_club_20_monthly', 'anyvo_club_6_monthly', 'anyvo_club_6_yearly', 'anyvo_clubplus_15_monthly'].map(id => p(id));
    expect(visiblePackages(all, 'club', 'monthly').map(x => x.seats)).toEqual([6, 20]);
    expect(visiblePackages(all, 'club_plus', 'yearly')).toEqual([]);
    expect(offeredPeriods(all)).toEqual(['monthly', 'yearly']);
    expect(offeredPeriods(all.filter(x => x.period === 'monthly'))).toEqual(['monthly']);
    expect(offeredPeriods([])).toEqual([]);
  });
  it('nur Verein Plus im Store (ab 09.12.): Plus 6 bekannt, keine Stufen-Wahl', () => {
    expect(clubProductInfo('anyvo_clubplus_6_monthly')).toEqual({ tier: 'club_plus', seats: 6, key: 'clubplus_6', period: 'monthly' });
    expect(clubProductInfo('anyvo_clubplus_6:yearly')?.seats).toBe(6);
    expect(clubRank({ tier: 'club_plus', seats: 6 })).toBeLessThan(clubRank({ tier: 'club_plus', seats: 15 }));
    const plus = ['anyvo_clubplus_60_monthly', 'anyvo_clubplus_6_monthly', 'anyvo_clubplus_15_monthly', 'anyvo_clubplus_30_monthly'].map(id => p(id));
    expect(offeredTiers(plus)).toEqual(['club_plus']);
    expect(visiblePackages(plus, 'club_plus', 'monthly').map(x => x.seats)).toEqual([6, 15, 30, 60]);
    expect(offeredTiers([...plus, p('anyvo_club_6_monthly')])).toEqual(['club', 'club_plus']);
  });
});

describe('Einstieg im Vereinshub', () => {
  it('ohne Store-Produkte: weiter «Verein anmelden» per Mail', () => {
    mockPackages = [];
    act(() => { tree = renderer.create(<ClubPurchaseEntry groupId={null} />); });
    expect(buttons().map(b => b.props.label)).toEqual(['register']);
  });
  it('mit Store-Produkten: Kaufblatt öffnen, bestehende Gruppe mitgeben', () => {
    mockPackages = [p('anyvo_club_6_monthly')];
    act(() => { tree = renderer.create(<ClubPurchaseEntry groupId="g1" groupTitle="KV Muster" compact />); });
    const [b] = buttons();
    expect(b.props.label).toBe('buyStart');
    act(() => b.props.onPress());
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/club-purchase', params: { groupId: 'g1', title: 'KV Muster' } });
  });
});

describe('Status aus dem Server', () => {
  it('Quelle und Kündigungsvermerk nur mit gültigen Werten', () => {
    expect(parseGroupClub({ club: { tier: 'club', mySeat: true, source: 'store', cancelAtPeriodEnd: true } })).toMatchObject({ source: 'store', cancelAtPeriodEnd: true });
    expect(parseGroupClub({ club: { tier: 'club', mySeat: true, source: 'x', cancelAtPeriodEnd: 'yes' } })).toMatchObject({ source: undefined, cancelAtPeriodEnd: undefined });
  });
  it('letzter Plan nur ohne laufenden Plan', () => {
    expect(parseGroupClubLastPlan({ club: null, lastPlan: { tier: 'club_plus', source: 'store', activeUntilMs: 5 } })).toEqual({ tier: 'club_plus', source: 'store', activeUntilMs: 5 });
    expect(parseGroupClubLastPlan({ club: { tier: 'club' }, lastPlan: { tier: 'club' } })).toBeNull();
    expect(parseGroupClubLastPlan({ club: null })).toBeNull();
  });
});

describe('Gruppe: Store-Abo verwalten', () => {
  const base = { tier: 'club' as const, mySeat: true, seatLimit: 6, seatsUsed: 2, activeUntilMs: Date.UTC(2027, 5, 1) };
  it('Besitzer:in mit Store-Abo: Stufe ändern und Abo verwalten', () => {
    const manage = jest.fn(), change = jest.fn();
    act(() => { tree = renderer.create(<GroupClubCard club={{ ...base, source: 'store' }} onManageSubscription={manage} onChangeTier={change} />); });
    expect(buttons().map(b => b.props.label)).toEqual(['changeTier', 'manage']);
  });
  it('Freischaltung von Hand: keine Store-Knöpfe', () => {
    act(() => { tree = renderer.create(<GroupClubCard club={{ ...base, source: 'grant' }} onManageSubscription={jest.fn()} onChangeTier={jest.fn()} />); });
    expect(buttons()).toHaveLength(0);
  });
  it('gekündigt: Hinweis mit Enddatum', () => {
    act(() => { tree = renderer.create(<GroupClubCard club={{ ...base, source: 'store', cancelAtPeriodEnd: true }} />); });
    expect(JSON.stringify(tree.toJSON())).toContain('cancelledUntil');
  });
});
