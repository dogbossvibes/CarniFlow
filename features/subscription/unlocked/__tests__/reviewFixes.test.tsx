// Regressionstests zur Review von PR #514/#515 (Seite «Was du jetzt tun kannst»):
// 1. Herabstufung der Vereinsstufe zur Verlängerung: Server-Stufe statt gekaufter Stufe zeigen.
// 2. Mitglied-Willkommen erst beim Anzeigen als gesehen merken, nicht doppelt öffnen.
// 3. Knöpfe führen zur vorhandenen Seite zurück statt sie doppelt zu öffnen.
import React from 'react';
import renderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { clubUnlockedInfo, clubUnlockedParams, serverMatchesClub } from '@/features/club-hub/ClubPurchaseScreen';
import { confirmClubPurchaseStatus } from '@/features/subscription/clubPlan';
import { memberWelcomeKey, parseUnlockedParams, targetBelowInStack, unlockedView } from '../model';
import {
  claimMemberWelcome, markMemberWelcomeSeen, resetMemberWelcomeLockForTests, shouldShowMemberWelcome,
} from '../memberWelcome';
import UnlockedScreen from '../UnlockedScreen';

const mockInvoke = jest.fn();
const mockRpc = jest.fn();
jest.mock('@/lib/supabase', () => ({ supabase: { functions: { invoke: (...a: unknown[]) => mockInvoke(...a) }, rpc: (...a: unknown[]) => mockRpc(...a) } }));

const mockRouter = { replace: jest.fn(), dismissTo: jest.fn(), back: jest.fn(), push: jest.fn(), canGoBack: jest.fn(() => true) };
let mockParams: Record<string, string> = {};
let mockState: { index: number; routes: { name: string; params?: object }[] } = { index: 0, routes: [] };
jest.mock('expo-router', () => ({
  useRouter: () => mockRouter,
  useLocalSearchParams: () => mockParams,
  useNavigation: () => ({ getState: () => mockState }),
}));
jest.mock('@expo/vector-icons', () => ({ Ionicons: 'Ionicons' }));
jest.mock('react-native-safe-area-context', () => ({ SafeAreaView: 'SafeAreaView' }));
jest.mock('@/components/ui/AnyvoButton', () => ({ AnyvoButton: 'AnyvoButton' }));
jest.mock('@/features/contacts/ContactScreenHeader', () => ({ ContactScreenHeader: 'ContactScreenHeader' }));
jest.mock('@/hooks/useSession', () => ({ useSession: () => ({ session: { user: { id: 'u1' } }, user: { id: 'u1', user_metadata: {} } }) }));
jest.mock('@/i18n', () => ({ getLocale: () => 'de', useT: () => ({ t: (k: string) => k }) }));
jest.mock('@/i18n/format', () => ({ formatDate: () => '10. Januar 2027' }));
jest.mock('@/lib/purchases', () => ({ getCurrentStoreSubscription: async () => ({ ok: true, plan: null }) }));
jest.mock('../i18n', () => ({ useUnlockedT: () => (k: string) => k }));
jest.mock('@/features/club-hub/guideI18n', () => ({ useClubGuideT: () => (k: string) => k }));
jest.mock('@/features/club-hub/i18n', () => ({ useClubHubT: () => (k: string) => k }));
jest.mock('@/features/club-hub/clubStore', () => ({ loadClubPackages: async () => [] }));
jest.mock('@/features/club-hub/ClubPurchaseEntry', () => ({ useRegisterByMail: () => () => {} }));

jest.setTimeout(20000);
const flush = () => act(async () => { await Promise.resolve(); await Promise.resolve(); });
let tree: ReactTestRenderer | null = null;
beforeEach(async () => {
  jest.clearAllMocks();
  mockRouter.canGoBack.mockReturnValue(true);
  resetMemberWelcomeLockForTests();
  await AsyncStorage.clear();
});
afterEach(() => { act(() => tree?.unmount()); tree = null; });
const doneButton = () => tree!.root.findAll(n => (n.type as unknown) === 'AnyvoButton')[0];

