import React from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { Alert, Text, Text as MockText, TouchableOpacity as MockTouchableOpacity, View as MockView } from 'react-native';
import { PollScreen } from '../PollScreen';

const mockResults = jest.fn();
const mockFix = jest.fn();
const mockRemind = jest.fn();
const mockSave = jest.fn();
const mockTeil = jest.fn();
const mockToast = jest.fn();
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/services/umfrageService', () => ({
  getUmfrageResults: (...a: unknown[]) => mockResults(...a),
  festlegenUmfrage: (...a: unknown[]) => mockFix(...a),
  erinnernUmfrage: (...a: unknown[]) => mockRemind(...a),
  saveAntwort: (...a: unknown[]) => mockSave(...a),
  setTeilnahme: (...a: unknown[]) => mockTeil(...a),
}));
jest.mock('@/services/calendarService', () => ({ createOwnEvent: jest.fn(async () => ({ error: null })) }));
jest.mock('@/hooks/useSession', () => ({ useSession: () => ({ session: { user: { id: 'me' } } }) }));
jest.mock('expo-router', () => {
  const R = jest.requireActual('react');
  return {
    useRouter: () => ({ back: jest.fn(), canGoBack: () => true, replace: jest.fn() }),
    useFocusEffect: (cb: () => void) => R.useEffect(cb, [cb]),
  };
});
jest.mock('react-native-safe-area-context', () => ({ SafeAreaView: ({ children }: { children: React.ReactNode }) => <MockView>{children}</MockView> }));
jest.mock('@/components/ui/Toast', () => ({ useToast: () => ({ showToast: mockToast, toast: null }) }));
jest.mock('@/lib/haptics', () => ({ haptic: { success: jest.fn(), error: jest.fn(), light: jest.fn() } }));
jest.mock('@expo/vector-icons', () => ({ Ionicons: 'Icon' }));
const tr = (key: string, params?: Record<string, unknown>) => (params ? `${key}:${Object.values(params).join(',')}` : key);
jest.mock('../i18n', () => ({ useUmfrageT: () => tr }));
jest.mock('@/i18n', () => ({ useT: () => ({ t: (k: string) => k }) }));
jest.mock('@/i18n/format', () => ({ formatDate: (d: Date) => `${d.getDate()}.${d.getMonth() + 1}.` }));
jest.mock('@/components/ui/AnyvoButton', () => ({
  AnyvoButton: ({ label, onPress, disabled }: { label: string; onPress: () => void; disabled?: boolean }) =>
    <MockTouchableOpacity testID={`btn-${label}`} onPress={onPress} disabled={disabled}><MockText>{label}</MockText></MockTouchableOpacity>,
}));

const base = (over: Record<string, unknown> = {}) => ({
  id: 'u1', titel: 'Seminar Fährte', trainerName: 'Lea', arten: [], notiz: null, status: 'offen', antwortBis: null,
  plaetze: 2, namenSichtbar: false, erinnertAt: null, festgelegtTerminId: null, isTrainer: true, canAnswer: false,
  termine: [
    { id: 't1', datum: '2026-12-21', von: '09:00', bis: '11:00', ort: 'Wald', ja: 3, evtl: 0, nein: 0 },
    { id: 't2', datum: '2026-12-22', von: '09:00', bis: '11:00', ort: null, ja: 1, evtl: 0, nein: 1 },
  ],
  mine: {}, myTeilnahme: null, invited: 4, answered: 3, zugesagt: 0, warteliste: 0,
  groups: [{ groupId: 'g1', title: 'Welpen' }, { groupId: 'g2', title: 'Fährte' }],
  people: [
    { userId: 'p1', name: 'Anna', groupIds: ['g1'], answers: { t1: 'ja' }, teilnahme: null },
    { userId: 'p2', name: 'Ben', groupIds: ['g2'], answers: { t1: 'ja', t2: 'nein' }, teilnahme: null },
    { userId: 'p3', name: 'Cora', groupIds: ['g2'], answers: {}, teilnahme: null },
  ],
  ...over,
});

