import React from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { Text, TextInput, TouchableOpacity, Text as MockText, TouchableOpacity as MockTouchableOpacity } from 'react-native';
import DogCareProfileRoute from '../[id]';

const mockLoadProfile = jest.fn(); const mockSave = jest.fn(); const mockDog = jest.fn(); const mockToast = jest.fn();
jest.mock('@/lib/session-context', () => ({ useSession: () => ({ user: { id: 'owner' } }) }));
jest.mock('@/i18n', () => ({ useT: () => ({ locale: 'de', t: (key: string, params?: Record<string, string>) => params ? `${key}:${Object.values(params).join('|')}` : key }) }));
jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual('react');
  return { useLocalSearchParams: () => ({ id: 'd' }), useRouter: () => ({ back: jest.fn() }), useFocusEffect: (effect: () => void) => useEffect(effect, [effect]) };
});
jest.mock('@expo/vector-icons', () => ({ Ionicons: 'Icon' }));
jest.mock('react-native-safe-area-context', () => ({ SafeAreaView: 'SafeAreaView' }));
jest.mock('@/components/ui/Toast', () => ({ useToast: () => ({ showToast: (...args: unknown[]) => mockToast(...args), toast: null }) }));
jest.mock('@/components/ui/AnyvoButton', () => ({ AnyvoButton: ({ label, onPress }: { label: string; onPress: () => void }) => <MockTouchableOpacity onPress={onPress}><MockText>{label}</MockText></MockTouchableOpacity> }));
jest.mock('@/components/ui/AnyvoBottomSheet', () => ({ AnyvoBottomSheet: ({ visible, children }: { visible: boolean; children: React.ReactNode }) => visible ? <>{children}</> : null }));
jest.mock('@/components/ui/KeyboardAwareScrollView', () => ({ KeyboardAwareScrollView: ({ children }: { children: React.ReactNode }) => <>{children}</> }));
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/services/dogs', () => ({ getDogById: (...args: unknown[]) => mockDog(...args) }));
jest.mock('@/services/dogCareService', () => ({
  ...jest.requireActual('@/services/dogCareService'),
  loadDogCareProfile: (...args: unknown[]) => mockLoadProfile(...args),
  saveDogCareProfileChecked: (...args: unknown[]) => mockSave(...args),
}));

const EMPTY = { feeding: null, daily_routine: null, good_to_know: null, emergency_contact: null, emergency_vet: null };
let node: ReactTestRenderer;
const text = () => node.root.findAll(n => (n as unknown as { type: unknown }).type === Text).map(n => n.props.children).flat().join(' ');
const buttons = (label: string) => node.root.findAll(n => (n as unknown as { type: unknown }).type === TouchableOpacity).filter(n => n.findAll(c => (c as unknown as { type: unknown }).type === Text).some(c => c.props.children === label));
async function render() { await act(async () => { node = TestRenderer.create(<DogCareProfileRoute />); }); }

beforeEach(() => {
  mockDog.mockReset().mockResolvedValue({ data: { id: 'd', name: 'Malu', owner_id: 'owner' }, error: null });
  mockLoadProfile.mockReset().mockResolvedValue({ data: { ...EMPTY, feeding: 'Bestehend' }, version: 'v1', error: null });
  mockSave.mockReset().mockImplementation(async (_dog: string, input: unknown) => ({ status: 'saved', snapshot: { values: input, version: 'v2' }, fromOtherDevice: [], otherChangedAt: null })); mockToast.mockReset();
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
  expect(mockSave).toHaveBeenCalledWith('d', { ...EMPTY, feeding: 'Bestehend', daily_routine: 'Gassi 7:00' }, { values: { ...EMPTY, feeding: 'Bestehend' }, version: 'v1' }, []);
  expect(mockToast).toHaveBeenCalledWith('care.saved');
});

