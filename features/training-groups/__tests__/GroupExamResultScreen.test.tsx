import React from 'react';
import renderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import Screen from '../exams/GroupExamResultScreen';

// Prüfungsplaner Teil 3: Leitung trägt das Ergebnis einer Anmeldung ein.
const G = '10000000-0000-4000-8000-000000000001', X = '90000000-0000-4000-8000-000000000001', E = 'a1000000-0000-4000-8000-000000000001';
const mockGet = jest.fn(), mockList = jest.fn(), mockSet = jest.fn(), mockBack = jest.fn();
// Rückfrage vor dem Verlassen: letzter Aufruf zeigt, ob gerade blockiert wird.
const mockPreventRemove = jest.fn();
jest.mock('expo-router', () => ({ useLocalSearchParams: () => ({ examId: '90000000-0000-4000-8000-000000000001', entryId: 'a1000000-0000-4000-8000-000000000001' }),
  useRouter: () => ({ push: jest.fn(), replace: jest.fn(), back: mockBack }),
  usePreventRemove: (...a: unknown[]) => mockPreventRemove(...a) }));
jest.mock('react-native-safe-area-context', () => ({ SafeAreaView: 'SafeArea' }));
jest.mock('@expo/vector-icons', () => ({ Ionicons: 'Ionicons' }));
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/components/ui/AnyvoCard', () => ({ AnyvoCard: 'AnyvoCard' }));
jest.mock('@/components/ui/AnyvoButton', () => ({ AnyvoButton: 'AnyvoButton' }));
jest.mock('@/features/contacts/ContactScreenHeader', () => ({ ContactScreenHeader: 'Header' }));
jest.mock('@/i18n', () => ({ useT: () => ({ t: (k: string) => k }) }));
jest.mock('../exams/i18n', () => ({ useClubExamT: () => (k: string, p?: Record<string, unknown>) => (p ? `${k}:${JSON.stringify(p)}` : k) }));
const mockServices = {
  userId: 'a1111111-1111-4111-8111-111111111111',
  exams: { get: (...a: unknown[]) => mockGet(...a) },
  examResults: { list: (...a: unknown[]) => mockList(...a), set: (...a: unknown[]) => mockSet(...a) },
};
jest.mock('../groupHub', () => ({ ...jest.requireActual('../groupHub'), useGroupServices: () => mockServices }));

const exam = (kind: string) => ({ examId: X, groupId: G, createdByUserId: null, title: 'Herbstprüfung', examDate: '2027-05-01', location: null,
  examKinds: [kind], judge: null, entryDeadline: null, maxStarters: null, officialUrl: null, practice: false, notes: null, helpersNeeded: {},
  status: 'done', startersCount: 1, createdAtMs: 1, updatedAtMs: 1, helpers: [],
  entries: [{ entryId: E, handlerUserId: 'b2222222-2222-4222-8222-222222222222', handlerName: 'Bea', dog: { dogId: 'b0', name: 'Luna', breed: null },
    examType: kind, examLevel: kind === 'igp' ? '2' : null, state: 'confirmed', updatedAtMs: 1 }] });

let tree: ReactTestRenderer;
afterEach(() => { act(() => tree.unmount()); jest.clearAllMocks(); });
const texts = (): string[] => tree.root.findAll(n => typeof n.props.children === 'string' || Array.isArray(n.props.children))
  .flatMap(n => ([] as unknown[]).concat(n.props.children)).filter((x): x is string => typeof x === 'string');
const button = (label: string) => tree.root.findAll(n => (n.type as unknown) === 'AnyvoButton' && n.props.label === label)[0];
const byId = (id: string) => tree.root.findAll(n => n.props.testID === id && (typeof n.props.onChangeText === 'function' || typeof n.props.onPress === 'function'))[0];

it('IGP: Punkte je Abteilung, Vorschlag übernehmen, speichern', async () => {
  mockGet.mockResolvedValue({ exam: exam('igp'), canPlan: true });
  mockList.mockResolvedValue({ results: [], canEnter: true });
  mockSet.mockResolvedValue({});
  await act(async () => { tree = renderer.create(<Screen />); });
  expect(texts()).toContain('Luna · IGP 2');
  act(() => { byId('result-points-A').props.onChangeText('92'); byId('result-points-B').props.onChangeText('84'); byId('result-points-C').props.onChangeText('81'); });
  expect(texts()).toContain('resultSuggest:{"text":"resultTotal 257 / 300 · resultPassed"}');
  act(() => { button('resultSuggestApply').props.onPress(); });
  await act(async () => { button('resultSave').props.onPress(); });
  expect(mockSet).toHaveBeenCalledWith(X, E, expect.objectContaining({ passed: true, placement: null,
    sections: [{ key: 'A', label: 'Fährte', points: 92, maxPoints: 100, passed: null }, { key: 'B', label: 'Unterordnung', points: 84, maxPoints: 100, passed: null },
      { key: 'C', label: 'Schutzdienst', points: 81, maxPoints: 100, passed: null }] }));
  expect(mockBack).toHaveBeenCalled();
});

it('Punkte über dem Maximum werden nicht gesendet', async () => {
  mockGet.mockResolvedValue({ exam: exam('igp'), canPlan: true });
  mockList.mockResolvedValue({ results: [], canEnter: true });
  await act(async () => { tree = renderer.create(<Screen />); });
  act(() => { byId('result-points-A').props.onChangeText('120'); });
  await act(async () => { button('resultSave').props.onPress(); });
  expect(texts()).toContain('invalidPoints');
  expect(mockSet).not.toHaveBeenCalled();
});

const blocked = () => mockPreventRemove.mock.calls[mockPreventRemove.mock.calls.length - 1]?.[0];
it('BH: bestanden je Teil; bestehendes Ergebnis wird vorbelegt', async () => {
  mockGet.mockResolvedValue({ exam: exam('bh'), canPlan: true });
  mockList.mockResolvedValue({ canEnter: true, results: [{ entryId: E, examId: X, enteredByUserId: null, totalPoints: null, maxPoints: null, rating: null,
    passed: null, placement: 4, notes: 'Gut', state: 'declined', updatedAtMs: 1,
    sections: [{ key: 'A', label: 'Unterordnung', points: null, maxPoints: null, passed: true }, { key: 'B', label: 'Verkehrsteil', points: null, maxPoints: null, passed: null }] }] });
  mockSet.mockResolvedValue({});
  await act(async () => { tree = renderer.create(<Screen />); });
  expect(blocked()).toBe(false);                    // vorbelegtes Ergebnis gilt als gespeichert
  act(() => { byId('result-pass-B').props.onPress(); });
  expect(blocked()).toBe(true);
  act(() => { byId('result-passed').props.onPress(); });
  await act(async () => { button('resultSave').props.onPress(); });
  expect(mockSet).toHaveBeenCalledWith(X, E, expect.objectContaining({ passed: true, placement: 4, notes: 'Gut',
    sections: [{ key: 'A', label: 'Unterordnung', points: null, maxPoints: null, passed: true }, { key: 'B', label: 'Verkehrsteil', points: null, maxPoints: null, passed: true }] }));
});
