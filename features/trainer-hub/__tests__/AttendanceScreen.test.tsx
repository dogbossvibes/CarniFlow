import React from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { Share, Text, Text as MockText, TouchableOpacity as MockTouchableOpacity, View as MockView } from 'react-native';
import { AttendanceScreen } from '../AttendanceScreen';
import type { AttendanceList } from '../model';

const mockGet = jest.fn();
const mockSet = jest.fn();
const mockConf = jest.fn();
const mockToast = jest.fn();
const mockPush = jest.fn();
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/services/trainerHubService', () => ({
  getAttendance: (...a: unknown[]) => mockGet(...a),
  setAttendance: (...a: unknown[]) => mockSet(...a),
  getCourseConfirmation: (...a: unknown[]) => mockConf(...a),
}));
jest.mock('expo-router', () => {
  const R = jest.requireActual('react');
  return {
    useRouter: () => ({ back: jest.fn(), canGoBack: () => true, replace: jest.fn(), push: mockPush }),
    useFocusEffect: (cb: () => void) => R.useEffect(cb, [cb]),
  };
});
jest.mock('react-native-safe-area-context', () => ({ SafeAreaView: ({ children }: { children: React.ReactNode }) => <MockView>{children}</MockView> }));
jest.mock('@/components/ui/Toast', () => ({ useToast: () => ({ showToast: mockToast, toast: null }) }));
jest.mock('@/lib/haptics', () => ({ haptic: { success: jest.fn(), error: jest.fn(), light: jest.fn() } }));
jest.mock('@expo/vector-icons', () => ({ Ionicons: 'Icon' }));
jest.mock('@/i18n/format', () => ({ formatDate: () => 'Mi 9. Dez' }));
const tr = (key: string, params?: Record<string, unknown>) => (params ? `${key}:${Object.values(params).join(',')}` : key);
jest.mock('../i18nStage3', () => ({ useTrainerHub3T: () => tr }));
jest.mock('@/components/ui/AnyvoButton', () => ({
  AnyvoButton: ({ label, onPress }: { label: string; onPress: () => void }) =>
    <MockTouchableOpacity testID={`btn-${label}`} onPress={onPress}><MockText>{label}</MockText></MockTouchableOpacity>,
}));

const list = (over: Partial<AttendanceList> = {}): AttendanceList => ({
  canEdit: true,
  plan: { planId: 'p3', groupId: 'g1', groupTitle: 'Welpen', title: 'Termin 3', startsAt: '2026-12-09T17:00:00Z', status: 'started', index: 4, total: 8 },
  people: [
    { userId: 'a', name: 'Anna', isMe: false, dog: 'Bella', declined: false, status: 'open', presentSoFar: 2, heldSoFar: 3 },
    { userId: 'd', name: 'Daniel', isMe: false, dog: null, declined: true, status: 'excused', presentSoFar: 1, heldSoFar: 3 },
  ],
  ...over,
});

let node: ReactTestRenderer;
const text = () => node.root.findAll(n => (n as unknown as { type: unknown }).type === Text).map(n => [n.props.children].flat().join('')).join(' | ');
const press = (id: string) => node.root.findAll(n => n.props.testID === id && typeof n.props.onPress === 'function')[0].props.onPress();
afterEach(() => { if (node) act(() => node.unmount()); jest.clearAllMocks(); });

it('Leitung hakt ab, Zahlen laufen mit; Fehler setzt zurück', async () => {
  mockGet.mockResolvedValue({ list: list(), error: false });
  mockSet.mockResolvedValue(true);
  await act(async () => { node = TestRenderer.create(<AttendanceScreen planId="p3" />); });
  expect(text()).toContain('attTerm:4,8');
  expect(text()).toContain('Anna · Bella');
  expect(text()).toContain('attDeclined');
  await act(async () => { press('att-a-present'); });
  expect(mockSet).toHaveBeenCalledWith('p3', 'a', 'present');
  expect(text()).toContain('attSoFar:3,3');
  // Nochmals tippen = zurück auf offen
  await act(async () => { press('att-a-present'); });
  expect(mockSet).toHaveBeenLastCalledWith('p3', 'a', 'open');
  mockSet.mockResolvedValue(false);
  await act(async () => { press('att-d-absent'); });
  expect(mockToast).toHaveBeenCalledWith('attSaveFailed');
  expect(node.root.findAll(n => n.props.testID === 'att-d-excused' && n.props.accessibilityState?.selected === true).length).toBeGreaterThan(0);
  await act(async () => { press('btn-attHomework'); });
  expect(mockPush).toHaveBeenCalledWith({ pathname: '/trainer/announce', params: { groupId: 'g1' } });
});

it('Mitglied sieht nur sich und teilt die Kursbestätigung', async () => {
  mockGet.mockResolvedValue({ list: list({ canEdit: false, people: [
    { userId: 'me', name: 'Max', isMe: true, dog: null, declined: false, status: 'present', presentSoFar: 3, heldSoFar: 3 }] }), error: false });
  mockConf.mockResolvedValue({ name: 'Max', groupTitle: 'Welpen', held: 3, total: 8, present: 3, dates: ['2026-12-01T17:00:00Z'], issuedBy: 'Lea' });
  const share = jest.spyOn(Share, 'share').mockResolvedValue({ action: 'sharedAction' } as never);
  await act(async () => { node = TestRenderer.create(<AttendanceScreen planId="p3" />); });
  expect(text()).toContain('attMine');
  expect(node.root.findAll(n => n.props.testID === 'att-me-present').length).toBe(0);
  await act(async () => { press('btn-attConfirm'); });
  expect(mockConf).toHaveBeenCalledWith('g1', null);
  expect(share.mock.calls[0][0].message).toContain('confText:Max,Welpen,3,3,✓ Mi 9. Dez,Lea');
  share.mockRestore();
});
