import React from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { Alert, View as MockView } from 'react-native';
import UmfrageErstellenScreen from '@/app/umfrage/index';

// Terminumfrage an eine Gruppe ohne Vereinsplatz/Trainer-Abo: verständlicher Hinweis, Eingaben bleiben.
const mockCreate = jest.fn();
const mockReplace = jest.fn();
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/services/umfrageService', () => ({ createUmfrageV2: (...a: unknown[]) => mockCreate(...a) }));
jest.mock('@/services/trainerHubService', () => ({
  listTrainerHubGroups: async () => ({ error: false, groups: [
    { groupId: 'g1', title: 'Welpen', open: true, myRole: 'owner', memberCount: 2, canAnnounce: true, unread: 0, memberIds: ['p1', 'p2'] },
  ] }),
}));
jest.mock('@/services/connectionService', () => ({ getMyClientConnections: async () => [] }));
const mockSession = { session: { user: { id: 'me', user_metadata: { full_name: 'Lea' } } } };
jest.mock('@/hooks/useSession', () => ({ useSession: () => mockSession }));
jest.mock('expo-router', () => ({
  useRouter: () => ({ back: jest.fn(), canGoBack: () => true, replace: mockReplace }),
  useLocalSearchParams: () => ({ groupId: 'g1' }),
}));
jest.mock('react-native-safe-area-context', () => ({ SafeAreaView: ({ children }: { children: React.ReactNode }) => <MockView>{children}</MockView> }));
jest.mock('@expo/vector-icons', () => ({ Ionicons: 'Icon' }));
jest.mock('@/components/ui/KeyboardAwareScrollView', () => ({ KeyboardAwareScrollView: ({ children }: { children: React.ReactNode }) => <MockView>{children}</MockView> }));
jest.mock('@/features/umfrage/SlotSheet', () => ({ SlotSheet: (p: Record<string, unknown>) => <MockView testID="slot-sheet" {...p} /> }));
jest.mock('@/components/ui/DateField', () => ({ DateField: (p: Record<string, unknown>) => <MockView testID={`date-${String(p.mode ?? 'date')}-${String(p.label ?? '')}`} {...p} /> }));
const tr = (key: string, params?: Record<string, unknown>) => (params ? `${key}:${Object.values(params).join(',')}` : key);
jest.mock('@/features/umfrage/i18n', () => ({ useUmfrageT: () => tr }));
jest.mock('@/i18n', () => ({ useT: () => ({ t: tr }), getLocale: () => 'de' }));

let node: ReactTestRenderer;
afterEach(() => { if (node) act(() => node.unmount()); jest.clearAllMocks(); });

it('CLUB_PLAN_REQUIRED zeigt den Abo-Hinweis statt «nicht geklappt»; Eingaben bleiben erhalten', async () => {
  mockCreate.mockResolvedValue({ umfrageId: null, invited: 0, skippedGroups: 0, error: 'club_plan' });
  await act(async () => { node = TestRenderer.create(<UmfrageErstellenScreen />); });
  const titleInput = node.root.findAll(n => n.props.placeholder === 'titlePlaceholder' && typeof n.props.onChangeText === 'function')[0];
  await act(async () => { titleInput.props.onChangeText('Seminar Fährte'); });
  const day = new Date(); day.setDate(day.getDate() + 7);
  const ch = `${String(day.getDate()).padStart(2, '0')}.${String(day.getMonth() + 1).padStart(2, '0')}.${day.getFullYear()}`;
  const sheet = node.root.findAll(n => n.props.testID === 'slot-sheet' && typeof n.props.onSave === 'function')[0];
  await act(async () => { sheet.props.onSave({ datum: ch, von: '09:30', bis: '09:30', ort: '' }, false); });

  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  const send = node.root.findAll(n => typeof n.props.onPress === 'function' && n.props.label === 'poll.send')[0];
  await act(async () => { await send.props.onPress(); });
  expect(mockCreate).toHaveBeenCalledWith(expect.objectContaining({ titel: 'Seminar Fährte', groupIds: ['g1'] }));
  expect(alert).toHaveBeenCalledWith('common.error', 'errClubPlan', undefined);
  expect(mockReplace).not.toHaveBeenCalled();
  // Eingaben bleiben: Titel steht noch da, ein erneuter Versuch sendet dieselben Daten.
  expect(node.root.findAll(n => n.props.placeholder === 'titlePlaceholder' && n.props.value === 'Seminar Fährte').length).toBeGreaterThan(0);
  await act(async () => { await send.props.onPress(); });
  expect(mockCreate).toHaveBeenCalledTimes(2);
  expect(mockCreate.mock.calls[1][0]).toEqual(mockCreate.mock.calls[0][0]);
  alert.mockRestore();
});