describe('Befund 1: Stufe nach dem Vereinskauf laut Server', () => {
  const plus60 = { tier: 'club_plus' as const, seats: 60, period: 'monthly' as const, priceString: 'CHF 120' };
  const plus15 = { tier: 'club_plus' as const, seats: 15, period: 'monthly' as const, priceString: 'CHF 45' };
  const future = Date.parse('2027-01-10T10:00:00Z');
  const now = Date.parse('2026-12-11T10:00:00Z');

  it('Herabstufung zur Verlängerung: zeigt die weiter aktive Stufe, nicht die gekaufte', () => {
    const server = { tier: 'club_plus' as const, seatLimit: 60, activeUntilMs: future };
    expect(serverMatchesClub(server, plus15)).toBe(false);
    const info = clubUnlockedInfo(plus15, server);
    expect(info).toEqual({ tier: 'club_plus', seats: 60, period: null, priceString: '', untilMs: future });
    const params = clubUnlockedParams(info, 'g1', 'Testverein', now);
    expect(params).toEqual({ kind: 'club', group: 'g1', title: 'Testverein', plus: '1', seats: '60', until: String(future) });
    expect(params.price).toBeUndefined();
  });

  it('Wechsel von Verein Plus zu Verein zur Verlängerung: Server-Stufe Verein Plus bleibt', () => {
    const info = clubUnlockedInfo({ tier: 'club', seats: 6, period: 'monthly', priceString: 'CHF 20' }, { tier: 'club_plus', seatLimit: 15 });
    expect(clubUnlockedParams(info, 'g1', '', now)).toEqual({ kind: 'club', group: 'g1', plus: '1', seats: '15' });
  });

  it('Server bestätigt die gekaufte Stufe: Seite wie bisher mit Laufzeit und Preis', () => {
    const info = clubUnlockedInfo(plus60, { tier: 'club_plus', seatLimit: 60, activeUntilMs: future });
    expect(clubUnlockedParams(info, 'g1', 'Testverein', now)).toEqual({
      kind: 'club', group: 'g1', title: 'Testverein', plus: '1', seats: '60', period: 'monthly', price: 'CHF 120',
    });
  });

  it('gekündigt: kein «verlängert sich am»', () => {
    const info = clubUnlockedInfo(plus15, { tier: 'club_plus', seatLimit: 60, activeUntilMs: future, cancelAtPeriodEnd: true });
    expect(info.untilMs).toBeUndefined();
  });

  it('wartet beim Stufenwechsel auf die gekaufte Stufe und nimmt sonst die zuletzt gemeldete', async () => {
    mockInvoke.mockResolvedValue({});
    mockRpc.mockResolvedValue({ data: { club: { tier: 'club_plus', mySeat: true, seatLimit: 60 } }, error: null });
    const club = await confirmClubPurchaseStatus('g1', { attempts: 3, delayMs: 0, matches: c => serverMatchesClub(c, plus15) });
    expect(mockRpc).toHaveBeenCalledTimes(3);
    expect(club).toMatchObject({ tier: 'club_plus', seatLimit: 60 });

    mockRpc.mockReset();
    mockRpc
      .mockResolvedValueOnce({ data: { club: { tier: 'club_plus', mySeat: true, seatLimit: 15 } }, error: null })
      .mockResolvedValueOnce({ data: { club: { tier: 'club_plus', mySeat: true, seatLimit: 60 } }, error: null });
    const upgraded = await confirmClubPurchaseStatus('g1', { attempts: 3, delayMs: 0, matches: c => serverMatchesClub(c, plus60) });
    expect(mockRpc).toHaveBeenCalledTimes(2);
    expect(upgraded?.seatLimit).toBe(60);
  });

  it('ohne Plan laut Server: null («wird geprüft»)', async () => {
    mockInvoke.mockResolvedValue({});
    mockRpc.mockResolvedValue({ data: {}, error: null });
    expect(await confirmClubPurchaseStatus('g1', { attempts: 2, delayMs: 0 })).toBeNull();
  });
});

