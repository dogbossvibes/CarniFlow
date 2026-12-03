import React from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { Text, TouchableOpacity, Text as MockText, TouchableOpacity as MockTouchableOpacity } from 'react-native';
import DogEmergencyCardRoute from '../[id]';

const mockDog = jest.fn(); const mockCards = jest.fn(); const mockCreate = jest.fn(); const mockToken = jest.fn(); const mockToast = jest.fn();
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/lib/session-context', () => ({ useSession: () => ({ user: { id: 'owner' } }) }));
jest.mock('@/i18n', () => ({ useT: () => ({ t: (key: string) => key }) }));
jest.mock('@/i18n/format', () => ({ formatDate: () => 'DATE', formatTime: () => 'TIME' }));
jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual('react');
  return { useLocalSearchParams: () => ({ id: 'd' }), useRouter: () => ({ back: jest.fn() }), useFocusEffect: (effect: () => void) => useEffect(effect, [effect]) };
});
jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(async () => true) }));
jest.mock('@expo/vector-icons', () => ({ Ionicons: 'Icon' }));
jest.mock('react-native-safe-area-context', () => ({ SafeAreaView: 'SafeAreaView' }));
jest.mock('@/components/ui/Toast', () => ({ useToast: () => ({ showToast: (...a: unknown[]) => mockToast(...a), toast: null }) }));
jest.mock('@/components/ui/DateField', () => ({ DateField: () => null }));
jest.mock('@/features/contacts/ContactQrCode', () => ({ ContactQrCode: ({ value }: { value: string }) => <MockText>QR:{value}</MockText> }));
jest.mock('@/components/ui/AnyvoButton', () => ({ AnyvoButton: ({ label, onPress, disabled }: { label: string; onPress: () => void; disabled?: boolean }) => <MockTouchableOpacity onPress={disabled ? undefined : onPress}><MockText>{label}</MockText></MockTouchableOpacity> }));
jest.mock('@/services/dogs', () => ({ getDogById: (...a: unknown[]) => mockDog(...a) }));
jest.mock('@/services/emergencyCardService', () => ({
  ...jest.requireActual('@/services/emergencyCardService'),
  loadEmergencyCards: (...a: unknown[]) => mockCards(...a),
  createEmergencyCard: (...a: unknown[]) => mockCreate(...a),
  getStoredEmergencyToken: (...a: unknown[]) => mockToken(...a),
}));

let node: ReactTestRenderer;
const text = () => node.root.findAll(n => (n as unknown as { type: unknown }).type === Text).map(n => [n.props.children].flat().join('')).join(' ');
const press = async (label: string) => {
  const button = node.root.findAll(n => (n as unknown as { type: unknown }).type === TouchableOpacity).find(n => n.findAll(c => (c as unknown as { type: unknown }).type === Text).some(c => c.props.children === label));
  if (!button) throw new Error(label);
  await act(async () => { button.props.onPress?.(); });
};
const card = { id: 'c1', dog_id: 'd', expires_at: null, revoked_at: null, last_opened_at: null, created_at: 'x', show_breed: true, show_allergies: true, show_medications: true, show_vet: true, show_contact: true, show_microchip: false };

beforeEach(() => {
  mockDog.mockReset().mockResolvedValue({ data: { id: 'd', name: 'Malu', owner_id: 'owner' }, error: null });
  mockCards.mockReset().mockResolvedValue({ data: [], error: null });
  mockCreate.mockReset().mockResolvedValue({ card, token: 'T'.repeat(32), error: null });
  mockToken.mockReset().mockResolvedValue(null); mockToast.mockReset();
});
afterEach(() => { if (node) act(() => node.unmount()); });

it('creates a card with the chosen fields and shows its QR link', async () => {
  await act(async () => { node = TestRenderer.create(<DogEmergencyCardRoute />); });
  expect(text()).toContain('emergency.intro');
  await press('emergency.create');
  expect(mockCreate).toHaveBeenCalledWith('d', expect.objectContaining({ show_microchip: false, show_contact: true }), expect.any(String));
  expect(text()).toContain(`QR:https://www.anyvo.app/notfall#${'T'.repeat(32)}`);
});

it('offers a new card instead of a broken QR when the token is not on this device', async () => {
  mockCards.mockResolvedValue({ data: [card], error: null });
  await act(async () => { node = TestRenderer.create(<DogEmergencyCardRoute />); });
  expect(text()).toContain('emergency.tokenMissing');
  expect(text()).not.toContain('QR:');
  expect(text()).toContain('emergency.revoke');
});

it('never opens the editor for someone else’s dog', async () => {
  mockDog.mockResolvedValue({ data: { id: 'd', name: 'Malu', owner_id: 'other' }, error: null });
  await act(async () => { node = TestRenderer.create(<DogEmergencyCardRoute />); });
  expect(text()).toContain('health.shareOwnerOnly');
  expect(text()).not.toContain('emergency.create');
});
