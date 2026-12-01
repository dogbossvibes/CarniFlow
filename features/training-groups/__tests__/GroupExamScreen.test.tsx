import React from 'react';
import renderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import Screen from '../exams/GroupExamScreen';

// Prüfungsplaner Teil 2: Vereinsprüfung aus Sicht Mitglied und Leitung.
const G = '10000000-0000-4000-8000-000000000001', X = '90000000-0000-4000-8000-000000000001';
const ME = 'c3333333-3333-4333-8333-333333333333', ANNA = 'a1111111-1111-4111-8111-111111111111';
const DOG1 = 'c0000000-0000-4000-8000-0000000000c1', DOG2 = 'c0000000-0000-4000-8000-0000000000c2';
const mockGet = jest.fn(), mockEnter = jest.fn(), mockPublish = jest.fn(), mockHelp = jest.fn(), mockSetState = jest.fn(), mockPush = jest.fn();
const mockSaveLocal = jest.fn();
jest.mock('expo-router', () => ({ useLocalSearchParams: () => ({ id: '90000000-0000-4000-8000-000000000001', groupId: '10000000-0000-4000-8000-000000000001' }),
  useRouter: () => ({ push: mockPush, replace: jest.fn(), back: jest.fn() }),
  useFocusEffect: (cb: () => void | (() => void)) => { const R = jest.requireActual('react'); R.useEffect(cb, [cb]); } }));
jest.mock('react-native-safe-area-context', () => ({ SafeAreaView: 'SafeArea' }));
jest.mock('@expo/vector-icons', () => ({ Ionicons: 'Ionicons' }));
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/components/ui/AnyvoCard', () => ({ AnyvoCard: 'AnyvoCard' }));
jest.mock('@/components/ui/AnyvoButton', () => ({ AnyvoButton: 'AnyvoButton' }));
jest.mock('@/features/contacts/ContactScreenHeader', () => ({ ContactScreenHeader: 'Header' }));
jest.mock('@/i18n', () => ({ useT: () => ({ t: (k: string) => k }) }));
jest.mock('../exams/i18n', () => ({ useClubExamT: () => (k: string, p?: Record<string, unknown>) => (p ? `${k}:${JSON.stringify(p)}` : k) }));
jest.mock('@/features/exam-plan/store', () => ({ saveClubExamPlan: (...a: unknown[]) => mockSaveLocal(...a) }));
jest.mock('@/hooks/useDogs', () => ({ useDogs: () => ({ dogs: [{ id: 'c0000000-0000-4000-8000-0000000000c1', name: 'Ivo' }, { id: 'c0000000-0000-4000-8000-0000000000c2', name: 'Mira' }] }) }));
let mockUser = ME;
const mockServices = {
  get userId() { return mockUser; },
  exams: { get: (...a: unknown[]) => mockGet(...a), enter: (...a: unknown[]) => mockEnter(...a), publish: (...a: unknown[]) => mockPublish(...a),
    help: (...a: unknown[]) => mockHelp(...a), setState: (...a: unknown[]) => mockSetState(...a) },
  groups: { list: async () => ({ groups: [{ groupId: G, title: 'KV Muster', members: [] }] }) },
};
jest.mock('../groupHub', () => ({ ...jest.requireActual('../groupHub'), useGroupServices: () => mockServices }));

const entry = (over: Record<string, unknown> = {}) => ({ entryId: 'a1000000-0000-4000-8000-000000000001', handlerUserId: ANNA, handlerName: 'Anna',
  dog: { dogId: 'a0', name: 'Luna', breed: null }, examType: 'igp', examLevel: '2', state: 'confirmed', updatedAtMs: 1, ...over });
const exam = (over: Record<string, unknown> = {}) => ({ examId: X, groupId: G, createdByUserId: ANNA, title: 'Herbstprüfung', examDate: '2099-05-01',
  location: 'Clubgelände', examKinds: ['bh', 'igp'], judge: 'R. Muster', entryDeadline: null, maxStarters: 12, officialUrl: 'https://www.tkgs.ch/de/pruefungswesen',
  practice: false, notes: null, helpersNeeded: { layer: 2 }, status: 'published', startersCount: 1, createdAtMs: 1, updatedAtMs: 1,
  entries: [entry(), entry({ entryId: 'a1000000-0000-4000-8000-000000000002', handlerName: null, dog: null, examType: 'bh', examLevel: null, state: 'interest' })],
  helpers: [], ...over });