describe('Befund 2: Mitglied-Willkommen erst beim Anzeigen merken', () => {
  const key = memberWelcomeKey('u1', 'g1');

  it('Schlüsselformat unverändert', () => {
    expect(key).toBe('anyvo.clubPlusWelcome.v1:u1:g1');
  });

  it('Prüfen schreibt nichts: Wer die Gruppe vor dem Öffnen verlässt, bekommt die Seite später noch', async () => {
    expect(await shouldShowMemberWelcome('u1', 'g1')).toBe(true);
    expect(await AsyncStorage.getItem(key)).toBeNull();
    expect(await shouldShowMemberWelcome('u1', 'g1')).toBe(true);
  });

  it('kein doppeltes Öffnen in derselben App-Sitzung', async () => {
    expect(claimMemberWelcome('u1', 'g1')).toBe(true);
    expect(claimMemberWelcome('u1', 'g1')).toBe(false);
    expect(await shouldShowMemberWelcome('u1', 'g1')).toBe(false);
    expect(claimMemberWelcome('u1', 'g2')).toBe(true);
  });

  it('bestehender Merker gilt weiter (Altdaten bleiben)', async () => {
    await AsyncStorage.setItem(key, '1');
    expect(await shouldShowMemberWelcome('u1', 'g1')).toBe(false);
    expect(await AsyncStorage.getItem(key)).toBe('1');
  });

  it('die Seite merkt sich «gesehen» beim Anzeigen im Mitglied-Modus', async () => {
    mockParams = { kind: 'member', group: 'g1', title: 'Testverein' };
    await act(async () => { tree = renderer.create(<UnlockedScreen />); });
    await flush();
    expect(await AsyncStorage.getItem(key)).toBe('1');
    resetMemberWelcomeLockForTests();
    expect(await shouldShowMemberWelcome('u1', 'g1')).toBe(false);
  });

  it('andere Seiten (Kauf) setzen keinen Mitglied-Merker', async () => {
    mockParams = { kind: 'club', group: 'g1', plus: '1', seats: '15' };
    await act(async () => { tree = renderer.create(<UnlockedScreen />); });
    await flush();
    expect(await AsyncStorage.getItem(key)).toBeNull();
  });

  it('markMemberWelcomeSeen schreibt genau den bestehenden Schlüssel', async () => {
    await markMemberWelcomeSeen('u1', 'g1');
    expect(await AsyncStorage.getAllKeys()).toEqual([key]);
  });
});

