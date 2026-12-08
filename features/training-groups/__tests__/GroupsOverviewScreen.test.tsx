import React from 'react';
import renderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { TextInput } from 'react-native';
import Screen from '../GroupsOverviewScreen';
import { GroupApiError } from '@/features/tracking-exchange/groups/groupRpc';

const mockCreate = jest.fn();
jest.mock('expo-router', () => {
  const ReactActual = jest.requireActual('react');
  return {
    useRouter: () => ({ push: jest.fn(), replace: jest.fn(), back: jest.fn() }),
    useFocusEffect: (effect: () => void | (() => void)) => ReactActual.useEffect(effect, [effect]),
  };
});
jest.mock('@expo/vector-icons', () => ({ Ionicons: 'Icon' }));
jest.mock('react-native-safe-area-context', () => ({ SafeAreaView: 'SafeArea' }));
jest.mock('expo-crypto', () => ({ randomUUID: () => '00000000-0000-4000-8000-000000000001' }));
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/i18n', () => ({ useT: () => ({ t: (key: string) => key }) }));
jest.mock('@/features/contacts/ContactScreenHeader', () => ({ ContactScreenHeader: 'Header' }));
jest.mock('../GroupNotifyCard', () => ({ GroupNotifyCard: 'NotifyCard' }));
const mockGroups = {
  list: async () => ({ groups: [], invitations: [], serverNowMs: 1 }),
  create: (...args: unknown[]) => mockCreate(...args),
};
const mockJoin = { mine: async () => [] };
const mockServices = { userId: 'u', groups: mockGroups, join: mockJoin, notify: null };
jest.mock('../groupHub', () => ({
  ...jest.requireActual('../groupHub'),
  useGroupServices: () => mockServices,
}));

const button = (tree: ReactTestRenderer, label: string) => tree.root.find(n => n.props.accessibilityLabel === label && typeof n.props.onPress === 'function');

let tree: ReactTestRenderer;
afterEach(() => { act(() => tree.unmount()); jest.clearAllMocks(); });

// Simulatortest 2026-12-08: Fehler beim Erstellen stand nur oben im Bildschirm, beim Knopf sah man nichts.
it('zeigt einen Fehler beim Erstellen direkt unter dem Formular', async () => {
  mockCreate.mockRejectedValue(new GroupApiError('GROUP_CONNECTION'));
  await act(async () => { tree = renderer.create(<Screen />); });
  await act(async () => { button(tree, 'groups.create').props.onPress(); });
  const inputs = tree.root.findAllByType(TextInput);
  act(() => inputs.find(i => i.props.accessibilityLabel === 'groups.createTitle')!.props.onChangeText('Samstag'));
  act(() => inputs.find(i => i.props.accessibilityLabel === 'groups.displayName')!.props.onChangeText('Kim'));
  await act(async () => { await button(tree, 'groups.createSubmit').props.onPress(); });
  expect(mockCreate).toHaveBeenCalledWith('Samstag', 'Kim');
  const errors = tree.root.findAll(n => n.props.accessibilityRole === 'alert' && typeof n.type === 'string');
  expect(errors).toHaveLength(1);
  expect(tree.root.findAll(n => n.props.testID === 'groups-create-error' && typeof n.type === 'string')).toHaveLength(1);
});
