import React from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { Alert, Linking, Share, Text, TouchableOpacity, Text as MockText, TouchableOpacity as MockTouchableOpacity, TextInput as MockTextInput } from 'react-native';
import { EmergencyLostCard } from '../EmergencyLostCard';

const mockLoad = jest.fn(); const mockStart = jest.fn(); const mockUpdate = jest.fn(); const mockEnd = jest.fn(); const mockCare = jest.fn();
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/i18n', () => ({ useT: () => ({ t: (key: string, v?: Record<string, unknown>) => (v?.name ? `${key}:${v.name}` : key) }) }));
jest.mock('@/i18n/format', () => ({ formatDate: () => 'DATE', formatTime: () => 'TIME' }));
jest.mock('@expo/vector-icons', () => ({ Ionicons: 'Icon' }));
jest.mock('@/components/ui/AnyvoButton', () => ({ AnyvoButton: ({ label, onPress }: { label: string; onPress: () => void }) => <MockTouchableOpacity onPress={onPress}><MockText>{label}</MockText></MockTouchableOpacity> }));
jest.mock('@/components/ui/Input', () => ({ Input: ({ label, value, onChangeText }: { label: string; value: string; onChangeText: (v: string) => void }) => <MockTextInput accessibilityLabel={label} value={value} onChangeText={onChangeText} /> }));
jest.mock('@/services/dogCareService', () => ({ loadDogCareProfile: (...a: unknown[]) => mockCare(...a) }));
jest.mock('@/services/emergencyCardService', () => ({
  ...jest.requireActual('@/services/emergencyCardService'),
  loadEmergencyLost: (...a: unknown[]) => mockLoad(...a),
  startLostMode: (...a: unknown[]) => mockStart(...a),
  updateLostDetails: (...a: unknown[]) => mockUpdate(...a),
  endLostMode: (...a: unknown[]) => mockEnd(...a),
}));

let node: ReactTestRenderer;
const toast = jest.fn();
const text = () => node.root.findAll(n => (n as unknown as { type: unknown }).type === Text).map(n => [n.props.children].flat().join('')).join(' ');
const press = async (label: string) => {
  const button = node.root.findAll(n => (n as unknown as { type: unknown }).type === TouchableOpacity && typeof n.props.onPress === 'function')
    .find(n => n.findAll(c => (c as unknown as { type: unknown }).type === Text).some(c => [c.props.children].flat().join('').startsWith(label)));
  if (!button) throw new Error(label);
  await act(async () => { await button.props.onPress?.(); });
};
const input = (label: string) => node.root.find(n => n.props.accessibilityLabel === label && typeof n.props.onChangeText === 'function');
const render = async (props: Partial<React.ComponentProps<typeof EmergencyLostCard>> = {}) => {
  await act(async () => { node = TestRenderer.create(<EmergencyLostCard cardId="c1" dogId="d" dogName="Bluna" link="https://www.anyvo.app/notfall#TOKEN" isSwiss showToast={toast} {...props} />); });
};
const off = { lost_since: null, lost_until: null, lost_phone: null, lost_area: null, lost_note: null };
const on = { lost_since: new Date(Date.now() - 3_600_000).toISOString(), lost_until: new Date(Date.now() + 13 * 86_400_000).toISOString(), lost_phone: '079 123 45 67', lost_area: 'Altstetten', lost_note: 'scheu' };

beforeEach(() => {
  mockLoad.mockReset().mockResolvedValue(off); mockStart.mockReset(); mockUpdate.mockReset().mockResolvedValue({ error: null });
  mockEnd.mockReset().mockResolvedValue({ error: null }); mockCare.mockReset().mockResolvedValue({ data: { emergency_contact: 'Sandra 079 999 88 77' }, error: null });
  toast.mockReset();
});
afterEach(() => { if (node) act(() => node.unmount()); jest.restoreAllMocks(); });