describe('Befund 3: zurück zur vorhandenen Seite statt doppelt öffnen', () => {
  const group = { pathname: '/groups/[id]', params: { id: 'g1' } };

  it('findet die Gruppe unter der Seite (gleiche ID)', () => {
    const state = { index: 1, routes: [{ name: 'groups/[id]', params: { id: 'g1' } }, { name: 'abo-freigeschaltet' }] };
    expect(targetBelowInStack(state, group)).toBe(true);
    expect(targetBelowInStack(state, { pathname: '/groups/[id]', params: { id: 'g1', focus: 'invite' } })).toBe(true);
    expect(targetBelowInStack(state, { pathname: '/groups/[id]', params: { id: 'g2' } })).toBe(false);
  });

  it('nimmt wie dismissTo die letzte Route gleichen Namens', () => {
    const state = { index: 2, routes: [{ name: 'groups/[id]', params: { id: 'g1' } }, { name: 'groups/[id]', params: { id: 'g2' } }, { name: 'abo-freigeschaltet' }] };
    expect(targetBelowInStack(state, group)).toBe(false);
  });

  it('die aktuelle Seite selbst zählt nicht; verschachtelte Navigatoren über das erste Segment', () => {
    expect(targetBelowInStack({ index: 0, routes: [{ name: 'club-hub' }] }, { pathname: '/club-hub' })).toBe(false);
    expect(targetBelowInStack({ index: 1, routes: [{ name: 'club-hub' }, { name: 'abo-freigeschaltet' }] }, { pathname: '/club-hub' })).toBe(true);
    expect(targetBelowInStack({ index: 1, routes: [{ name: 'trainer' }, { name: 'abo-freigeschaltet' }] }, { pathname: '/trainer/dashboard' })).toBe(true);
    expect(targetBelowInStack({ index: 1, routes: [{ name: '(tabs)' }, { name: 'abo-freigeschaltet' }] }, { pathname: '/add-dog' })).toBe(false);
    expect(targetBelowInStack(null, group)).toBe(false);
  });

  it('«Los geht’s» führt zur Gruppe darunter zurück (kein zweiter Eintrag im Verlauf)', async () => {
    mockParams = { kind: 'member', group: 'g1', title: 'Testverein' };
    mockState = { index: 2, routes: [{ name: '(tabs)' }, { name: 'groups/[id]', params: { id: 'g1' } }, { name: 'abo-freigeschaltet' }] };
    await act(async () => { tree = renderer.create(<UnlockedScreen />); });
    act(() => doneButton().props.onPress());
    expect(mockRouter.dismissTo).toHaveBeenCalledWith({ pathname: '/groups/[id]', params: { id: 'g1' } });
    expect(mockRouter.replace).not.toHaveBeenCalled();
    expect(mockRouter.push).not.toHaveBeenCalled();
  });

  it('ohne Gruppe darunter (z. B. Deeplink): Seite ersetzen, nicht stapeln', async () => {
    mockParams = { kind: 'member', group: 'g1' };
    mockState = { index: 1, routes: [{ name: '(tabs)' }, { name: 'abo-freigeschaltet' }] };
    await act(async () => { tree = renderer.create(<UnlockedScreen />); });
    act(() => doneButton().props.onPress());
    expect(mockRouter.replace).toHaveBeenCalledWith({ pathname: '/groups/[id]', params: { id: 'g1' } });
    expect(mockRouter.dismissTo).not.toHaveBeenCalled();
  });

  it('Stufenwechsel aus der Gruppe: «Mitglieder einladen» springt in die vorhandene Gruppe, nicht zur Kaufbestätigung', async () => {
    mockParams = { kind: 'club', group: 'g1', plus: '1', seats: '15' };
    mockState = { index: 2, routes: [{ name: 'club-hub' }, { name: 'groups/[id]', params: { id: 'g1' } }, { name: 'abo-freigeschaltet' }] };
    await act(async () => { tree = renderer.create(<UnlockedScreen />); });
    act(() => tree!.root.find(n => n.props.testID === 'abo-unlocked-actInvite').props.onPress());
    expect(mockRouter.dismissTo).toHaveBeenCalledWith({ pathname: '/groups/[id]', params: { id: 'g1', focus: 'invite' } });
    act(() => doneButton().props.onPress());
    expect(mockRouter.dismissTo).toHaveBeenLastCalledWith({ pathname: '/club-hub' });
    expect(mockRouter.replace).not.toHaveBeenCalled();
  });

  it('Neukauf aus dem Vereinshub: Gruppe ist nicht darunter, wird geöffnet und ersetzt die Seite', async () => {
    mockParams = { kind: 'club', group: 'g9', plus: '1', seats: '15' };
    mockState = { index: 1, routes: [{ name: 'club-hub' }, { name: 'abo-freigeschaltet' }] };
    await act(async () => { tree = renderer.create(<UnlockedScreen />); });
    act(() => tree!.root.find(n => n.props.testID === 'abo-unlocked-actTrainingDay').props.onPress());
    expect(mockRouter.replace).toHaveBeenCalledWith({ pathname: '/groups/[id]', params: { id: 'g9', focus: 'plans' } });
  });

  it('Active nach Kauf: «Fertig» geht zurück (Kaufseite ist bereits ersetzt)', async () => {
    mockParams = { kind: 'active', period: 'monthly' };
    mockState = { index: 1, routes: [{ name: '(tabs)' }, { name: 'abo-freigeschaltet' }] };
    await act(async () => { tree = renderer.create(<UnlockedScreen />); });
    act(() => doneButton().props.onPress());
    expect(mockRouter.back).toHaveBeenCalled();
    expect(unlockedView(parseUnlockedParams(mockParams)).done).toBeNull();
  });
});
