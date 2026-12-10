import React from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { Text, Text as MockText, TouchableOpacity as MockTouchableOpacity, View as MockView } from 'react-native';
import { NewDatesScreen } from '../NewDatesScreen';
import { MyTrainingsScreen } from '../MyTrainingsScreen';
import { BatchScreen } from '../BatchScreen';
import { PlanSignupBar } from '../PlanSignupBar';

const mockGroups = jest.fn();
const mockCreate = jest.fn();
const mockMy = jest.fn();
const mockSet = jest.fn();
const mockJoin = jest.fn();
const mockGet = jest.fn();
const mockReplace = jest.fn();
const mockPush = jest.fn();
const mockToast = jest.fn();
let mockParams: Record<string, string> = {};
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/services/trainerHubService', () => ({ listTrainerHubGroups: () => mockGroups() }));
jest.mock('@/services/trainingsService', () => ({
  createBatch: (...a: unknown[]) => mockCreate(...a),
  getMyTrainings: () => mockMy(),
  setSignup: (...a: unknown[]) => mockSet(...a),
  joinBatch: (...a: unknown[]) => mockJoin(...a),
  getPlanSignup: (...a: unknown[]) => mockGet(...a),
}));
jest.mock('expo-router', () => {
  const R = jest.requireActual('react');
  return {
    useRouter: () => ({ back: jest.fn(), canGoBack: () => true, replace: mockReplace, push: mockPush }),
    useLocalSearchParams: () => mockParams,
    useFocusEffect: (cb: () => void | (() => void)) => R.useEffect(cb, [cb]),
  };
});
jest.mock('react-native-safe-area-context', () => ({ SafeAreaView: ({ children }: { children: React.ReactNode }) => <MockView>{children}</MockView> }));
jest.mock('@/components/ui/Toast', () => ({ useToast: () => ({ showToast: mockToast, toast: null }) }));
jest.mock('@/lib/haptics', () => ({ haptic: { success: jest.fn(), error: jest.fn(), light: jest.fn() } }));
jest.mock('@expo/vector-icons', () => ({ Ionicons: 'Icon' }));
jest.mock('@/i18n/format', () => ({ formatDate: () => 'Sa 20.12.', formatTime: () => '09:30' }));
jest.mock('@/i18n', () => ({ useT: () => ({ t: (k: string) => k }) }));
const tr = (key: string, params?: Record<string, unknown>) => (params ? `${key}:${Object.values(params).join(',')}` : key);
jest.mock('../i18n', () => ({ useTrainingsT: () => tr }));
jest.mock('@/features/trainer-hub/i18nWeb', () => ({ useTrainerWebT: () => tr }));
jest.mock('@/features/umfrage/SlotSheet', () => ({
  SlotSheet: ({ visible, onSave, title, defaultMinutes }: { visible: boolean; onSave: (s: unknown, another: boolean) => void; title?: string; defaultMinutes?: number | null }) => (visible
    ? <MockTouchableOpacity testID="sheet-save" onPress={() => onSave({ datum: '20.12.2026', von: '09:30', bis: '11:00', ort: '' }, false)}><MockText>{`${title}|${defaultMinutes}`}</MockText></MockTouchableOpacity>
    : null),
}));
jest.mock('@/components/ui/AnyvoButton', () => ({
  AnyvoButton: ({ label, onPress, disabled }: { label: string; onPress: () => void; disabled?: boolean }) =>
    <MockTouchableOpacity testID={`btn-${label.split(':')[0]}`} onPress={onPress} disabled={disabled}><MockText>{label}</MockText></MockTouchableOpacity>,
}));

const NOW = new Date(2026, 11, 8, 9, 0).getTime();
const groups = [
  { groupId: 'g1', title: 'Junghunde', open: true, myRole: 'owner', memberCount: 3, canAnnounce: true, unread: 0, memberIds: ['a', 'b'] },
  { groupId: 'g2', title: 'Welpen', open: true, myRole: 'organizer', memberCount: 3, canAnnounce: true, unread: 0, memberIds: ['b', 'c'] },
  { groupId: 'g3', title: 'Fremd', open: true, myRole: 'trainer', memberCount: 3, canAnnounce: true, unread: 0, memberIds: ['d'] },
];
const signup = (o: Record<string, unknown> = {}) => ({ open: true, seats: 10, closesAtMs: null, closed: false, inCount: 3, waitCount: 0, myStatus: null, myWaitPos: null, people: null, ...o });
const plan = (id: string, o: Record<string, unknown> = {}) => ({
  kind: 'plan', planId: id, groupId: 'g1', groupTitle: 'Junghunde', title: 'Training', startsAtMs: new Date(2026, 11, 20, 9, 30).getTime(),
  durationMinutes: 90, meetingPoint: 'Platz', batchId: 'b1', isLead: false, response: null, signup: signup(), ...o,
});