let node: ReactTestRenderer;
const text = () => node.root.findAll(n => (n as unknown as { type: unknown }).type === Text).map(n => [n.props.children].flat().join('')).join(' | ');
const byId = (id: string) => node.root.findAll(n => n.props.testID === id && typeof n.props.onPress === 'function')[0];

afterEach(() => { if (node) act(() => node.unmount()); jest.clearAllMocks(); });

it('Trainer:in sieht besten Termin, Warteliste-Hinweis, Gruppenfilter, erinnert und legt fest', async () => {
  mockResults.mockResolvedValue({ results: base(), error: false });
  mockRemind.mockResolvedValue({ reminded: 1, error: null });
  mockFix.mockResolvedValue({ ok: true, error: null });
  await act(async () => { node = TestRenderer.create(<PollScreen umfrageId="u1" />); });
  expect(text()).toContain('Seminar Fährte');
  expect(text()).toContain('best:');
  expect(text()).toContain('bestSeats:2,1');
  expect(text()).toContain('remindInfo:1');
  expect(text()).toContain('Anna');
  // Gruppenfilter: nur Fährte
  const seg = node.root.findAll(n => n.props.accessibilityRole === 'tab' && typeof n.props.onPress === 'function');
  await act(async () => { seg[seg.length - 1].props.onPress(); }); // letzter Reiter = Fährte
  expect(text()).not.toContain('Anna');
  expect(text()).toContain('Cora');

  await act(async () => { byId('poll-remind').props.onPress(); });
  expect(mockRemind).toHaveBeenCalledWith('u1');
  expect(mockToast).toHaveBeenCalledWith('reminded:1');

  const alert = jest.spyOn(Alert, 'alert').mockImplementation((_t, _m, buttons) => { buttons?.[1]?.onPress?.(); });
  await act(async () => { byId('poll-fix-t1').props.onPress(); });
  expect(mockFix).toHaveBeenCalledWith('u1', 't1');
  alert.mockRestore();
});

it('Eingeladene stimmen ab und speichern nur Änderungen', async () => {
  mockResults.mockResolvedValue({ results: base({ isTrainer: false, canAnswer: true, people: [], mine: { t2: 'nein' } }), error: false });
  mockSave.mockResolvedValue({ error: null });
  await act(async () => { node = TestRenderer.create(<PollScreen umfrageId="u1" />); });
  expect(text()).toContain('namesHidden');
  expect(text()).not.toContain('remindInfo');
  const yes = node.root.findAll(n => n.props.accessibilityRole === 'radio' && typeof n.props.onPress === 'function')[0];
  await act(async () => { yes.props.onPress(); });
  await act(async () => { byId('btn-save').props.onPress(); });
  expect(mockSave).toHaveBeenCalledTimes(1);
  expect(mockSave).toHaveBeenCalledWith('t1', 'u1', 'me', 'ja');
  expect(mockToast).toHaveBeenCalledWith('saved');
});

it('nach dem Festlegen: Warteliste-Status, Absagen möglich', async () => {
  mockResults.mockResolvedValue({ results: base({ isTrainer: false, festgelegtTerminId: 't1', status: 'abgeschlossen', myTeilnahme: 'warteliste', zugesagt: 2, warteliste: 1, people: [] }), error: false });
  mockTeil.mockResolvedValue('abgesagt');
  await act(async () => { node = TestRenderer.create(<PollScreen umfrageId="u1" />); });
  expect(text()).toContain('myWait');
  expect(text()).toContain('seatsTaken:2,2');
  expect(text()).toContain('waitInfo');
  expect(node.root.findAll(n => n.props.testID === 'btn-join')).toHaveLength(0);
  await act(async () => { byId('btn-cancel').props.onPress(); });
  expect(mockTeil).toHaveBeenCalledWith('u1', false);
});
