import React from 'react';
import renderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import type { HubEntry } from '../clubHubModel';
import { buildHubEntries } from '../clubHubModel';
import { defaultAudience, leadDone, leadProgress, memberDone, showGuideCard } from '../clubGuideModel';
import { clubGuideResources } from '../guideI18n';
import ClubGuideScreen from '../ClubGuideScreen';

const mockPush = jest.fn();
let mockHub: Record<string, unknown> = {};
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush, back: jest.fn() }), useFocusEffect: jest.fn() }));
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@expo/vector-icons', () => ({ Ionicons: 'Ionicons' }));
jest.mock('react-native-safe-area-context', () => ({ SafeAreaView: 'SafeAreaView' }));
jest.mock('@/components/ui/AnyvoButton', () => ({ AnyvoButton: 'AnyvoButton' }));
jest.mock('@/features/contacts/ContactScreenHeader', () => ({ ContactScreenHeader: 'ContactScreenHeader' }));
jest.mock('@/lib/openLink', () => ({ openLink: jest.fn(() => Promise.resolve(true)) }));
jest.mock('../ClubHubScreen', () => ({ CLUB_WEB_PLANNER_URL: 'https://planer.anyvo.app' }));
jest.mock('../guideI18n', () => ({
  ...jest.requireActual('../guideI18n'),
  useClubGuideT: () => (k: string, p?: Record<string, unknown>) => (p ? `${k}:${JSON.stringify(p)}` : k),
}));
jest.mock('@/features/help/guideShare/guideShare', () => ({
  ...jest.requireActual('@/features/help/guideShare/guideShare'),
  GuideShareCard: 'GuideShareCard',
  GuideShareHeaderButton: 'GuideShareHeaderButton',
}));
jest.mock('../useClubHub', () => ({ useClubHub: () => mockHub }));

const club = { tier: 'club_plus' as const, mySeat: true, seatLimit: 15, seatsUsed: 7, activeUntilMs: 2_000_000_000_000 };
const entry = (over: Partial<HubEntry> = {}): HubEntry => ({ groupId: 'g1', title: 'HS Muster', role: 'owner', memberCount: 7, organizerCount: 1, club, ...over });
const hub = (over: Record<string, unknown>) => ({ status: 'ready', entries: [], selected: null, plan: null, exam: null, canPlanExam: false, savedAtMs: 1, reload: jest.fn(), select: jest.fn(), ...over });

describe('clubGuideModel', () => {
  it('Haken nur aus vorhandenen Hub-Daten', () => {
    const f = { entry: entry(), hasPlan: false, hasExam: false };
    expect([...leadDone(f)]).toEqual(['abo', 'invite', 'helpers']);
    expect(leadProgress(f)).toEqual({ done: 3, total: 5 });
    expect(leadProgress({ ...f, hasPlan: true, hasExam: true })).toEqual({ done: 5, total: 5 });
  });
  it('ohne Abo nichts erledigt; allein in der Gruppe = noch niemand eingeladen', () => {
    expect(leadDone({ entry: entry({ club: null }), hasPlan: true, hasExam: true }).size).toBe(0);
    expect(leadDone({ entry: null, hasPlan: false, hasExam: false }).size).toBe(0);
    const alone = leadDone({ entry: entry({ memberCount: 1, organizerCount: 0 }), hasPlan: false, hasExam: false });
    expect(alone.has('invite')).toBe(false);
    expect(alone.has('helpers')).toBe(false);
  });
  it('älterer Offline-Stand ohne organizerCount bricht nicht', () => {
    const e = entry();
    delete e.organizerCount;
    expect(leadDone({ entry: e, hasPlan: false, hasExam: false }).has('helpers')).toBe(false);
  });
  it('grosse Karte nur für die Leitung mit offenen Startschritten', () => {
    expect(showGuideCard({ entry: entry(), hasPlan: false, hasExam: false })).toBe(true);
    expect(showGuideCard({ entry: entry(), hasPlan: true, hasExam: true })).toBe(false);
    expect(showGuideCard({ entry: entry({ role: 'member' }), hasPlan: false, hasExam: false })).toBe(false);
    expect(showGuideCard({ entry: entry({ club: null }), hasPlan: false, hasExam: false })).toBe(false);
  });
  it('Start-Ansicht und Mitglied-Haken', () => {
    expect(defaultAudience(null)).toBe('lead');
    expect(defaultAudience(entry({ role: 'organizer' }))).toBe('lead');
    expect(defaultAudience(entry({ role: 'member' }))).toBe('member');
    expect([...memberDone({ entry: entry({ role: 'member' }), hasPlan: false, hasExam: false })]).toEqual(['join']);
  });
  it('buildHubEntries zählt Organisator:innen ohne Besitzer:in', () => {
    const g = { groupId: 'g1', title: 'X', status: 'active', ownerUserId: 'u1', members: [
      { userId: 'u1', isOrganizer: false }, { userId: 'u2', isOrganizer: true }, { userId: 'u3', isOrganizer: false },
    ] } as never;
    expect(buildHubEntries([g], new Map(), 'u1')[0].organizerCount).toBe(1);
  });
  it('alle Sprachen haben dieselben Schlüssel', () => {
    const keys = Object.keys(clubGuideResources.de).sort();
    for (const lang of Object.values(clubGuideResources)) expect(Object.keys(lang).sort()).toEqual(keys);
  });
});