let node: ReactTestRenderer;
const text = () => node.root.findAll(n => (n as unknown as { type: unknown }).type === Text).map(n => [n.props.children].flat().join('')).join(' | ');
const press = (id: string) => node.root.findAll(n => n.props.testID === id && typeof n.props.onPress === 'function')[0].props.onPress();
const flush = async () => { await act(async () => { await Promise.resolve(); await Promise.resolve(); }); };

beforeEach(() => {
  mockGroups.mockResolvedValue({ groups, error: false });
  mockParams = {};
});
afterEach(() => { if (node) act(() => node.unmount()); jest.useRealTimers(); jest.clearAllMocks(); });

describe('Neue Termine (Trainerin)', () => {
  it('feste Termine: Gruppen, Termine, Anmeldung, senden', async () => {
    jest.useFakeTimers({ now: NOW });
    act(() => { node = TestRenderer.create(<NewDatesScreen now={NOW} />); });
    await flush();
    expect(text()).toContain('Junghunde');
    expect(text()).not.toContain('Fremd'); // nur Leitung/Organisation
    await act(async () => { press('btn-sendNoGroup'); });
    expect(text()).toContain('problem.needGroup');
    act(() => press('dates-group-g1'));
    act(() => press('dates-group-g2'));
    // Ohne Termin gibt es noch nichts zu wiederholen.
    expect(node.root.findAll(n => n.props.testID === 'dates-repeat-b4')).toHaveLength(0);
    act(() => press('dates-add'));
    expect(text()).toContain('slotTitle:1|90');
    act(() => press('sheet-save'));
    expect(node.root.findAll(n => n.props.testID === 'sheet-save')).toHaveLength(0);
    act(() => press('dates-repeat-b4'));
    expect(node.root.findAll(n => typeof n.props.testID === 'string' && /^dates-item-\d$/.test(n.props.testID) && n.type === MockView).length).toBe(4);
    act(() => node.root.findAll(n => n.props.testID === 'dates-title')[0].props.onChangeText('Junghunde-Training'));
    act(() => press('dates-seats-quick-10'));
    act(() => press('dates-seats-plus'));
    act(() => press('dates-seats-minus'));
    expect(text()).toContain('send:2,3');
    mockCreate.mockResolvedValue({ batchId: 'b9', plans: 8, notified: 3 });
    await act(async () => { press('btn-send'); });
    const form = mockCreate.mock.calls[0][0];
    expect(form).toMatchObject({ groupIds: ['g1', 'g2'], title: 'Junghunde-Training', signup: true, seats: 10, closeMinutes: 1440, reminderMinutes: 1440, durationMinutes: 90 });
    expect(form.startsAtMs).toHaveLength(4);
    expect(new Date(form.startsAtMs[1]).getDate()).toBe(new Date(2027, 0, 3).getDate());
    expect(mockToast).toHaveBeenCalledWith('sent:8,3');
    act(() => { jest.advanceTimersByTime(1000); });
    expect(mockReplace).toHaveBeenCalledWith({ pathname: '/trainings/batch/[id]', params: { id: 'b9' } });
  });

  it('Datum finden führt zur Terminumfrage mit den Gruppen', async () => {
    act(() => { node = TestRenderer.create(<NewDatesScreen now={NOW} />); });
    await flush();
    act(() => press('dates-group-g2'));
    act(() => press('dates-mode-find'));
    expect(text()).toContain('modeFindHint');
    act(() => press('btn-findGo'));
    expect(mockReplace).toHaveBeenCalledWith({ pathname: '/umfrage', params: { groupIds: 'g2' } });
  });

  it('Fehler vom Server wird angezeigt', async () => {
    act(() => { node = TestRenderer.create(<NewDatesScreen now={NOW} />); });
    await flush();
    act(() => press('dates-group-g1'));
    act(() => press('dates-add'));
    act(() => press('sheet-save'));
    act(() => node.root.findAll(n => n.props.testID === 'dates-title')[0].props.onChangeText('T'));
    // Eine Gruppe: der Knopf nennt sie beim Namen.
    expect(text()).toContain('sendOne:Junghunde');
    mockCreate.mockResolvedValue({ error: 'active' });
    await act(async () => { press('btn-sendOne'); });
    expect(text()).toContain('err.active');
  });
});

