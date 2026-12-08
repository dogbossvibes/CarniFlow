import React from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { TRAINER_WEB_REFRESH, TrainerWebOverview } from '../web/TrainerWebOverview';

TRAINER_WEB_REFRESH.ms = false;
const mockGroups = jest.fn(), mockUpcoming = jest.fn(), mockOverview = jest.fn(), mockAnnounce = jest.fn(), mockNav = jest.fn();
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/services/trainerHubService', () => ({
  listTrainerHubGroups: (...a: unknown[]) => mockGroups(...a),
  listUpcomingTrainings: (...a: unknown[]) => mockUpcoming(...a),
  getTrainerWebOverview: (...a: unknown[]) => mockOverview(...a),
  announceToGroups: (...a: unknown[]) => mockAnnounce(...a),
}));
jest.mock('expo-router', () => ({ useRouter: () => ({ navigate: mockNav }) }));
jest.mock('@/i18n/format', () => ({ formatTime: () => '22:10' }));
const tr = (key: string, p?: Record<string, unknown>) => (p ? `${key}:${Object.values(p).join(',')}` : key);
jest.mock('../i18nWeb', () => ({ useTrainerWebT: () => tr }));

const g = (id: string, over: Record<string, unknown> = {}) => ({ groupId: id, title: `G${id}`, open: true, myRole: 'owner', memberCount: 3,
  canAnnounce: true, unread: 0, memberIds: ['u1', 'u2'], ...over });

let tree: ReactTestRenderer; let client: QueryClient;
const render = async (props: { preselectGroupId?: string; nowMs?: number } = {}) => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await act(async () => { tree = TestRenderer.create(<QueryClientProvider client={client}><TrainerWebOverview {...props} /></QueryClientProvider>); });
  for (let i = 0; i < 5; i++) await act(async () => { await new Promise(r => setTimeout(r, 0)); });
};
const byId = (id: string) => tree.root.findAll(n => n.props.testID === id && (typeof n.props.onPress === 'function' || typeof n.props.onChangeText === 'function'))[0];
const text = () => JSON.stringify(tree.toJSON());
beforeEach(() => {
  mockGroups.mockResolvedValue({ groups: [g('1'), g('2', { memberIds: ['u2', 'u3'], myRole: 'trainer' }), g('3', { open: false })], error: false });
  mockUpcoming.mockResolvedValue({ trainings: [{ planId: 'p1', groupId: '1', groupTitle: 'G1', title: 'Welpen', startsAt: '2026-12-08T17:00:00Z', yesCount: 6 }], error: false });
  mockOverview.mockResolvedValue({ announcements: [{ title: 'Halle', createdAt: '2026-12-07T10:00:00Z', groups: 2, groupTitle: 'G1', readCount: 12, readerTotal: 19 }], polls: [] });
});
afterEach(() => { act(() => tree.unmount()); client.clear(); jest.clearAllMocks(); });

it('zeigt Trainings, Mitteilungen mit Zahl und Ruhezeit-Hinweis', async () => {
  await render({ nowMs: Date.parse('2026-12-07T21:10:00Z') });
  expect(text()).toContain('yesOf:6');
  expect(text()).toContain('readCount:12');
  expect(text()).toContain('noPolls');
  expect(text()).toContain('quietNow:22:10');
  // Trainingstag anlegen nur in Gruppen mit Leitung, nicht als Trainer:in
  expect(byId('tw-new-plan-1')).toBeDefined();
  expect(byId('tw-new-plan-2')).toBeUndefined();
  expect(byId('tw-to-3')).toBeUndefined(); // beendete Gruppe
});

it('sendet an gewählte Gruppen und zählt Personen einmal', async () => {
  mockAnnounce.mockResolvedValue({ result: { sentGroupIds: ['1', '2'], skipped: [] }, error: null });
  await render({ preselectGroupId: '1', nowMs: Date.parse('2026-12-07T10:00:00Z') });
  expect(text()).not.toContain('quietNow');
  act(() => { byId('tw-to-2').props.onPress(); });
  expect(text()).toContain('send:3');
  act(() => { byId('tw-title').props.onChangeText('Halle'); });
  await act(async () => { await byId('tw-send').props.onPress(); });
  expect(mockAnnounce).toHaveBeenCalledWith({ groupIds: ['1', '2'], title: 'Halle', body: '', pinnedUntil: null });
  expect(text()).toContain('sent');
});

it('leer: Fehlermeldung statt Senden', async () => {
  await render({ preselectGroupId: '1' });
  await act(async () => { await byId('tw-send').props.onPress(); });
  expect(mockAnnounce).not.toHaveBeenCalled();
  expect(text()).toContain('sendInvalid');
});
