import React from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { Alert, Text, Text as MockText, TouchableOpacity as MockTouchableOpacity, View as MockView } from 'react-native';
import { CancelTrainingScreen, cancelRecipients } from '../CancelTrainingScreen';
import type { HubGroup } from '../model';

const mockUpcoming = jest.fn();
const mockGroups = jest.fn();
const mockCancel = jest.fn();
const mockReplace = jest.fn();
const mockToast = jest.fn();
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/services/trainerHubService', () => ({
  listUpcomingTrainings: () => mockUpcoming(),
  listTrainerHubGroups: () => mockGroups(),
  cancelTrainings: (...a: unknown[]) => mockCancel(...a),
}));
jest.mock('expo-router', () => ({ useRouter: () => ({ back: jest.fn(), canGoBack: () => true, replace: mockReplace }) }));
jest.mock('react-native-safe-area-context', () => ({ SafeAreaView: ({ children }: { children: React.ReactNode }) => <MockView>{children}</MockView> }));
jest.mock('@/components/ui/Toast', () => ({ useToast: () => ({ showToast: mockToast, toast: null }) }));
jest.mock('@/lib/haptics', () => ({ haptic: { success: jest.fn(), error: jest.fn(), light: jest.fn() } }));
jest.mock('@expo/vector-icons', () => ({ Ionicons: 'Icon' }));
jest.mock('@/i18n/format', () => ({ formatDate: () => 'Sa 12.12. 09:30' }));
const tr = (key: string, params?: Record<string, unknown>) => (params ? `${key}:${Object.values(params).join(',')}` : key);
jest.mock('../i18nStage3', () => ({ useTrainerHub3T: () => tr }));
jest.mock('@/components/ui/AnyvoButton', () => ({
  AnyvoButton: ({ label, onPress, disabled }: { label: string; onPress: () => void; disabled?: boolean }) =>
    <MockTouchableOpacity testID="btn-cancel" onPress={onPress} disabled={disabled}><MockText>{label}</MockText></MockTouchableOpacity>,
}));

const NOW = Date.parse('2026-12-12T06:00:00Z');
const trainings = [
  { planId: 'p1', groupId: 'g1', groupTitle: 'Junghunde', title: 'Samstag', startsAt: '2026-12-12T08:30:00Z', yesCount: 9 },
  { planId: 'p2', groupId: 'g2', groupTitle: 'Fährte', title: 'Fährte Bern', startsAt: '2026-12-12T12:00:00Z', yesCount: 6 },
  { planId: 'p3', groupId: 'g1', groupTitle: 'Junghunde', title: 'Mittwoch', startsAt: '2026-12-16T17:00:00Z', yesCount: 0 },
];
const groups: HubGroup[] = [
  { groupId: 'g1', title: 'Junghunde', open: true, myRole: 'owner', memberCount: 3, canAnnounce: true, unread: 0, memberIds: ['a', 'b', 'c'] },
  { groupId: 'g2', title: 'Fährte', open: true, myRole: 'owner', memberCount: 2, canAnnounce: true, unread: 0, memberIds: ['c', 'd'] },
];

let node: ReactTestRenderer;
const text = () => node.root.findAll(n => (n as unknown as { type: unknown }).type === Text).map(n => [n.props.children].flat().join('')).join(' | ');
const press = (id: string) => node.root.findAll(n => n.props.testID === id && typeof n.props.onPress === 'function')[0].props.onPress();

beforeEach(() => {
  jest.useFakeTimers();
  mockUpcoming.mockResolvedValue({ trainings, error: false });
  mockGroups.mockResolvedValue({ groups, error: false });
});
afterEach(() => { if (node) act(() => node.unmount()); jest.useRealTimers(); jest.clearAllMocks(); });

it('zählt Personen der betroffenen Gruppen einmal', () => {
  expect(cancelRecipients(trainings, ['p1', 'p2'], groups)).toBe(4);
  expect(cancelRecipients(trainings, ['p3'], groups)).toBe(3);
  expect(cancelRecipients(trainings, [], groups)).toBe(0);
});

it('heutige Trainings vorgewählt, Grund setzt Vorlage, Absage mit Bestätigung und Nachhol-Umfrage', async () => {
  mockCancel.mockResolvedValue({ cancelled: 2, groupIds: ['g1', 'g2'], error: null });
  await act(async () => { node = TestRenderer.create(<CancelTrainingScreen now={NOW} />); });
  expect(text()).toContain('cancelBtn:2');
  expect(text()).toContain('people:4');
  expect(text()).toContain('yesCount:9');
  await act(async () => { press('cancel-reason-closed'); });
  expect(node.root.findAll(n => n.props.testID === 'cancel-body' && typeof n.props.onChangeText === 'function')[0].props.value).toBe('msg.closed');

  const alert = jest.spyOn(Alert, 'alert').mockImplementation((_t, _m, buttons) => { buttons?.[1]?.onPress?.(); });
  await act(async () => { press('btn-cancel'); });
  expect(mockCancel).toHaveBeenCalledWith({ planIds: ['p1', 'p2'], title: '🚧 cancelTitle', body: 'msg.closed' });
  expect(mockToast).toHaveBeenCalledWith('done:2');
  act(() => { jest.advanceTimersByTime(800); });
  expect(mockReplace).toHaveBeenCalledWith({ pathname: '/umfrage', params: { groupIds: 'g1,g2', titel: 'makeupTitle:Samstag' } });
  alert.mockRestore();
});

it('eigener Text bleibt beim Grundwechsel, Fehler zeigt Hinweis', async () => {
  mockCancel.mockResolvedValue({ cancelled: 0, groupIds: [], error: 'no_access' });
  await act(async () => { node = TestRenderer.create(<CancelTrainingScreen now={NOW} />); });
  const body = () => node.root.findAll(n => n.props.testID === 'cancel-body' && typeof n.props.onChangeText === 'function')[0];
  await act(async () => { body().props.onChangeText('Eigener Text'); });
  await act(async () => { press('cancel-reason-sick'); });
  expect(body().props.value).toBe('Eigener Text');
  const alert = jest.spyOn(Alert, 'alert').mockImplementation((_t, _m, buttons) => { buttons?.[1]?.onPress?.(); });
  await act(async () => { press('btn-cancel'); });
  expect(mockToast).toHaveBeenCalledWith('errNoAccess');
  expect(mockReplace).not.toHaveBeenCalled();
  alert.mockRestore();
});
