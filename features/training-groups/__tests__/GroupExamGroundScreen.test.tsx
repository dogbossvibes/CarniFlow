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
// Rückfrage vor dem Verlassen: letzter Aufruf zeigt, ob gerade blockiert wird.
const mockPreventRemove = jest.fn();
jest.mock('expo-router', () => ({ useLocalSearchParams: () => ({ examId: '90000000-0000-4000-8000-000000000001', groupId: '10000000-0000-4000-8000-000000000001' }),
  useFocusEffect: (cb: () => void | (() => void)) => { const R = jest.requireActual('react'); R.useEffect(cb, [cb]); },
  usePreventRemove: (...a: unknown[]) => mockPreventRemove(...a) }));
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
jest.mock('../exams/GroundPlaceSearch', () => ({ GroundPlaceSearch: 'GroundPlaceSearch' }));
jest.mock('@/features/web/webI18n', () => ({ useWebT: () => (k: string) => k }));
let mockSignal: ((s: unknown) => void) | null = null;
let mockPresent: unknown[] = [];
jest.mock('@/features/tracking-exchange/groups/examLive', () => ({
  useExamLive: (_x: string, _u: string, cb: (s: unknown) => void) => { mockSignal = cb; return { present: mockPresent, live: true }; } }));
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
afterEach(() => { act(() => tree.unmount()); jest.clearAllMocks(); mockUser = ANNA; mockId = 0; mockPresent = []; mockSignal = null; });
const texts = (): string[] => tree.root.findAll(n => typeof n.props.children === 'string' || Array.isArray(n.props.children))
  .flatMap(n => ([] as unknown[]).concat(n.props.children)).filter((x): x is string => typeof x === 'string');
const button = (label: string) => tree.root.findAll(n => (n.type as unknown) === 'AnyvoButton' && n.props.label === label)[0];
const press = (testID: string) => tree.root.findAll(n => n.props.testID === testID && typeof n.props.onPress === 'function')[0].props.onPress();
const byId = (testID: string) => tree.root.findAll(n => n.props.testID === testID)[0];
const map = () => tree.root.findAll(n => (n.type as unknown) === 'GroundMap')[0];

const blocked = () => mockPreventRemove.mock.calls[mockPreventRemove.mock.calls.length - 1]?.[0];
it('Leitung: Fläche zeichnen, in Felder teilen, zuteilen und speichern', async () => {
  mockGroundGet.mockResolvedValue({ ground: null, canPlan: true });
  mockExamGet.mockResolvedValue({ exam, canPlan: true });
  mockSave.mockImplementation(async (_x: string, input: { outline: unknown; fields: unknown[]; permissionOk: boolean }) => ({
    ground: { examId: X, outline: input.outline, permissionOk: input.permissionOk, updatedAtMs: 9, fields: input.fields }, canPlan: true }));
  await act(async () => { tree = renderer.create(<Screen />); });
  expect(texts()).toContain('outlineHint');
  await act(async () => { button('save').props.onPress(); });
  expect(mockSave).not.toHaveBeenCalled();                              // nichts geändert
  expect(blocked()).toBe(false);                                        // Verlassen ohne Rückfrage
  for (const [x, y] of [[0, 0], [200, 0], [200, 100], [0, 100]]) act(() => { map().props.onAdd(corner(x, y)); });
  expect(texts().some(s => s.startsWith('area:'))).toBe(true);
  expect(blocked()).toBe(true);                                         // ungespeichert: Rückfrage beim Verlassen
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
  expect(blocked()).toBe(false);                                        // gespeichert: keine Rückfrage mehr
});

