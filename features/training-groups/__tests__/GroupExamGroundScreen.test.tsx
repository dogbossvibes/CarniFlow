import React from 'react';
import { Alert } from 'react-native';
import renderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { GroupApiError } from '@/features/tracking-exchange/groups/groupRpc';
import Screen from '../exams/GroupExamGroundScreen';

// Fährtengelände-Planer: Leitung zeichnet, teilt und teilt zu; Mitglieder sehen nur ihr Feld.
const G = '10000000-0000-4000-8000-000000000001', X = '90000000-0000-4000-8000-000000000001';
const ME = 'c3333333-3333-4333-8333-333333333333', ANNA = 'a1111111-1111-4111-8111-111111111111';
const E1 = 'a1000000-0000-4000-8000-000000000001', E2 = 'a1000000-0000-4000-8000-000000000002';
const mockGroundGet = jest.fn(), mockSave = jest.fn(), mockExamGet = jest.fn(), mockPosition = jest.fn();
let mockId = 0;
jest.mock('expo-router', () => ({ useLocalSearchParams: () => ({ examId: '90000000-0000-4000-8000-000000000001', groupId: '10000000-0000-4000-8000-000000000001' }),
  useFocusEffect: (cb: () => void | (() => void)) => { const R = jest.requireActual('react'); R.useEffect(cb, [cb]); } }));
jest.mock('expo-crypto', () => ({ randomUUID: () => `f0000000-0000-4000-8000-${String(++mockId).padStart(12, '0')}` }));
jest.mock('expo-location', () => ({ Accuracy: { High: 6, Balanced: 3 }, requestForegroundPermissionsAsync: async () => ({ status: 'granted' }),
  getCurrentPositionAsync: (...a: unknown[]) => mockPosition(...a) }));
jest.mock('react-native-safe-area-context', () => ({ SafeAreaView: 'SafeArea' }));
jest.mock('@expo/vector-icons', () => ({ Ionicons: 'Ionicons' }));
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/components/ui/AnyvoCard', () => ({ AnyvoCard: 'AnyvoCard' }));
jest.mock('@/components/ui/AnyvoButton', () => ({ AnyvoButton: 'AnyvoButton' }));
jest.mock('@/features/contacts/ContactScreenHeader', () => ({ ContactScreenHeader: 'Header' }));
jest.mock('@/i18n', () => ({ useT: () => ({ t: (k: string) => k }) }));
jest.mock('../exams/i18n', () => ({ useClubExamT: () => (k: string) => k }));
jest.mock('../exams/groundI18n', () => ({ useExamGroundT: () => (k: string, p?: Record<string, unknown>) => (p ? `${k}:${JSON.stringify(p)}` : k) }));
jest.mock('../exams/GroundMap', () => ({ GroundMap: 'GroundMap' }));
let mockUser = ANNA;
const mockServices = {
  get userId() { return mockUser; },
  grounds: { get: (...a: unknown[]) => mockGroundGet(...a), save: (...a: unknown[]) => mockSave(...a) },
  exams: { get: (...a: unknown[]) => mockExamGet(...a) },
  groups: { list: async () => ({ groups: [{ groupId: G, title: 'KV Muster', members: [
    { userId: ANNA, displayName: 'Anna' }, { userId: ME, displayName: 'Carla' }] }] }) },
};
jest.mock('../groupHub', () => ({ ...jest.requireActual('../groupHub'), useGroupServices: () => mockServices }));

const LAT = 47.4, LNG = 8.5, dLat = (m: number) => m / 110_540, dLng = (m: number) => m / (Math.cos((LAT * Math.PI) / 180) * 111_320);
const corner = (x: number, y: number) => ({ lat: LAT + dLat(y), lng: LNG + dLng(x) });
const entry = (entryId: string, over: Record<string, unknown> = {}) => ({ entryId, handlerUserId: ANNA, handlerName: 'Anna', dog: { dogId: 'd', name: 'Luna', breed: null },
  examType: 'igp', examLevel: '1', state: 'confirmed', updatedAtMs: 1, ...over });
const exam = { examId: X, groupId: G, title: 'Herbstprüfung', examDate: '2099-05-01', examKinds: ['igp', 'bh'], status: 'published',
  entries: [entry(E1), entry(E2, { handlerUserId: ME, dog: { dogId: 'm', name: 'Mira', breed: null }, examType: 'fh' }), entry('a1000000-0000-4000-8000-000000000003', { examType: 'bh' })] };
const field = (over: Record<string, unknown> = {}) => ({ fieldId: 'f0000000-0000-4000-8000-0000000000aa', label: 'A',
  polygon: [corner(0, 0), corner(100, 0), corner(100, 100), corner(0, 100)], entryId: null, layerUserId: null, layAt: null, searchAt: null, note: null, start: null, ...over });

let tree: ReactTestRenderer;
afterEach(() => { act(() => tree.unmount()); jest.clearAllMocks(); mockUser = ANNA; mockId = 0; });
const texts = (): string[] => tree.root.findAll(n => typeof n.props.children === 'string' || Array.isArray(n.props.children))
  .flatMap(n => ([] as unknown[]).concat(n.props.children)).filter((x): x is string => typeof x === 'string');
const button = (label: string) => tree.root.findAll(n => (n.type as unknown) === 'AnyvoButton' && n.props.label === label)[0];
const press = (testID: string) => tree.root.findAll(n => n.props.testID === testID && typeof n.props.onPress === 'function')[0].props.onPress();
const byId = (testID: string) => tree.root.findAll(n => n.props.testID === testID)[0];
const map = () => tree.root.findAll(n => (n.type as unknown) === 'GroundMap')[0];

