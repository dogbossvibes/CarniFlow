import React from 'react';
import renderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { Alert } from 'react-native';
import Screen from '../plans/GroupPlanFormScreen';

// Trainingserinnerung im Formular: Vorlauf wählen, für alle angelegten Termine speichern.
const mockCreate = jest.fn(), mockUpdate = jest.fn(), mockGet = jest.fn(), mockReplace = jest.fn();
const mockSetReminder = jest.fn(), mockGetReminder = jest.fn();
let mockParams: Record<string, string> = { groupId: 'g1' };
// Rückfrage vor dem Verlassen: letzter Aufruf zeigt, ob gerade blockiert wird.
const mockPreventRemove = jest.fn();
jest.mock('expo-router', () => ({ useLocalSearchParams: () => mockParams, useRouter: () => ({ replace: mockReplace, back: jest.fn() }),
  usePreventRemove: (...a: unknown[]) => mockPreventRemove(...a) }));
jest.mock('react-native-safe-area-context', () => ({ SafeAreaView: 'SafeArea' }));
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/components/ui/AnyvoButton', () => ({ AnyvoButton: 'AnyvoButton' }));
jest.mock('@/components/ui/DateField', () => ({ DateField: 'DateField' }));
jest.mock('@/features/contacts/ContactScreenHeader', () => ({ ContactScreenHeader: 'Header' }));
jest.mock('@/i18n', () => ({ useT: () => ({ t: (k: string) => k }) }));
jest.mock('@/features/trainer-hub/i18nStage3', () => ({ useTrainerHub3T: () => (k: string) => k }));
jest.mock('@/features/trainer-hub/i18nWeb', () => ({ useTrainerWebT: () => (k: string) => k }));
jest.mock('@/services/trainerHubService', () => ({
  getPlanReminder: (...a: unknown[]) => mockGetReminder(...a),
  setPlanReminder: (...a: unknown[]) => mockSetReminder(...a),
}));
const mockServices = { plans: { create: (...a: unknown[]) => mockCreate(...a), update: (...a: unknown[]) => mockUpdate(...a), get: (...a: unknown[]) => mockGet(...a) } };
jest.mock('../groupHub', () => ({ ...jest.requireActual('../groupHub'), useGroupServices: () => mockServices }));

let tree: ReactTestRenderer;
afterEach(() => { act(() => tree.unmount()); jest.clearAllMocks(); mockParams = { groupId: 'g1' }; });
const byId = (id: string) => tree.root.findAll(n => n.props.testID === id)[0];
const save = () => tree.root.findAll(n => (n.type as unknown) === 'AnyvoButton' && n.props.label === 'plans.save')[0];
const fill = () => {
  const [dateField] = tree.root.findAll(n => (n.type as unknown) === 'DateField');
  act(() => { tree.root.findAll(n => n.props.accessibilityLabel === 'plans.title' && n.props.onChangeText)[0].props.onChangeText('Welpen'); });
  act(() => { dateField.props.onChange(new Date(Date.now() + 3 * 86_400_000)); });
};

const blocked = () => mockPreventRemove.mock.calls[mockPreventRemove.mock.calls.length - 1]?.[0];
it('Neuer Trainingstag mit Serie: Erinnerung für jeden angelegten Termin', async () => {
  let n = 0;
  mockCreate.mockImplementation(async () => ({ planId: `p${++n}`, groupId: 'g1' }));
  mockSetReminder.mockResolvedValue(true);
  await act(async () => { tree = renderer.create(<Screen />); });
  expect(blocked()).toBe(false);
  fill();
  expect(blocked()).toBe(true);
  act(() => { byId('plan-repeat-w4').props.onPress(); });
  act(() => { byId('plan-reminder-1440').props.onPress(); });
  await act(async () => { await save().props.onPress(); });
  expect(mockCreate).toHaveBeenCalledTimes(4);
  expect(mockSetReminder.mock.calls).toEqual([['p1', 1440], ['p2', 1440], ['p3', 1440], ['p4', 1440]]);
  expect(mockReplace).toHaveBeenCalled();
});

it('Ohne Erinnerung kein zusätzlicher Aufruf; Fehler bei der Erinnerung behält den Termin', async () => {
  mockCreate.mockResolvedValue({ planId: 'p1', groupId: 'g1' });
  await act(async () => { tree = renderer.create(<Screen />); });
  fill();
  await act(async () => { await save().props.onPress(); });
  expect(mockSetReminder).not.toHaveBeenCalled();
  act(() => tree.unmount());

  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  mockSetReminder.mockResolvedValue(false);
  await act(async () => { tree = renderer.create(<Screen />); });
  fill();
  act(() => { byId('plan-reminder-60').props.onPress(); });
  await act(async () => { await save().props.onPress(); });
  expect(alert).toHaveBeenCalledWith('reminderFailed');
  expect(mockReplace).toHaveBeenCalledTimes(2);
  alert.mockRestore();
});

it('Bearbeiten: lädt den Vorlauf und speichert nur bei Änderung', async () => {
  mockParams = { groupId: 'g1', planId: 'p9' };
  mockGet.mockResolvedValue({ plan: { title: 'Alt', startsAtMs: Date.now() + 86_400_000, meetingPoint: null, notes: null } });
  mockGetReminder.mockResolvedValue({ minutes: 120, sent: false });
  mockUpdate.mockResolvedValue({ planId: 'p9', groupId: 'g1' });
  mockSetReminder.mockResolvedValue(true);
  await act(async () => { tree = renderer.create(<Screen />); });
  expect(byId('plan-reminder-120').props.accessibilityState).toEqual({ selected: true });
  expect(blocked()).toBe(false);                    // geladener Stand gilt als gespeichert
  await act(async () => { await save().props.onPress(); });
  expect(mockSetReminder).not.toHaveBeenCalled();
  act(() => { byId('plan-reminder-none').props.onPress(); });
  expect(blocked()).toBe(true);
  await act(async () => { await save().props.onPress(); });
  expect(mockSetReminder).toHaveBeenCalledWith('p9', null);
});
