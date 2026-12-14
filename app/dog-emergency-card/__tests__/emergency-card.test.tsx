import React from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { Alert, Share, Text, TouchableOpacity, Text as MockText, TouchableOpacity as MockTouchableOpacity } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import DogEmergencyCardRoute from '../[id]';

const mockDog = jest.fn(); const mockCards = jest.fn(); const mockCreate = jest.fn(); const mockToken = jest.fn(); const mockToast = jest.fn();
const mockRevoke = jest.fn(); const mockUpdate = jest.fn(); const mockGaps = jest.fn(); const mockPush = jest.fn();
const mockLost = jest.fn(); const mockStartLost = jest.fn(); const mockEndLost = jest.fn();
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/lib/session-context', () => ({ useSession: () => ({ user: { id: 'owner' } }) }));
jest.mock('@/i18n', () => ({ useT: () => ({ t: (key: string) => key }) }));
jest.mock('@/i18n/format', () => ({ formatDate: () => 'DATE', formatTime: () => 'TIME' }));
jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual('react');
  return { useLocalSearchParams: () => ({ id: 'd' }), useRouter: () => ({ back: jest.fn(), push: mockPush }), useFocusEffect: (effect: () => void) => useEffect(effect, [effect]) };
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
  loadEmergencyCardGaps: (...a: unknown[]) => mockGaps(...a),
  loadEmergencyLost: (...a: unknown[]) => mockLost(...a),
  startLostMode: (...a: unknown[]) => mockStartLost(...a),
  endLostMode: (...a: unknown[]) => mockEndLost(...a),
}));

let node: ReactTestRenderer;
const text = () => node.root.findAll(n => (n as unknown as { type: unknown }).type === Text).map(n => [n.props.children].flat().join('')).join(' ');
const press = async (label: string) => {
  const button = node.root.findAll(n => (n as unknown as { type: unknown }).type === TouchableOpacity).find(n => n.findAll(c => (c as unknown as { type: unknown }).type === Text).some(c => c.props.children === label));
  if (!button) throw new Error(label);
  await act(async () => { button.props.onPress?.(); });
};
const card = { id: 'c1', dog_id: 'd', expires_at: null, revoked_at: null, last_opened_at: null, created_at: 'x', show_breed: true, show_weight: false, show_allergies: true, show_medications: true, show_vet: true, show_contact: true, show_microchip: false };