it('stays hidden when the database does not know the missing mode yet', async () => {
  mockLoad.mockResolvedValue(null);
  await render();
  expect(node.toJSON()).toBeNull();
});

it('starts the missing mode with the phone from the emergency contact as suggestion', async () => {
  mockStart.mockResolvedValue({ data: { ...on, lost_phone: '079 999 88 77', lost_area: 'Werdhölzli', lost_note: null }, error: null });
  await render();
  expect(text()).toContain('emergency.lostIntro');
  await press('emergency.lostStart:Bluna');
  expect(input('emergency.lostPhone').props.value).toBe('079 999 88 77');
  await act(async () => { input('emergency.lostArea').props.onChangeText('Werdhölzli'); });
  await press('emergency.lostConfirm');
  expect(mockStart).toHaveBeenCalledWith('c1', { phone: '079 999 88 77', area: 'Werdhölzli', note: '' });
  expect(toast).toHaveBeenLastCalledWith('emergency.lostStarted');
  expect(text()).toContain('emergency.lostFound:Bluna');
  expect(text()).toContain('emergency.lostOfficialCH:Bluna');
});

it('does not switch on when saving fails', async () => {
  mockStart.mockResolvedValue({ data: null, error: { message: 'x' } });
  await render();
  await press('emergency.lostStart:Bluna');
  await press('emergency.lostConfirm');
  expect(toast).toHaveBeenLastCalledWith('emergency.saveFailed');
  expect(text()).toContain('emergency.lostConfirm');
  expect(text()).not.toContain('emergency.lostFound');
});

it('shows the active mode, saves changes and ends it after confirmation', async () => {
  mockLoad.mockResolvedValue(on);
  await render();
  expect(text()).toContain('emergency.lostActiveSince');
  expect(text()).not.toContain('emergency.lostSave');
  await act(async () => { input('emergency.lostNote').props.onChangeText('sehr scheu'); });
  await press('emergency.lostSave');
  expect(mockUpdate).toHaveBeenCalledWith('c1', { phone: '079 123 45 67', area: 'Altstetten', note: 'sehr scheu' });
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  await press('emergency.lostFound:Bluna');
  mockLoad.mockResolvedValue({ ...on, lost_until: new Date().toISOString() });
  const confirm = (alert.mock.calls.at(-1)?.[2] ?? []).find(b => b.text === 'emergency.lostFound:Bluna');
  await act(async () => { confirm?.onPress?.(); });
  expect(mockEnd).toHaveBeenCalledWith('c1', on.lost_since);
  expect(toast).toHaveBeenLastCalledWith('emergency.lostEnded:Bluna');
  expect(text()).toContain('emergency.lostIntro');
});

it('shares and previews the same link, and links to animundo only in Switzerland', async () => {
  mockLoad.mockResolvedValue(on);
  const share = jest.spyOn(Share, 'share').mockResolvedValue({ action: 'sharedAction', activityType: undefined });
  const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
  await render();
  await press('emergency.lostShare');
  expect(share.mock.calls[0][0]).toEqual({ message: 'emergency.lostShareMessage:Bluna\nhttps://www.anyvo.app/notfall#TOKEN' });
  await press('emergency.lostPreview');
  expect(open).toHaveBeenLastCalledWith('https://www.anyvo.app/notfall#TOKEN');
  await press('emergency.lostOpenAnimundo');
  expect(open).toHaveBeenLastCalledWith('https://www.animundo.ch/vermisstmeldung/');
  act(() => node.unmount());
  await render({ isSwiss: false });
  expect(text()).toContain('emergency.lostOfficialOther:Bluna');
  expect(text()).not.toContain('emergency.lostOpenAnimundo');
});

it('hides preview and share when the link is not on this device', async () => {
  mockLoad.mockResolvedValue(on);
  await render({ link: null });
  expect(text()).not.toContain('emergency.lostPreview');
  expect(text()).not.toContain('emergency.lostShare');
  expect(text()).toContain('emergency.lostFound:Bluna');
});
