import React from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { Text, TextInput, TouchableOpacity, Text as MockText, TouchableOpacity as MockTouchableOpacity } from 'react-native';
import DogCareProfileRoute from '../[id]';

const mockLoadProfile = jest.fn(); const mockSave = jest.fn(); const mockDog = jest.fn(); const mockToast = jest.fn();
jest.mock('@/lib/session-context', () => ({ useSession: () => ({ user: { id: 'owner' } }) }));
jest.mock('@/i18n', () => ({ useT: () => ({ t: (key: string) => key }) }));
jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual('react');
  return { useLocalSearchParams: () => ({ id: 'd' }), useRouter: () => ({ back: jest.fn() }), useFocusEffect: (effect: () => void) => useEffect(effect, [effect]) };
});
jest.mock('@expo/vector-icons', () => ({ Ionicons: 'Icon' }));
jest.mock('react-native-safe-area-context', () => ({ SafeAreaView: 'SafeAreaView' }));
jest.mock('@/components/ui/Toast', () => ({ useToast: () => ({ showToast: (...args: unknown[]) => mockToast(...args), toast: null }) }));
jest.mock('@/components/ui/AnyvoButton', () => ({ AnyvoButton: ({ label, onPress }: { label: string; onPress: () => void }) => <MockTouchableOpacity onPress={onPress}><MockText>{label}</MockText></MockTouchableOpacity> }));
jest.mock('@/components/ui/KeyboardAwareScrollView', () => ({ KeyboardAwareScrollView: ({ children }: { children: React.ReactNode }) => <>{children}</> }));
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/services/dogs', () => ({ getDogById: (...args: unknown[]) => mockDog(...args) }));
jest.mock('@/services/dogCareService', () => ({
  ...jest.requireActual('@/services/dogCareService'),
  loadDogCareProfile: (...args: unknown[]) => mockLoadProfile(...args),
  saveDogCareProfile: (...args: unknown[]) => mockSave(...args),
}));

let node: ReactTestRenderer;
const text = () => node.root.findAll(n => (n as unknown as { type: unknown }).type === Text).map(n => n.props.children).flat().join(' ');
const buttons = (label: string) => node.root.findAll(n => (n as unknown as { type: unknown }).type === TouchableOpacity).filter(n => n.findAll(c => (c as unknown as { type: unknown }).type === Text).some(c => c.props.children === label));
async function render() { await act(async () => { node = TestRenderer.create(<DogCareProfileRoute />); }); }

beforeEach(() => {
  mockDog.mockReset().mockResolvedValue({ data: { id: 'd', name: 'Malu', owner_id: 'owner' }, error: null });
  mockLoadProfile.mockReset().mockResolvedValue({ data: { feeding: 'Bestehend', daily_routine: null, good_to_know: null, emergency_contact: null, emergency_vet: null }, error: null });
  mockSave.mockReset().mockResolvedValue({ error: null }); mockToast.mockReset();
});
afterEach(() => { if (node) act(() => node.unmount()); });

it('never offers saving after a failed load, so an existing sheet cannot be emptied', async () => {
  mockLoadProfile.mockResolvedValue({ data: null, error: { message: 'offline' } });
  await render();
  expect(text()).toContain('care.loadFailed');
  expect(buttons('care.save')).toHaveLength(0);
  expect(mockSave).not.toHaveBeenCalled();
});

it('loads the existing sheet and saves edits', async () => {
  await render();
  const inputs = node.root.findAllByType(TextInput);
  expect(inputs[0].props.value).toBe('Bestehend');
  await act(async () => { inputs[1].props.onChangeText('Gassi 7:00'); });
  await act(async () => { buttons('care.save')[0].props.onPress(); });
  expect(mockSave).toHaveBeenCalledWith('d', { feeding: 'Bestehend', daily_routine: 'Gassi 7:00', good_to_know: null, emergency_contact: null, emergency_vet: null }, []);
  expect(mockToast).toHaveBeenCalledWith('care.saved');
});

it('keeps input on save failure', async () => {
  mockSave.mockResolvedValue({ error: { message: 'x' } });
  await render();
  await act(async () => { node.root.findAllByType(TextInput)[2].props.onChangeText('Neu'); });
  await act(async () => { buttons('care.save')[0].props.onPress(); });
  expect(mockToast).toHaveBeenCalledWith('care.saveFailed');
  expect(node.root.findAllByType(TextInput)[2].props.value).toBe('Neu');
});

it('does not open the editor for a dog owned by someone else', async () => {
  mockDog.mockResolvedValue({ data: { id: 'd', name: 'Malu', owner_id: 'someone-else' }, error: null });
  await render();
  expect(text()).toContain('health.shareOwnerOnly');
  expect(buttons('care.save')).toHaveLength(0);
});