it('App: Ort suchen setzt die Karte; Ecke antippen, gezielt löschen und Punkt danach einfügen', async () => {
  mockGroundGet.mockResolvedValue({ ground: null, canPlan: true });
  mockExamGet.mockResolvedValue({ exam, canPlan: true });
  await act(async () => { tree = renderer.create(<Screen />); });
  const flyTo = jest.fn();
  act(() => { map().props.onReady({ flyTo }); });
  const search = tree.root.findAll(n => (n.type as unknown) === 'GroundPlaceSearch')[0];
  act(() => { search.props.onPick({ id: 'ch:1', label: 'Kallnach', detail: null, lat: 47.02, lng: 7.23, source: 'swisstopo' }); });
  expect(flyTo).toHaveBeenCalledWith({ lat: 47.02, lng: 7.23 });
  for (const [x, y] of [[0, 0], [200, 0], [200, 100], [0, 100]]) act(() => { map().props.onAdd(corner(x, y)); });
  expect(button('ptDelete')).toBeUndefined();                          // erst nach Antippen einer Ecke
  act(() => { map().props.onPointSelect(1); });
  expect(map().props.activePoint).toBe(1);
  act(() => { button('ptDelete').props.onPress(); });
  expect(map().props.outline).toEqual([corner(0, 0), corner(200, 100), corner(0, 100)]);
  act(() => { map().props.onPointSelect(0); });
  act(() => { button('ptInsert').props.onPress(); });
  const o = map().props.outline;
  expect(o).toHaveLength(4);
  expect(o[1].lat).toBeCloseTo((corner(0, 0).lat + corner(200, 100).lat) / 2);
  expect(o[1].lng).toBeCloseTo((corner(0, 0).lng + corner(200, 100).lng) / 2);
  expect(map().props.activePoint).toBe(1);                              // neuer Punkt ist gewählt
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
  expect(mockSave).toHaveBeenCalledTimes(2);                            // nach Abgleich einmal automatisch nochmals versucht
  expect(mockGroundGet).toHaveBeenCalledTimes(3);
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

it('Leitung: Geländeangaben eingeben und Fährten per Knopfdruck vorschlagen lassen', async () => {
  const big = (x0: number) => [corner(x0, 0), corner(x0 + 200, 0), corner(x0 + 200, 200), corner(x0, 200)];
  const FA = 'f0000000-0000-4000-8000-0000000000a1', FB = 'f0000000-0000-4000-8000-0000000000b1';
  mockGroundGet.mockResolvedValue({ ground: { examId: X, outline: [corner(0, 0), corner(420, 0), corner(420, 200), corner(0, 200)], permissionOk: true,
    terrain: null, updatedAtMs: 4, fields: [field({ fieldId: FA, polygon: big(0), entryId: E1 }), field({ fieldId: FB, label: 'B', polygon: big(220), entryId: E2 })] }, canPlan: true });
  mockExamGet.mockResolvedValue({ exam, canPlan: true });
  mockSave.mockImplementation(async () => ({ ground: null, canPlan: true }));
  await act(async () => { tree = renderer.create(<Screen />); });
  // Sperrlinie (Weg) zwischen den Feldern und Zufahrt einzeichnen
  act(() => { press('ground-mode-barrier'); });
  expect(texts()).toContain('barrierHint');
  act(() => { map().props.onAdd(corner(210, 0)); });
  act(() => { map().props.onAdd(corner(210, 200)); });
  expect(map().props.pending).toHaveLength(2);
  act(() => { button('barrierDone').props.onPress(); });
  expect(map().props.barriers).toEqual([{ kind: 'path', points: [corner(210, 0), corner(210, 200)] }]);
  act(() => { press('ground-mode-access'); });
  act(() => { map().props.onAdd(corner(15, 15)); });
  expect(map().props.access).toEqual(corner(15, 15));
  expect(map().props.outline).toHaveLength(4);                           // Fläche unverändert
  // Wind und Bodenart
  act(() => { press('ground-wind-270'); });
  act(() => { press('ground-leg-against'); });
  act(() => { press(`ground-soil-${FA}-meadow`); });
  act(() => { button('suggestAll').props.onPress(); });
  const [a, b] = map().props.fields;
  expect(a.sketch.points).toHaveLength(4);                               // IGP 1: 3 Schenkel
  expect(a.sketch.articles).toHaveLength(3);
  expect(a.start).toEqual(a.sketch.points[0]);
  expect(b.sketch ?? null).toBeNull();                                   // FH: keine Vorlage
  expect(texts()).toContain('sketchNoTemplate');
  expect(texts().some(s => s.startsWith('sketchInfo:'))).toBe(true);
  const first = a.sketch.points;
  act(() => { tree.root.findAll(n => (n.type as unknown) === 'AnyvoButton' && n.props.label === 'suggestAgain')[0].props.onPress(); });
  expect(map().props.fields[0].sketch.points).not.toEqual(first);        // neue Variante
  await act(async () => { button('save').props.onPress(); });
  const input = mockSave.mock.calls[0][1];
  expect(input.terrain).toEqual({ barriers: [{ kind: 'path', points: [corner(210, 0), corner(210, 200)] }], access: corner(15, 15), windFrom: 270, firstLeg: 'against' });
  expect(input.fields[0].soil).toBe('meadow');
  expect(input.fields[0].sketch.points).toHaveLength(4);
});

it('Leger:in sieht Skizze und Gelände, Hundeführer:in nicht', async () => {
  mockUser = ME;
  const sketch = { points: [corner(10, 10), corner(80, 10), corner(80, 80)], articles: [corner(40, 10), corner(80, 70)] };
  mockGroundGet.mockResolvedValue({ ground: { examId: X, outline: null, permissionOk: null, terrain: { barriers: [], access: null, windFrom: null, firstLeg: null }, updatedAtMs: 4,
    fields: [field({ layerUserId: ME, entryId: E1, sketch, soil: 'stubble' }), field({ fieldId: 'f0000000-0000-4000-8000-0000000000bb', label: 'B', entryId: E2 })] }, canPlan: false });
  mockExamGet.mockResolvedValue({ exam, canPlan: false });
  await act(async () => { tree = renderer.create(<Screen />); });
  expect(texts()).toContain('youLay:{"label":"A"}');
  expect(texts()).toContain('yourField:{"label":"B"}');
  expect(texts()).toContain('terrainLine:{"text":"soil.stubble"}');
  // nur auf der Leger-Karte (jeder Text erscheint im Testbaum gleich oft wie die Überschrift seiner Karte)
  const count = (pred: (s: string) => boolean) => texts().filter(pred).length;
  expect(count(s => s.startsWith('sketchInfo:'))).toBe(count(s => s === 'youLay:{"label":"A"}'));
  expect(texts()).toContain('sketchLayer');
});

it('Live: Änderung von Bea an Feld B kommt dazu, meine Änderung an Feld A bleibt; wer mitplant, ist sichtbar', async () => {
  const BEA = 'b2222222-2222-4222-8222-222222222222';
  const FA = 'f0000000-0000-4000-8000-0000000000a1', FB = 'f0000000-0000-4000-8000-0000000000b1';
  const g = (fields: unknown[], ms: number) => ({ examId: X, outline: field().polygon, permissionOk: false, terrain: null, updatedAtMs: ms, fields });
  mockPresent = [{ userId: ME, fieldId: FB }];
  mockGroundGet.mockResolvedValueOnce({ ground: g([field({ fieldId: FA }), field({ fieldId: FB, label: 'B' })], 4), canPlan: true });
  mockExamGet.mockResolvedValue({ exam, canPlan: true });
  await act(async () => { tree = renderer.create(<Screen />); });
  expect(texts()).toContain('editingField:{"name":"Carla"}');
  expect(texts().some(x => x.includes('presentNow:{"names":"Carla"}'))).toBe(true);
  act(() => { byId(`ground-search-${FA}`).props.onChangeText('09:00'); });
  // Bea speichert am Handy Feld B
  mockGroundGet.mockResolvedValueOnce({ ground: g([field({ fieldId: FA }), field({ fieldId: FB, label: 'B', searchAt: '10:00' })], 9), canPlan: true });
  await act(async () => { mockSignal!({ examId: X, area: 'ground', atMs: 9, byUserId: BEA }); });
  expect(map().props.fields.map((f: { searchAt: string | null }) => f.searchAt)).toEqual(['09:00', '10:00']);
  expect(texts()).toContain('liveUpdated:{"name":"someone"}');
  mockSave.mockResolvedValue({ ground: g([field({ fieldId: FA, searchAt: '09:00' }), field({ fieldId: FB, label: 'B', searchAt: '10:00' })], 10), canPlan: true });
  await act(async () => { button('save').props.onPress(); });
  expect(mockSave.mock.calls[0][2]).toBe(9);                            // auf dem neuen Stand gespeichert
  // gleiches Feld von beiden geändert: Hinweis, meine Version bleibt
  expect(texts()).toContain('saved');
  act(() => { byId(`ground-search-${FB}`).props.onChangeText('11:00'); });
  mockGroundGet.mockResolvedValueOnce({ ground: g([field({ fieldId: FA, searchAt: '09:00' }), field({ fieldId: FB, label: 'B', searchAt: '12:00' })], 11), canPlan: true });
  await act(async () => { mockSignal!({ examId: X, area: 'ground', atMs: 11, byUserId: BEA }); });
  expect(texts().some(x => x.startsWith('liveConflict:'))).toBe(true);
  expect(map().props.fields[1].searchAt).toBe('11:00');
});
