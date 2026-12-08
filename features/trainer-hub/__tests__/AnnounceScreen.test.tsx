import React from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { Text, TextInput, Text as MockText, TouchableOpacity as MockTouchableOpacity, View as MockView } from 'react-native';
import { AnnounceScreen } from '../AnnounceScreen';

const mockGroups = jest.fn();
const mockAnnounce = jest.fn();
const mockSingles = jest.fn();
const mockPoll = jest.fn();
const mockClients = jest.fn();
const mockBack = jest.fn();
const mockToast = jest.fn();
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/services/trainerHubService', () => ({
  listTrainerHubGroups: () => mockGroups(),
  announceToGroups: (...a: unknown[]) => mockAnnounce(...a),
  announceToSingles: (...a: unknown[]) => mockSingles(...a),
  createGroupPoll: (...a: unknown[]) => mockPoll(...a),
}));
jest.mock('@/services/connectionService', () => ({ getMyClientConnections: (...a: unknown[]) => mockClients(...a) }));
jest.mock('@/hooks/useSession', () => ({ useSession: () => ({ session: { user: { id: 'me', user_metadata: { full_name: 'Lea' } } } }) }));
jest.mock('expo-router', () => ({ useRouter: () => ({ back: mockBack, canGoBack: () => true, replace: jest.fn() }) }));
jest.mock('react-native-safe-area-context', () => ({ SafeAreaView: ({ children }: { children: React.ReactNode }) => <MockView>{children}</MockView> }));
jest.mock('@/components/ui/Toast', () => ({ useToast: () => ({ showToast: mockToast, toast: null }) }));
jest.mock('@/lib/haptics', () => ({ haptic: { success: jest.fn(), error: jest.fn(), light: jest.fn() } }));
jest.mock('@expo/vector-icons', () => ({ Ionicons: 'Icon' }));
const tr = (key: string, params?: Record<string, unknown>) => (params ? `${key}:${Object.values(params).join(',')}` : key);
jest.mock('../i18n', () => ({ useTrainerHubT: () => tr }));
jest.mock('../i18nStage3', () => ({ useTrainerHub3T: () => tr }));
jest.mock('@/components/ui/AnyvoButton', () => ({
  AnyvoButton: ({ label, onPress, disabled }: { label: string; onPress: () => void; disabled?: boolean }) =>
    <MockTouchableOpacity testID={`btn-${label}`} onPress={onPress} disabled={disabled}><MockText>{label}</MockText></MockTouchableOpacity>,
}));

let node: ReactTestRenderer;
const text = () => node.root.findAll(n => (n as unknown as { type: unknown }).type === Text).map(n => [n.props.children].flat().join('')).join(' | ');
const press = (pred: (p: Record<string, unknown>) => boolean) =>
  node.root.findAll(n => typeof n.props.onPress === 'function' && pred(n.props))[0].props.onPress();

beforeEach(() => {
  jest.useFakeTimers();
  mockGroups.mockResolvedValue({ groups: [
    { groupId: 'g1', title: 'Welpen', open: true, myRole: 'owner', memberCount: 3, canAnnounce: true, unread: 0, memberIds: ['p1', 'p2', 'p3'] },
    { groupId: 'g2', title: 'Fährte', open: true, myRole: 'trainer', memberCount: 2, canAnnounce: true, unread: 0, memberIds: ['p3', 'p4'] },
    { groupId: 'g3', title: 'Nur Mitglied', open: true, myRole: 'trainer', memberCount: 2, canAnnounce: false, unread: 0, memberIds: [] },
    { groupId: 'g4', title: 'Alt', open: false, myRole: 'owner', memberCount: 2, canAnnounce: false, unread: 0, memberIds: [] },
  ], error: false });
  mockClients.mockResolvedValue([
    { id: 'c1', status: 'accepted', counterpartId: 'p4', counterpartName: 'Anna' },
    { id: 'c2', status: 'accepted', counterpartId: 'p9', counterpartName: 'Marco' },
    { id: 'c3', status: 'pending', counterpartId: 'p8', counterpartName: 'Offen' },
  ]);
  mockAnnounce.mockResolvedValue({ result: { sentGroupIds: ['g1', 'g2'], skipped: [] }, error: null });
  mockSingles.mockResolvedValue({ sent: 1, failed: 0 });
});
afterEach(() => { if (node) act(() => node.unmount()); jest.useRealTimers(); jest.clearAllMocks(); });