it('keeps input on save failure', async () => {
  mockSave.mockResolvedValue({ status: 'error', error: { message: 'x' } });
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

it('shows fields taken over from another device and fills them into the form', async () => {
  mockSave.mockResolvedValue({ status: 'saved', snapshot: { values: { ...EMPTY, feeding: 'Bestehend', good_to_know: 'Vom Tablet' }, version: 'v3' }, fromOtherDevice: ['good_to_know'], otherChangedAt: null });
  await render();
  await act(async () => { buttons('care.save')[0].props.onPress(); });
  expect(mockToast).toHaveBeenCalledWith('care.savedMerged:care.goodToKnow');
  expect(node.root.findAllByType(TextInput)[2].props.value).toBe('Vom Tablet');
  // Nächstes Speichern prüft gegen die neue Version.
  await act(async () => { buttons('care.save')[0].props.onPress(); });
  expect(mockSave.mock.calls[1][2].version).toBe('v3');
});

it('lets the person choose per field on a conflict and saves against the newer version', async () => {
  const current = { values: { ...EMPTY, feeding: 'Andere', emergency_vet: 'Praxis' }, version: 'v4' };
  mockSave.mockResolvedValueOnce({ status: 'conflict', current, proposal: { ...EMPTY, feeding: 'Meine', emergency_vet: 'Praxis' }, conflicts: ['feeding'] });
  await render();
  await act(async () => { node.root.findAllByType(TextInput)[0].props.onChangeText('Meine'); });
  await act(async () => { buttons('care.save')[0].props.onPress(); });
  expect(text()).toContain('care.conflictBody:care.feeding');
  expect(text()).toContain('Andere');
  expect(mockToast).not.toHaveBeenCalled();
  const theirs = node.root.findAll(n => n.props.accessibilityLabel === 'care.conflictTheirs' && n.props.onPress)[0];
  await act(async () => { theirs.props.onPress(); });
  const saveButtons = buttons('care.save');
  await act(async () => { saveButtons[saveButtons.length - 1].props.onPress(); });
  expect(mockSave).toHaveBeenLastCalledWith('d', { ...EMPTY, feeding: 'Andere', emergency_vet: 'Praxis' }, current, []);
  expect(mockToast).toHaveBeenCalledWith('care.saved');
  expect(node.root.findAllByType(TextInput)[0].props.value).toBe('Andere');
  expect(node.root.findAllByType(TextInput)[4].props.value).toBe('Praxis');
});

it('keeps own input when the conflict dialog is cancelled', async () => {
  mockSave.mockResolvedValueOnce({ status: 'conflict', current: { values: { ...EMPTY, feeding: 'Andere' }, version: 'v4' }, proposal: { ...EMPTY, feeding: 'Meine' }, conflicts: ['feeding'] });
  await render();
  await act(async () => { node.root.findAllByType(TextInput)[0].props.onChangeText('Meine'); });
  await act(async () => { buttons('care.save')[0].props.onPress(); });
  await act(async () => { buttons('health.shareCancel')[0].props.onPress(); });
  expect(text()).not.toContain('care.conflictBody');
  expect(node.root.findAllByType(TextInput)[0].props.value).toBe('Meine');
});

// Uhrzeit der anderen Änderung (Entscheid Nutzerin 02.12.2026).
const at = (hours: number, minutes: number, daysAgo = 0) => { const d = new Date(); d.setDate(d.getDate() - daysAgo); d.setHours(hours, minutes, 0, 0); return d; };

it('names the time of the other change when fields were taken over', async () => {
  const changed = at(14, 32);
  mockSave.mockResolvedValue({ status: 'saved', snapshot: { values: { ...EMPTY, feeding: 'Bestehend', good_to_know: 'Vom Tablet' }, version: 'v3' }, fromOtherDevice: ['good_to_know'], otherChangedAt: changed.toISOString() });
  await render();
  await act(async () => { buttons('care.save')[0].props.onPress(); });
  expect(mockToast).toHaveBeenCalledWith('care.savedMergedAt:care.changedAtTime:14:32|care.goodToKnow');
});

it('names date and time in the conflict dialog when the other change was on another day', async () => {
  const changed = at(9, 5, 1);
  const date = `${String(changed.getDate()).padStart(2, '0')}.${String(changed.getMonth() + 1).padStart(2, '0')}.${changed.getFullYear() === new Date().getFullYear() ? '' : changed.getFullYear()}`;
  mockSave.mockResolvedValueOnce({ status: 'conflict', current: { values: { ...EMPTY, feeding: 'Andere' }, version: changed.toISOString() }, proposal: { ...EMPTY, feeding: 'Meine' }, conflicts: ['feeding'] });
  await render();
  await act(async () => { node.root.findAllByType(TextInput)[0].props.onChangeText('Meine'); });
  await act(async () => { buttons('care.save')[0].props.onPress(); });
  expect(text()).toContain(`care.conflictBodyAt:care.feeding|care.changedAtDate:${date}|09:05`);
  expect(node.root.findAllByType(TextInput)[0].props.value).toBe('Meine');
});

it('falls back to the text without time when the version is no valid timestamp', async () => {
  mockSave.mockResolvedValueOnce({ status: 'conflict', current: { values: { ...EMPTY, feeding: 'Andere' }, version: 'kaputt' }, proposal: { ...EMPTY, feeding: 'Meine' }, conflicts: ['feeding'] });
  await render();
  await act(async () => { node.root.findAllByType(TextInput)[0].props.onChangeText('Meine'); });
  await act(async () => { buttons('care.save')[0].props.onPress(); });
  expect(text()).toContain('care.conflictBody:care.feeding');
  expect(text()).not.toContain('care.conflictBodyAt');
});
