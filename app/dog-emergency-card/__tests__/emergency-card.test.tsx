import React from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { Alert, Share, Text, TouchableOpacity, Text as MockText, TouchableOpacity as MockTouchableOpacity } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import DogEmergencyCardRoute from '../[id]';

const mockDog = jest.fn(); const mockCards = jest.fn(); const mockCreate = jest.fn(); const mockToken = jest.fn(); const mockToast = jest.fn();
const mockRevoke = jest.fn(); const mockUpdate = jest.fn();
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
  revokeEmergencyCard: (...a: unknown[]) => mockRevoke(...a),
  updateEmergencyCardFields: (...a: unknown[]) => mockUpdate(...a),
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
  mockRevoke.mockReset().mockResolvedValue({ error: null }); mockUpdate.mockReset().mockResolvedValue({ error: null });
});
afterEach(() => { if (node) act(() => node.unmount()); jest.restoreAllMocks(); });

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

const oldCard = { ...card, id: 'old', created_at: '2026-12-01T00:00:00Z' };
const newCard = { ...card, id: 'new', created_at: '2026-12-04T00:00:00Z' };
/** Öffnet die Rückfrage und tippt auf den Knopf mit dieser Beschriftung. */
const confirmAlert = async (label: string) => {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  await press(label);
  const buttons = alert.mock.calls.at(-1)?.[2] ?? [];
  const confirm = buttons.find(b => b.text === label);
  if (!confirm) throw new Error(`alert ${label}`);
  await act(async () => { confirm.onPress?.(); });
};

describe('errors never leave a button stuck', () => {
  it('resets the loading state when creating throws, so a second try works', async () => {
    mockCreate.mockRejectedValueOnce(new Error('network'));
    await act(async () => { node = TestRenderer.create(<DogEmergencyCardRoute />); });
    await press('emergency.create');
    expect(mockToast).toHaveBeenLastCalledWith('emergency.saveFailed');
    expect(text()).toContain('emergency.intro');
    await press('emergency.create');
    expect(mockCreate).toHaveBeenCalledTimes(2);
    expect(text()).toContain('QR:');
  });

  it('resets the loading state when saving the content throws', async () => {
    mockCards.mockResolvedValue({ data: [card], error: null }); mockToken.mockResolvedValue('T'.repeat(32));
    mockUpdate.mockRejectedValueOnce(new Error('network'));
    await act(async () => { node = TestRenderer.create(<DogEmergencyCardRoute />); });
    const toggle = node.root.findAll(n => n.props.accessibilityLabel === 'emergency.fieldMicrochip' && typeof n.props.onValueChange === 'function')[0];
    await act(async () => { toggle.props.onValueChange(true); });
    await press('emergency.saveContent');
    expect(mockToast).toHaveBeenLastCalledWith('emergency.saveFailed');
    await press('emergency.saveContent');
    expect(mockUpdate).toHaveBeenCalledTimes(2);
    expect(mockToast).toHaveBeenLastCalledWith('emergency.saved');
  });

  it('resets the loading state when blocking throws and keeps the card', async () => {
    mockCards.mockResolvedValue({ data: [card], error: null });
    mockRevoke.mockRejectedValueOnce(new Error('network'));
    await act(async () => { node = TestRenderer.create(<DogEmergencyCardRoute />); });
    await confirmAlert('emergency.revoke');
    expect(mockToast).toHaveBeenLastCalledWith('emergency.saveFailed');
    expect(text()).toContain('emergency.tokenMissing');
    await confirmAlert('emergency.revoke');
    expect(mockRevoke).toHaveBeenCalledTimes(2);
    expect(mockToast).toHaveBeenLastCalledWith('emergency.revoked');
  });

  it('shows a message instead of an unhandled rejection when copy or share fails', async () => {
    mockCards.mockResolvedValue({ data: [card], error: null }); mockToken.mockResolvedValue('T'.repeat(32));
    jest.spyOn(Clipboard, 'setStringAsync').mockRejectedValueOnce(new Error('clipboard'));
    jest.spyOn(Share, 'share').mockRejectedValueOnce(new Error('share'));
    await act(async () => { node = TestRenderer.create(<DogEmergencyCardRoute />); });
    await press('emergency.copy');
    expect(mockToast).toHaveBeenLastCalledWith('emergency.copyFailed');
    await press('emergency.share');
    expect(mockToast).toHaveBeenLastCalledWith('emergency.shareFailed');
  });
});

describe('replacing a card', () => {
  beforeEach(() => { mockCards.mockResolvedValue({ data: [oldCard], error: null }); });

  it('creates the new card before blocking the old one', async () => {
    mockCreate.mockResolvedValue({ card: newCard, token: 'N'.repeat(32), error: null });
    await act(async () => { node = TestRenderer.create(<DogEmergencyCardRoute />); });
    await confirmAlert('emergency.replace');
    expect(mockCreate.mock.invocationCallOrder[0]).toBeLessThan(mockRevoke.mock.invocationCallOrder[0]);
    expect(mockRevoke).toHaveBeenCalledWith('old');
    expect(text()).toContain(`QR:https://www.anyvo.app/notfall#${'N'.repeat(32)}`);
    expect(text()).not.toContain('emergency.oldStillActive');
  });

  it('keeps the old card valid and untouched when creating the new one fails', async () => {
    mockCreate.mockResolvedValueOnce({ card: null, token: null, error: { message: 'x' } }).mockRejectedValueOnce(new Error('network'));
    await act(async () => { node = TestRenderer.create(<DogEmergencyCardRoute />); });
    await confirmAlert('emergency.replace');
    await confirmAlert('emergency.replace');
    expect(mockCreate).toHaveBeenCalledTimes(2);
    expect(mockRevoke).not.toHaveBeenCalled();
    expect(mockToast).toHaveBeenLastCalledWith('emergency.saveFailed');
    expect(text()).toContain('emergency.tokenMissing');
    expect(text()).toContain('emergency.revoke');
  });

  it('reports a failed block of the old card and lets the owner retry', async () => {
    mockCreate.mockResolvedValue({ card: newCard, token: 'N'.repeat(32), error: null });
    mockRevoke.mockResolvedValueOnce({ error: { message: 'x' } });
    await act(async () => { node = TestRenderer.create(<DogEmergencyCardRoute />); });
    await confirmAlert('emergency.replace');
    expect(mockToast).toHaveBeenLastCalledWith('emergency.replaceRevokeFailed');
    expect(text()).toContain(`QR:https://www.anyvo.app/notfall#${'N'.repeat(32)}`);
    expect(text()).toContain('emergency.oldStillActive');
    await press('emergency.revokeOld');
    expect(mockRevoke).toHaveBeenLastCalledWith('old');
    expect(mockToast).toHaveBeenLastCalledWith('emergency.oldRevoked');
    expect(text()).not.toContain('emergency.oldStillActive');
  });

  it('shows an older card that is still valid after reopening the screen', async () => {
    mockCards.mockResolvedValue({ data: [newCard, oldCard], error: null });
    await act(async () => { node = TestRenderer.create(<DogEmergencyCardRoute />); });
    expect(text()).toContain('emergency.oldStillActive');
    mockRevoke.mockRejectedValueOnce(new Error('network'));
    await press('emergency.revokeOld');
    expect(mockToast).toHaveBeenLastCalledWith('emergency.saveFailed');
    expect(text()).toContain('emergency.oldStillActive');
  });
});
