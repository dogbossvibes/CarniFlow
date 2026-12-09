import React from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { Alert, Text, View as MockView } from 'react-native';
import UmfrageErstellenScreen from '@/app/umfrage/index';

const mockCreate = jest.fn();
const mockReplace = jest.fn();
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/services/umfrageService', () => ({ createUmfrageV2: (...a: unknown[]) => mockCreate(...a) }));
jest.mock('@/services/trainerHubService', () => ({
  listTrainerHubGroups: async () => ({ error: false, groups: [
    { groupId: 'g1', title: 'Welpen', open: true, myRole: 'owner', memberCount: 2, canAnnounce: true, unread: 0, memberIds: ['p1', 'p2'] },
    { groupId: 'g2', title: 'Fährte', open: true, myRole: 'trainer', memberCount: 2, canAnnounce: true, unread: 0, memberIds: ['p2', 'p3'] },
    { groupId: 'g3', title: 'Ohne Recht', open: true, myRole: 'trainer', memberCount: 5, canAnnounce: false, unread: 0, memberIds: [] },
  ] }),
}));
jest.mock('@/services/connectionService', () => ({ getMyClientConnections: async () => [{ status: 'accepted', counterpartId: 'p3', counterpartName: 'Anna' }] }));
const mockSession = { session: { user: { id: 'me', user_metadata: { full_name: 'Lea' } } } };
jest.mock('@/hooks/useSession', () => ({ useSession: () => mockSession }));
jest.mock('expo-router', () => ({
  useRouter: () => ({ back: jest.fn(), canGoBack: () => true, replace: mockReplace }),
  useLocalSearchParams: () => ({ groupId: 'g1' }),
}));
jest.mock('react-native-safe-area-context', () => ({ SafeAreaView: ({ children }: { children: React.ReactNode }) => <MockView>{children}</MockView> }));
jest.mock('@expo/vector-icons', () => ({ Ionicons: 'Icon' }));
jest.mock('@/components/ui/KeyboardAwareScrollView', () => ({ KeyboardAwareScrollView: ({ children }: { children: React.ReactNode }) => <MockView>{children}</MockView> }));
jest.mock('@/components/ui/DateField', () => ({ DateField: () => null }));
const tr = (key: string, params?: Record<string, unknown>) => (params ? `${key}:${Object.values(params).join(',')}` : key);
jest.mock('@/features/umfrage/i18n', () => ({ useUmfrageT: () => tr }));
jest.mock('@/i18n', () => ({ useT: () => ({ t: tr }) }));

let node: ReactTestRenderer;
const text = () => node.root.findAll(n => (n as unknown as { type: unknown }).type === Text).map(n => [n.props.children].flat().join('')).join(' | ');
afterEach(() => { if (node) act(() => node.unmount()); jest.clearAllMocks(); });

it('Gruppe aus dem Hub vorgewählt, nur Gruppen mit Senderecht, doppelte zählen einmal, Fehler ohne Termin', async () => {
  await act(async () => { node = TestRenderer.create(<UmfrageErstellenScreen />); });
  expect(text()).toContain('Welpen · 2');
  expect(text()).not.toContain('Ohne Recht');
  expect(text()).toContain('recipientCount:2');
  const g2 = node.root.findAll(n => n.props.testID === 'poll-group-g2' && typeof n.props.onPress === 'function')[0];
  await act(async () => { g2.props.onPress(); });
  expect(text()).toContain('recipientCount:3');
  const anna = node.root.findAll(n => typeof n.props.onPress === 'function' && n.findAll(c => c.props.children === 'Anna').length > 0)[0];
  await act(async () => { anna.props.onPress(); });
  expect(text()).toContain('recipientCount:3');

  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  const send = node.root.findAll(n => typeof n.props.onPress === 'function' && n.props.label === 'poll.send')[0];
  await act(async () => { await send.props.onPress(); });
  // Titel fehlt und keine Trainingsart → Hinweis, kein Senden.
  expect(alert).toHaveBeenCalledWith('poll.validationTitle', 'needTitle', undefined);
  expect(mockCreate).not.toHaveBeenCalled();
  alert.mockRestore();
});