it('zeigt nur offene Gruppen mit Senderecht, zählt doppelte einmal und sendet an Gruppen und Einzelne', async () => {
  await act(async () => { node = TestRenderer.create(<AnnounceScreen preselectGroupId="g1" />); });
  expect(text()).toContain('Welpen');
  expect(text()).toContain('Fährte');
  expect(text()).not.toContain('Nur Mitglied');
  expect(text()).not.toContain('Alt');
  expect(text()).toContain('summary:3');
  await act(async () => { press(p => p.testID === 'announce-group-g2'); });
  expect(text()).toContain('summary:4');
  expect(text()).toContain('summaryDup:1');
  // Personen: Anna (schon in Gruppe g2) und Marco
  await act(async () => { press(p => p.accessibilityRole === 'tab' && !(p.accessibilityState as { selected: boolean }).selected); });
  expect(text()).not.toContain('Offen');
  await act(async () => { press(p => p.accessibilityRole === 'checkbox' && !(p.accessibilityState as { checked: boolean }).checked); });
  await act(async () => { press(p => p.accessibilityRole === 'checkbox' && !(p.accessibilityState as { checked: boolean }).checked); });
  expect(text()).toContain('summary:5');
  await act(async () => { press(p => p.testID === 'btn-next'); });
  const send = () => node.root.findAll(n => n.props.testID === 'btn-send' && typeof n.props.onPress === 'function')[0];
  expect(send().props.disabled).toBe(true);
  const inputs = node.root.findAllByType(TextInput);
  await act(async () => { inputs[0].props.onChangeText('Platz gesperrt'); inputs[1].props.onChangeText('Wir trainieren am Wald.'); });
  expect(send().props.disabled).toBe(false);
  await act(async () => { send().props.onPress(); });
  expect(mockAnnounce).toHaveBeenCalledWith(expect.objectContaining({ groupIds: ['g1', 'g2'], title: 'Platz gesperrt', body: 'Wir trainieren am Wald.' }));
  expect(typeof mockAnnounce.mock.calls[0][0].pinnedUntil).toBe('string');
  // Anna ist schon in g2 → nur Marco bekommt eine 1:1-Nachricht
  expect(mockSingles).toHaveBeenCalledWith(expect.objectContaining({ targets: [{ connectionId: 'c2', userId: 'p9' }], meId: 'me', senderName: 'Lea' }));
  expect(mockToast).toHaveBeenCalledWith('sent');
  act(() => { jest.advanceTimersByTime(1000); });
  expect(mockBack).toHaveBeenCalled();
});

it('Fehler vom Server: nichts an Einzelne, Hinweis, bleibt offen', async () => {
  mockAnnounce.mockResolvedValue({ result: null, error: 'rate_limited' });
  await act(async () => { node = TestRenderer.create(<AnnounceScreen preselectGroupId="g1" />); });
  await act(async () => { press(p => p.testID === 'btn-next'); });
  const inputs = node.root.findAllByType(TextInput);
  await act(async () => { inputs[0].props.onChangeText('T'); inputs[1].props.onChangeText('B'); });
  await act(async () => { node.root.findAll(n => n.props.testID === 'btn-send' && typeof n.props.onPress === 'function')[0].props.onPress(); });
  expect(mockToast).toHaveBeenCalledWith('errRate');
  expect(mockSingles).not.toHaveBeenCalled();
  act(() => { jest.advanceTimersByTime(1000); });
  expect(mockBack).not.toHaveBeenCalled();
});

it('Mini-Umfrage: nur an Gruppen, Antworten bereinigt, anonym als Standard', async () => {
  mockPoll.mockResolvedValue({ result: { sentGroupIds: ['g1'], skipped: [] }, error: null });
  await act(async () => { node = TestRenderer.create(<AnnounceScreen preselectGroupId="g1" initialMode="poll" />); });
  await act(async () => { press(p => p.testID === 'btn-next'); });
  expect(text()).toContain('modePoll');
  const send = () => node.root.findAll(n => n.props.testID === 'btn-pollSend' && typeof n.props.onPress === 'function')[0];
  expect(send().props.disabled).toBe(true);
  const byTestId = (id: string) => node.root.findAll(n => n.props.testID === id && typeof n.props.onChangeText === 'function')[0];
  await act(async () => { byTestId('poll-question').props.onChangeText('Welches Thema?'); });
  await act(async () => { byTestId('poll-option-0').props.onChangeText(' Futter '); byTestId('poll-option-1').props.onChangeText('futter'); });
  // Doppelte Antwort zählt nicht → noch gesperrt
  expect(send().props.disabled).toBe(true);
  await act(async () => { press(p => p.testID === 'poll-add-option'); });
  await act(async () => { byTestId('poll-option-2').props.onChangeText('Erste Hilfe'); });
  expect(send().props.disabled).toBe(false);
  await act(async () => { send().props.onPress(); });
  expect(mockPoll).toHaveBeenCalledWith(expect.objectContaining({
    groupIds: ['g1'], question: 'Welches Thema?', options: ['Futter', 'Erste Hilfe'], anonymous: true,
  }));
  expect(mockAnnounce).not.toHaveBeenCalled();
  expect(mockSingles).not.toHaveBeenCalled();
  expect(mockToast).toHaveBeenCalledWith('pollSent');
});