let tree: ReactTestRenderer;
afterEach(() => { act(() => tree.unmount()); jest.clearAllMocks(); mockUser = ME; });
const texts = (): string[] => tree.root.findAll(n => typeof n.props.children === 'string' || Array.isArray(n.props.children))
  .flatMap(n => ([] as unknown[]).concat(n.props.children)).filter((x): x is string => typeof x === 'string');
const button = (label: string) => tree.root.findAll(n => (n.type as unknown) === 'AnyvoButton' && n.props.label === label)[0];
const press = (testID: string) => tree.root.findAll(n => n.props.testID === testID && typeof n.props.onPress === 'function')[0].props.onPress();

it('Mitglied: «Ich starte» mit eigenem Hund trägt die Prüfung ins Prüfungsbuch ein', async () => {
  mockGet.mockResolvedValue({ exam: exam(), canPlan: false });
  const after = exam({ entries: [entry(), entry({ entryId: 'a1000000-0000-4000-8000-000000000003', handlerUserId: ME, handlerName: 'Carla',
    dog: { dogId: DOG2, name: 'Mira', breed: null }, examType: 'bh', examLevel: null, state: 'registered' })] });
  mockEnter.mockResolvedValue({ exam: after, entryId: 'a1000000-0000-4000-8000-000000000003' });
  mockSaveLocal.mockResolvedValue(undefined);
  await act(async () => { tree = renderer.create(<Screen />); });
  expect(texts()).toContain('Luna · IGP 2');
  expect(texts()).toContain('dogHidden · BH/VT');          // ehemaliges Mitglied: kein Hund
  expect(button('edit')).toBeUndefined();                 // kein Planen ohne Recht
  expect(button('iStart')?.props.disabled).toBe(true);    // erst Hund und Prüfung wählen
  act(() => { press(`exam-dog-${DOG2}`); });
  act(() => { press('exam-enter-kind-bh'); });
  act(() => { press('exam-state-registered'); });
  await act(async () => { button('iStart').props.onPress(); });
  expect(mockEnter).toHaveBeenCalledWith(X, { dogId: DOG2, examType: 'bh', examLevel: null, state: 'registered' });
  expect(mockSaveLocal).toHaveBeenCalledWith(ME, X, { dog_id: DOG2, exam_date: '2099-05-01', exam_type: 'bh', exam_level: null,
    location: 'Clubgelände', club: 'KV Muster', status: 'registered', own_url: 'https://www.tkgs.ch/de/pruefungswesen' });
  expect(texts()).toContain('planSaved:{"dog":"Mira"}');
  expect(texts()).toContain('youStart:{"dog":"Mira"}');
});

it('Mitglied: als Helfer:in eintragen', async () => {
  mockGet.mockResolvedValue({ exam: exam(), canPlan: false });
  mockHelp.mockResolvedValue(exam({ helpers: [{ helperId: '61000000-0000-4000-8000-000000000001', userId: ME, role: 'layer', name: 'Carla' }] }));
  await act(async () => { tree = renderer.create(<Screen />); });
  await act(async () => { press('exam-help-layer'); });
  expect(mockHelp).toHaveBeenCalledWith(X, 'layer', true, undefined);
  expect(texts()).toContain('helpOff');
});

it('Leitung: Entwurf ausschreiben und bearbeiten; im Entwurf kein «Ich starte»', async () => {
  mockUser = ANNA;
  mockGet.mockResolvedValue({ exam: exam({ status: 'draft', entries: [] }), canPlan: true });
  mockPublish.mockResolvedValue(exam({ entries: [] }));
  await act(async () => { tree = renderer.create(<Screen />); });
  expect(texts()).toContain('draftHint');
  expect(button('iStart')).toBeUndefined();
  await act(async () => { button('publish').props.onPress(); });
  expect(mockPublish).toHaveBeenCalledWith(X);
  act(() => { button('edit').props.onPress(); });
  expect(mockPush).toHaveBeenCalledWith({ pathname: '/groups/exam/edit', params: { groupId: G, examId: X } });
});

it('volle Prüfung: keine Anmeldung mehr anbieten', async () => {
  mockGet.mockResolvedValue({ exam: exam({ maxStarters: 2, startersCount: 2 }), canPlan: false });
  await act(async () => { tree = renderer.create(<Screen />); });
  expect(texts()).toContain('full');
  expect(button('iStart')).toBeUndefined();
  expect(DOG1).toBeTruthy();
});