beforeEach(() => {
  mockDog.mockReset().mockResolvedValue({ data: { id: 'd', name: 'Malu', owner_id: 'owner' }, error: null });
  mockCards.mockReset().mockResolvedValue({ data: [], error: null });
  mockCreate.mockReset().mockResolvedValue({ card, token: 'T'.repeat(32), error: null });
  mockToken.mockReset().mockResolvedValue(null); mockToast.mockReset();
  mockRevoke.mockReset().mockResolvedValue({ error: null }); mockUpdate.mockReset().mockResolvedValue({ error: null });
  mockGaps.mockReset().mockResolvedValue({}); mockPush.mockReset();
  mockLost.mockReset().mockResolvedValue(null); mockStartLost.mockReset().mockResolvedValue({ data: {}, error: null }); mockEndLost.mockReset().mockResolvedValue({ error: null });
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

describe('hints for empty fields', () => {
  const gaps = {
    show_weight: { kind: 'empty' }, show_allergies: { kind: 'empty' }, show_medications: { kind: 'missingDose', count: 1 },
    show_vet: { kind: 'empty' }, show_contact: { kind: 'empty' }, show_microchip: { kind: 'empty' },
  };
  const tapHint = async (fix: string, index = 0) => {
    const links = node.root.findAll(n => n.props.accessibilityRole === 'link' && typeof n.props.onPress === 'function' && String(n.props.accessibilityLabel).endsWith(fix));
    if (!links[index]) throw new Error(fix);
    await act(async () => { links[index].props.onPress(); });
  };

  it('shows a hint only for switched-on fields without data, and new cards include the weight', async () => {
    mockGaps.mockResolvedValue(gaps);
    await act(async () => { node = TestRenderer.create(<DogEmergencyCardRoute />); });
    expect(mockGaps).toHaveBeenCalledWith('d', 'owner', expect.objectContaining({ id: 'd' }));
    const shown = text();
    expect(shown).toContain('emergency.fieldWeight');
    expect(shown.match(/emergency\.gapNothing/g)).toHaveLength(4); // Gewicht, Allergien, Tierarzt, Kontakt – nicht Chipnummer (aus)
    expect(shown).toContain('emergency.gapMissingDoseOne');
    await press('emergency.create');
    expect(mockCreate).toHaveBeenCalledWith('d', expect.objectContaining({ show_weight: true }), expect.any(String));
  });

  it('leads straight to the place where the data is added', async () => {
    mockGaps.mockResolvedValue(gaps);
    await act(async () => { node = TestRenderer.create(<DogEmergencyCardRoute />); });
    await tapHint('emergency.gapFixHealth');
    expect(mockPush).toHaveBeenLastCalledWith('/dog-health-record/d');
    await tapHint('emergency.gapFixSheet');
    expect(mockPush).toHaveBeenLastCalledWith('/dog-care/d');
    await tapHint('emergency.gapFix');
    expect(mockPush).toHaveBeenLastCalledWith('/dog-health-record/d');
    const toggle = node.root.findAll(n => n.props.accessibilityLabel === 'emergency.fieldMicrochip' && typeof n.props.onValueChange === 'function')[0];
    await act(async () => { toggle.props.onValueChange(true); });
    await tapHint('emergency.gapFixProfile');
    expect(mockPush).toHaveBeenLastCalledWith({ pathname: '/edit-dog', params: { id: 'd' } });
  });

  it('keeps existing cards without weight until the owner switches it on', async () => {
    mockCards.mockResolvedValue({ data: [card], error: null });
    mockGaps.mockResolvedValue(gaps);
    await act(async () => { node = TestRenderer.create(<DogEmergencyCardRoute />); });
    const toggle = node.root.findAll(n => n.props.accessibilityLabel === 'emergency.fieldWeight' && typeof n.props.onValueChange === 'function')[0];
    expect(toggle.props.value).toBe(false);
    expect(text().match(/emergency\.gapNothing/g)).toHaveLength(3);
  });

  it.each([['returns null', () => mockGaps.mockResolvedValue(null)], ['throws', () => mockGaps.mockRejectedValue(new Error('network'))]])('shows neither a hint nor an error when reading the data %s', async (_label, setup) => {
    setup();
    await act(async () => { node = TestRenderer.create(<DogEmergencyCardRoute />); });
    expect(text()).toContain('emergency.intro');
    expect(text()).not.toContain('emergency.gap');
    expect(text()).not.toContain('emergency.loadFailed');
  });

  it('header placeholder is invisible, not tappable and hidden from screen readers', async () => {
    await act(async () => { node = TestRenderer.create(<DogEmergencyCardRoute />); });
    const spacer = node.root.find(n => n.props.importantForAccessibility === 'no-hide-descendants');
    expect(spacer.props.accessibilityElementsHidden).toBe(true);
    expect(spacer.props.pointerEvents).toBe('none');
    expect(spacer.props.onPress).toBeUndefined();
    const style = [spacer.props.style].flat().reduce((a: object, b: object) => ({ ...a, ...b }), {});
    expect(style).toEqual({ width: 48, height: 48 });
  });
});

describe('missing mode when replacing a card', () => {
  const lost = { lost_since: new Date(Date.now() - 3_600_000).toISOString(), lost_until: new Date(Date.now() + 86_400_000).toISOString(), lost_phone: '079', lost_area: 'Wald', lost_note: null };
  beforeEach(() => {
    mockCards.mockResolvedValue({ data: [oldCard], error: null });
    mockCreate.mockResolvedValue({ card: newCard, token: 'N'.repeat(32), error: null });
  });

  it('moves an active missing mode to the new card before blocking the old one', async () => {
    mockLost.mockImplementation(async (id: string) => (id === 'old' ? lost : null));
    await act(async () => { node = TestRenderer.create(<DogEmergencyCardRoute />); });
    await confirmAlert('emergency.replace');
    expect(mockStartLost).toHaveBeenCalledWith('new', { phone: '079', area: 'Wald', note: '' }, lost);
    expect(mockStartLost.mock.invocationCallOrder[0]).toBeLessThan(mockRevoke.mock.invocationCallOrder[0]);
    expect(mockRevoke).toHaveBeenCalledWith('old');
    // Review Charge 69 S1: alte Karte vor dem Sperren beenden.
    expect(mockEndLost).toHaveBeenCalledWith('old');
    expect(mockEndLost.mock.invocationCallOrder[0]).toBeLessThan(mockRevoke.mock.invocationCallOrder[0]);
  });

  it('ends the missing mode on the old card even when blocking it fails', async () => {
    mockLost.mockImplementation(async (id: string) => (id === 'old' ? lost : null));
    mockRevoke.mockResolvedValue({ error: { message: 'x' } });
    await act(async () => { node = TestRenderer.create(<DogEmergencyCardRoute />); });
    await confirmAlert('emergency.replace');
    expect(mockEndLost).toHaveBeenCalledWith('old');
    expect(mockEndLost).not.toHaveBeenCalledWith('new');
    expect(mockToast).toHaveBeenLastCalledWith('emergency.replaceRevokeFailed');
  });

  it('still replaces the card when ending the old missing mode throws', async () => {
    mockLost.mockImplementation(async (id: string) => (id === 'old' ? lost : null));
    mockEndLost.mockRejectedValue(new Error('net'));
    await act(async () => { node = TestRenderer.create(<DogEmergencyCardRoute />); });
    await confirmAlert('emergency.replace');
    expect(mockRevoke).toHaveBeenCalledWith('old');
    expect(mockToast).toHaveBeenLastCalledWith('emergency.created');
  });

  it('keeps the old card valid when the missing mode cannot be moved', async () => {
    mockLost.mockImplementation(async (id: string) => (id === 'old' ? lost : null));
    mockStartLost.mockResolvedValue({ data: null, error: { message: 'x' } });
    await act(async () => { node = TestRenderer.create(<DogEmergencyCardRoute />); });
    await confirmAlert('emergency.replace');
    expect(mockRevoke).not.toHaveBeenCalled();
    expect(mockToast).toHaveBeenLastCalledWith('emergency.replaceRevokeFailed');
    expect(text()).toContain('emergency.oldStillActive');
  });

  // Review Charge 70 K1: Hund darf nach gescheitertem Sperren nicht nirgends mehr «vermisst» sein.
  it('keeps the missing mode on an old card when blocking fails and the current card has none', async () => {
    mockLost.mockImplementation(async (id: string) => (id === 'old' ? lost : null));
    mockStartLost.mockResolvedValue({ data: null, error: { message: 'x' } });
    await act(async () => { node = TestRenderer.create(<DogEmergencyCardRoute />); });
    await confirmAlert('emergency.replace');
    mockRevoke.mockResolvedValue({ error: { message: 'x' } });
    await press('emergency.revokeOld');
    expect(mockRevoke).toHaveBeenCalledWith('old');
    expect(mockEndLost).not.toHaveBeenCalled();
    expect(mockToast).toHaveBeenLastCalledWith('emergency.saveFailed');
  });

  it('ends the missing mode on an old card when blocking fails and the current card has it', async () => {
    mockCards.mockResolvedValue({ data: [newCard, oldCard], error: null });
    mockLost.mockResolvedValue(lost);
    mockRevoke.mockResolvedValue({ error: { message: 'x' } });
    await act(async () => { node = TestRenderer.create(<DogEmergencyCardRoute />); });
    await press('emergency.revokeOld');
    expect(mockEndLost).toHaveBeenCalledWith('old');
    expect(mockEndLost).not.toHaveBeenCalledWith('new');
  });

  it('does not touch the missing mode when it is off', async () => {
    mockLost.mockResolvedValue({ ...lost, lost_until: new Date(Date.now() - 1000).toISOString() });
    await act(async () => { node = TestRenderer.create(<DogEmergencyCardRoute />); });
    await confirmAlert('emergency.replace');
    expect(mockStartLost).not.toHaveBeenCalled();
    expect(mockEndLost).not.toHaveBeenCalled();
    expect(mockRevoke).toHaveBeenCalledWith('old');
  });
});