describe('Meine Trainings (Kund:in)', () => {
  it('nächstes Training, Monate, anmelden, offene Umfrage', async () => {
    mockMy.mockResolvedValue({ error: false, data: {
      items: [plan('p1', { signup: signup({ myStatus: 'in' }) }), plan('p2', { startsAtMs: new Date(2026, 11, 22, 18, 30).getTime() }),
        { kind: 'poll', umfrageId: 'u1', title: 'Fährte', trainerName: 'Sandra', startsAtMs: new Date(2027, 0, 4, 9).getTime(), endsAtMs: null, place: null, teilnahme: 'warteliste' }],
      openPolls: [{ umfrageId: 'u2', title: 'Spezial', trainerName: 'Sandra', answerUntilMs: null, answered: false }],
    } });
    mockSet.mockResolvedValue({ status: 'in' });
    act(() => { node = TestRenderer.create(<MyTrainingsScreen now={NOW} />); });
    await flush();
    const t = text();
    expect(t).toContain('next · INDAYS:12');
    expect(t).toContain('statusIn');
    expect(t).toContain('freeSeats:7,10');
    expect(t).toContain('statusWaitNoPos');
    expect(t).toContain('pollOpen');
    await act(async () => { press('signup-p2'); });
    expect(mockSet).toHaveBeenCalledWith('p2', true);
    expect(text().match(/statusIn/g)?.length).toBe(3); // Karte «Nächstes» + 2 Zeilen
    act(() => press('trainings-poll-u2'));
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/umfrage/[id]', params: { id: 'u2' } });
    act(() => press('trainings-row-p1'));
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/groups/plan/[id]', params: { id: 'p1', groupId: 'g1' } });
  });

  it('Anmeldeschluss: Meldung statt Änderung', async () => {
    mockMy.mockResolvedValue({ error: false, data: { items: [plan('p2')], openPolls: [] } });
    mockSet.mockResolvedValue({ error: 'closed' });
    act(() => { node = TestRenderer.create(<MyTrainingsScreen now={NOW} />); });
    await flush();
    await act(async () => { press('signup-p2'); });
    expect(mockToast).toHaveBeenCalledWith('signupClosed');
  });

  it('leer und älterer Server', async () => {
    mockMy.mockResolvedValue({ error: false, data: { items: [], openPolls: [] } });
    act(() => { node = TestRenderer.create(<MyTrainingsScreen now={NOW} />); });
    await flush();
    expect(text()).toContain('empty');
    act(() => node.unmount());
    mockMy.mockResolvedValue({ error: true, data: null });
    act(() => { node = TestRenderer.create(<MyTrainingsScreen now={NOW} />); });
    await flush();
    expect(text()).toContain('loadFailed');
  });
});

describe('Ausgabe-Paket', () => {
  it('Warteliste und «bei allen freien anmelden»', async () => {
    mockParams = { id: 'b1' };
    mockMy.mockResolvedValue({ error: false, data: { items: [
      plan('p1'), plan('p2', { groupId: 'g2', groupTitle: 'Welpen' }), plan('p3', { signup: signup({ inCount: 10 }) }), plan('x', { batchId: 'other' }),
    ], openPolls: [] } });
    mockJoin.mockResolvedValue(2);
    act(() => { node = TestRenderer.create(<BatchScreen />); });
    await flush();
    const t = text();
    expect(t).toContain('Junghunde + Welpen');
    expect(t).toContain('waitlist');
    expect(node.root.findAll(n => n.props.testID === 'batch-card-x').length).toBe(0);
    await act(async () => { press('btn-joinAll'); });
    expect(mockJoin).toHaveBeenCalledWith('b1');
    expect(mockToast).toHaveBeenCalledWith('joinedAll:2');
  });
});

describe('Anmeldung auf dem Trainingstag', () => {
  it('Leitung sieht Namen, Mitglied nicht; ohne Anmeldung unsichtbar', async () => {
    mockGet.mockResolvedValue({ ...signup({ isLead: true, inCount: 1, waitCount: 1,
      people: [{ userId: 'u1', name: 'Max', status: 'in' }, { userId: 'u2', name: 'Nina', status: 'wait' }] }), isLead: true, batchId: 'b1' });
    act(() => { node = TestRenderer.create(<PlanSignupBar planId="p1" groupId="g1" title="T" startsAtMs={NOW + 86_400_000} onError={jest.fn()} />); });
    await flush();
    expect(text()).toContain('peopleIn (1): ');
    expect(text()).toContain('Max');
    expect(text()).toContain('peopleWait (1): ');
    expect(text()).toContain('Nina');
    expect(node.root.findAll(n => n.props.testID === 'signup-p1').length).toBe(0);
    act(() => node.unmount());
    mockGet.mockResolvedValue({ ...signup({ open: false }), isLead: false, batchId: null });
    act(() => { node = TestRenderer.create(<PlanSignupBar planId="p1" groupId="g1" title="T" startsAtMs={NOW} onError={jest.fn()} />); });
    await flush();
    expect(node.root.findAll(n => n.props.testID === 'plan-signup-bar').length).toBe(0);
  });
});