it('Leitung: Fläche zeichnen, in Felder teilen, zuteilen und speichern', async () => {
  mockGroundGet.mockResolvedValue({ ground: null, canPlan: true });
  mockExamGet.mockResolvedValue({ exam, canPlan: true });
  mockSave.mockImplementation(async (_x: string, input: { outline: unknown; fields: unknown[]; permissionOk: boolean }) => ({
    ground: { examId: X, outline: input.outline, permissionOk: input.permissionOk, updatedAtMs: 9, fields: input.fields }, canPlan: true }));
  await act(async () => { tree = renderer.create(<Screen />); });
  expect(texts()).toContain('outlineHint');
  await act(async () => { button('save').props.onPress(); });
  expect(mockSave).not.toHaveBeenCalled();                              // nichts geändert
  for (const [x, y] of [[0, 0], [200, 0], [200, 100], [0, 100]]) act(() => { map().props.onAdd(corner(x, y)); });
  expect(texts().some(s => s.startsWith('area:'))).toBe(true);
  act(() => { button('split').props.onPress(); });                      // Standard: 2 Fährten-Starts → 2 Felder
  expect(map().props.fields).toHaveLength(2);
  const [a, b] = map().props.fields;
  expect([a.label, a.entryId, b.label, b.entryId]).toEqual(['A', E1, 'B', E2]);
  act(() => { press(`ground-layer-${a.fieldId}-${ME}`); });
  act(() => { press(`ground-entry-${b.fieldId}-${E1}`); });             // Start wechselt das Feld
  expect(map().props.fields.map((f: { entryId: string | null }) => f.entryId)).toEqual([null, E1]);
  act(() => { byId(`ground-search-${a.fieldId}`).props.onChangeText('9:3'); });
  await act(async () => { button('save').props.onPress(); });
  expect(texts()).toContain('badTime');
  act(() => { byId(`ground-search-${a.fieldId}`).props.onChangeText('10:00'); });
  act(() => { byId('ground-permission').props.onValueChange(true); });
  await act(async () => { button('save').props.onPress(); });
  expect(mockSave).toHaveBeenCalledTimes(1);
  const [examArg, input, base] = mockSave.mock.calls[0];
  expect(examArg).toBe(X);
  expect(base).toBeNull();
  expect(input.permissionOk).toBe(true);
  expect(input.outline).toHaveLength(4);
  expect(input.fields.map((f: { layerUserId: string | null; searchAt: string | null; note: string | null }) => [f.layerUserId, f.searchAt, f.note]))
    .toEqual([[ME, '10:00', null], [null, null, null]]);
  expect(texts()).toContain('saved');
});

it('Leitung: erneutes Teilen fragt nach; Konflikt zeigt «Neu laden»', async () => {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  mockGroundGet.mockResolvedValue({ ground: { examId: X, outline: field().polygon, permissionOk: false, updatedAtMs: 4, fields: [field()] }, canPlan: true });
  mockExamGet.mockResolvedValue({ exam, canPlan: true });
  mockSave.mockRejectedValue(new GroupApiError('GROUP_CONFLICT'));
  await act(async () => { tree = renderer.create(<Screen />); });
  act(() => { button('split').props.onPress(); });
  expect(alert).toHaveBeenCalledWith('split', 'splitText', expect.any(Array));
  act(() => { byId('ground-permission').props.onValueChange(true); });
  await act(async () => { button('save').props.onPress(); });
  expect(mockSave.mock.calls[0][2]).toBe(4);                            // Stand, auf dem geplant wurde
  expect(texts()).toContain('conflict');
  await act(async () => { button('reload').props.onPress(); });
  expect(mockGroundGet).toHaveBeenCalledTimes(2);
  expect(byId('ground-permission').props.value).toBe(false);
  alert.mockRestore();
});

it('Mitglied: sieht das eigene Feld, Zeiten und den Standort-Check', async () => {
  mockUser = ME;
  mockGroundGet.mockResolvedValue({ ground: { examId: X, outline: null, permissionOk: null, updatedAtMs: 4,
    fields: [field({ layerUserId: ME, layAt: '08:30', searchAt: '10:00', note: 'Ab Feldweg', entryId: E1 })] }, canPlan: false });
  mockExamGet.mockResolvedValue({ exam, canPlan: false });
  mockPosition.mockResolvedValue({ coords: { latitude: LAT + dLat(50), longitude: LNG + dLng(150) } });
  await act(async () => { tree = renderer.create(<Screen />); });
  expect(texts()).toContain('youLay:{"label":"A"}');
  expect(texts()).toContain('layAtLine:{"time":"08:30"}');
  expect(texts()).toContain('Ab Feldweg');
  expect(button('save')).toBeUndefined();
  await act(async () => { button('checkLocation').props.onPress(); });
  expect(texts()).toContain('nearField:{"label":"A","m":50}');
});

it('Mitglied ohne Feld bzw. ohne Plan', async () => {
  mockUser = ME;
  mockGroundGet.mockResolvedValue({ ground: null, canPlan: false });
  mockExamGet.mockResolvedValue({ exam, canPlan: false });
  await act(async () => { tree = renderer.create(<Screen />); });
  expect(texts()).toContain('noGround');
  act(() => tree.unmount());
  mockGroundGet.mockResolvedValue({ ground: { examId: X, outline: null, permissionOk: null, updatedAtMs: 4, fields: [] }, canPlan: false });
  await act(async () => { tree = renderer.create(<Screen />); });
  expect(texts()).toContain('noField');
});