describe('ClubGuideScreen', () => {
  let tree: ReactTestRenderer;
  afterEach(() => { act(() => tree.unmount()); jest.clearAllMocks(); });
  const has = (id: string) => tree.root.findAll(n => n.props.testID === id).length > 0;
  const press = (id: string) => act(() => { tree.root.findAll(n => n.props.testID === id && typeof n.props.onPress === 'function')[0].props.onPress(); });
  const buttons = () => tree.root.findAll(n => (n.type as unknown) === 'AnyvoButton');

  it('Leitung: Fortschritt, erster offener Schritt aufgeklappt, Knopf öffnet die Stelle', () => {
    const e = entry();
    mockHub = hub({ entries: [e], selected: e });
    act(() => { tree = renderer.create(<ClubGuideScreen />); });
    expect(has('club-guide-progress')).toBe(true);
    expect(has('club-guide-no-club')).toBe(false);
    // Schritte 1–3 erledigt → «Trainingstage planen» ist offen
    const [btn] = buttons();
    expect(btn.props.label).toBe('lead_days_btn');
    act(() => btn.props.onPress());
    expect(mockPush).toHaveBeenLastCalledWith({ pathname: '/groups/[id]', params: { id: 'g1', focus: 'plans' } });
    press('club-guide-toggle-lead-invite');
    act(() => buttons()[0].props.onPress());
    expect(mockPush).toHaveBeenLastCalledWith({ pathname: '/groups/[id]', params: { id: 'g1', focus: 'invite' } });
  });

  it('Mitglied sieht seinen Teil; Gruppenchat-Knopf', () => {
    const e = entry({ role: 'member' });
    mockHub = hub({ entries: [e], selected: e });
    act(() => { tree = renderer.create(<ClubGuideScreen />); });
    expect(has('club-guide-step-member-join')).toBe(true);
    expect(has('club-guide-step-lead-abo')).toBe(false);
    press('club-guide-toggle-member-chat');
    act(() => buttons()[0].props.onPress());
    expect(mockPush).toHaveBeenLastCalledWith({ pathname: '/groups/chat/[id]', params: { id: 'g1', title: 'HS Muster' } });
    press('club-guide-tab-lead');
    expect(has('club-guide-step-lead-abo')).toBe(true);
  });

  it('ohne Verein: Hinweis mit Weg zum Kauf, Knöpfe führen in den Vereinshub', () => {
    mockHub = hub({});
    act(() => { tree = renderer.create(<ClubGuideScreen />); });
    expect(has('club-guide-no-club')).toBe(true);
    expect(has('club-guide-progress')).toBe(false);
    const [noClubBtn, stepBtn] = buttons();
    act(() => noClubBtn.props.onPress());
    expect(mockPush).toHaveBeenLastCalledWith('/club-hub');
    expect(stepBtn.props.label).toBe('noClubButton');
  });

  it('offline: Knöpfe, die Internet brauchen, sind aus', () => {
    const e = entry();
    mockHub = hub({ status: 'offline', entries: [e], selected: e });
    act(() => { tree = renderer.create(<ClubGuideScreen />); });
    const [btn] = buttons();
    expect(btn.props.disabled).toBe(true);
    expect(btn.props.label).toBe('needsNet');
  });

  it('teilt Leitung oder Mitglieder als Link auf anyvo.app/anleitungen', () => {
    const { Share } = jest.requireActual('react-native') as typeof import('react-native');
    const spy = jest.spyOn(Share, 'share').mockResolvedValue({ action: 'sharedAction', activityType: undefined });
    const e = entry();
    mockHub = hub({ entries: [e], selected: e });
    act(() => { tree = renderer.create(<ClubGuideScreen />); });
    const card = () => tree.root.findByType('GuideShareCard' as never);
    act(() => { card().props.onPress(); });
    expect(spy).toHaveBeenLastCalledWith({ message: 'msg_lead:\nhttps://anyvo.app/anleitungen#verein-leitung' });
    press('club-guide-tab-member');
    act(() => { card().props.onPress(); });
    expect(spy).toHaveBeenLastCalledWith({ message: 'msg_member:\nhttps://anyvo.app/anleitungen#verein-mitglied' });
    spy.mockRestore();
  });
});
