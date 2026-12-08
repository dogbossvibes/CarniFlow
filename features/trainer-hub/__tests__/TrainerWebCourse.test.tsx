import React from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { TrainerWebCourse } from '../web/TrainerWebCourse';
import { TRAINER_WEB_REFRESH } from '../web/TrainerWebOverview';

TRAINER_WEB_REFRESH.ms = false;

const mockMatrix = jest.fn(), mockSet = jest.fn(), mockMin = jest.fn(), mockGroups = jest.fn(), mockNav = jest.fn();
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/services/trainerHubService', () => ({
  getCourseMatrix: (...a: unknown[]) => mockMatrix(...a),
  setAttendance: (...a: unknown[]) => mockSet(...a),
  setCourseMinPresent: (...a: unknown[]) => mockMin(...a),
  listTrainerHubGroups: (...a: unknown[]) => mockGroups(...a),
  listUpcomingTrainings: jest.fn(), getTrainerWebOverview: jest.fn(), announceToGroups: jest.fn(),
}));
jest.mock('expo-router', () => ({ useRouter: () => ({ navigate: mockNav, setParams: jest.fn() }) }));
jest.mock('@/i18n/format', () => ({ formatTime: () => '18:00' }));
const tr = (key: string, p?: Record<string, unknown>) => (p ? `${key}:${Object.values(p).join(',')}` : key);
jest.mock('../i18nWeb', () => ({ useTrainerWebT: () => tr }));

const group = { groupId: 'g1', title: 'Welpen', open: true, myRole: 'owner', memberCount: 3, canAnnounce: true, unread: 0, memberIds: ['u1', 'u2'] };
const matrix = () => ({
  groupId: 'g1', groupTitle: 'Welpen', minPresent: null, nowMs: Date.parse('2026-12-09T12:00:00Z'),
  plans: [
    { planId: 'p1', title: 'T1', startsAt: '2026-12-02T17:00:00Z', status: 'done', reminderMinutes: null },
    { planId: 'p2', title: 'T2', startsAt: '2026-12-16T17:00:00Z', status: 'published', reminderMinutes: 1440 },
  ],
  people: [{ userId: 'u1', name: 'Anna', marks: {} }, { userId: 'u2', name: 'Marco', marks: { p1: 'present' } }],
});

let tree: ReactTestRenderer;
let client: QueryClient;
const render = async () => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false, refetchInterval: false } } });
  await act(async () => { tree = TestRenderer.create(<QueryClientProvider client={client}><TrainerWebCourse groupId="g1" /></QueryClientProvider>); });
  for (let i = 0; i < 5; i++) await act(async () => { await new Promise(r => setTimeout(r, 0)); });
};
const byId = (id: string) => tree.root.findAll(n => n.props.testID === id && typeof n.props.onPress === 'function')[0];
const text = () => JSON.stringify(tree.toJSON());
beforeEach(() => {
  mockGroups.mockResolvedValue({ groups: [group], error: false });
  mockMatrix.mockResolvedValue(matrix());
});
afterEach(() => { act(() => tree.unmount()); client.clear(); jest.clearAllMocks(); });

it('Klick setzt Anwesenheit nur bei durchgeführten Terminen, Fehler wird zurückgenommen', async () => {
  mockSet.mockResolvedValue(true);
  await render();
  expect(mockMatrix).toHaveBeenCalledWith('g1');
  expect(text()).toContain('courseSummary:2,1');
  await act(async () => { await byId('tw-cell-u1-p1').props.onPress(); });
  expect(mockSet).toHaveBeenCalledWith('p1', 'u1', 'present');
  expect(byId('tw-cell-u2-p2').props.disabled).toBe(true);
  mockSet.mockResolvedValue(false);
  await act(async () => { await byId('tw-cell-u2-p1').props.onPress(); });
  expect(mockSet).toHaveBeenLastCalledWith('p1', 'u2', 'excused');
  expect(text()).toContain('saveFailed');
  // Zurückgenommen: Marco bleibt «da» (1/1).
  expect(text()).toContain('"1","/","1"');
});

it('Mindestquote: + setzt 1, Zähler erreicht/offen', async () => {
  mockMin.mockResolvedValue(true);
  await render();
  expect(text()).toContain('minNone');
  await act(async () => { await byId('tw-min-up').props.onPress(); });
  for (let i = 0; i < 3; i++) await act(async () => { await new Promise(r => setTimeout(r, 0)); });
  expect(mockMin).toHaveBeenCalledWith('g1', 1);
  expect(text()).toContain('minOf:1,2');
  expect(text()).toContain('reached');
  await act(async () => { await byId('tw-min-down').props.onPress(); });
  expect(mockMin).toHaveBeenLastCalledWith('g1', null);
});

it('Hausaufgabe öffnet die Mitteilung mit der Gruppe', async () => {
  await render();
  act(() => { byId('tw-homework').props.onPress(); });
  expect(mockNav).toHaveBeenCalledWith({ pathname: '/trainer-web', params: { groupId: 'g1' } });
});
