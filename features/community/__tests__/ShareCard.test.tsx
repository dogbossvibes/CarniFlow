import React from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { Alert, Text } from 'react-native';
import { ShareCard } from '../ShareCard';
import type { SharedItem } from '../shareModel';

const mockPaw = jest.fn();
const mockWithdraw = jest.fn();
const mockHide = jest.fn();
const mockBlock = jest.fn();
const mockPush = jest.fn();
let mockActions: { key: string; onPress: () => void }[] = [];
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/services/communityShareService', () => ({
  setPaw: (...a: unknown[]) => mockPaw(...a),
  withdrawShare: (...a: unknown[]) => mockWithdraw(...a),
  hideShare: (...a: unknown[]) => mockHide(...a),
}));
jest.mock('@/services/contactService', () => ({ blockContact: (...a: unknown[]) => mockBlock(...a) }));
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush }) }));
const tr = (key: string, params?: Record<string, unknown>) => (params ? `${key}:${Object.values(params).join(',')}` : key);
jest.mock('../shareI18n', () => ({ useShareT: () => tr }));
jest.mock('@/features/badges/components', () => ({ useBadgeT: () => (k: string) => k }));
jest.mock('@/i18n/format', () => ({ formatDate: (d: Date) => d.toISOString().slice(0, 10) }));
jest.mock('@/lib/haptics', () => ({ haptic: { light: jest.fn() } }));
jest.mock('@expo/vector-icons', () => ({ Ionicons: 'Icon' }));
jest.mock('@/components/ui/AnyvoActionMenu', () => ({
  AnyvoActionMenu: ({ actions }: { actions: { key: string; onPress: () => void }[] }) => { mockActions = actions; return null; },
}));

const item = (over: Partial<SharedItem> = {}): SharedItem => ({
  id: 's1', kind: 'badge', payload: { key: 'badge:streakWeeks:2', badgeId: 'streakWeeks', tier: 2, date: '2026-12-04' },
  dogName: 'Nala', note: 'Geschafft', audience: 'group', groupId: 'g1', groupTitle: 'Testgruppe',
  authorId: 'u2', authorName: 'Testperson', mine: false, hidden: false, canHide: false, paws: 2, pawed: false,
  createdAt: '2026-12-04T10:00:00Z', ...over,
});

let node: ReactTestRenderer;
const text = () => node.root.findAll(n => (n as unknown as { type: unknown }).type === Text).map(n => [n.props.children].flat().join('')).join(' | ');
const byId = (id: string) => node.root.find(n => n.props.testID === id && typeof n.props.onPress === 'function');
afterEach(() => {
  if (node) act(() => node.unmount());
  [mockPaw, mockWithdraw, mockHide, mockBlock, mockPush].forEach(m => m.mockReset());
  mockActions = [];
  jest.restoreAllMocks();
});

it('zeigt Titel, Hund, Datum, Text und Gruppe; keine Orte', async () => {
  await act(async () => { node = TestRenderer.create(<ShareCard item={item()} onChange={jest.fn()} />); });
  const all = text();
  expect(all).toContain('cardTitle:Testperson,cardBadge:name.streakWeeks,II');
  expect(all).toContain('Nala · 2026-12-04');
  expect(all).toContain('«Geschafft»');
  expect(all).toContain('Testgruppe');
});

it('Pfote: sofort sichtbar, danach Stand vom Server; bei Fehler zurück', async () => {
  const onChange = jest.fn();
  mockPaw.mockResolvedValueOnce({ paws: 5, pawed: true });
  await act(async () => { node = TestRenderer.create(<ShareCard item={item()} onChange={onChange} />); });
  await act(async () => { byId('share-paw-s1').props.onPress(); });
  expect(mockPaw).toHaveBeenCalledWith('s1', true);
  expect(onChange).toHaveBeenNthCalledWith(1, expect.objectContaining({ pawed: true, paws: 3 }));
  expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ pawed: true, paws: 5 }));

  onChange.mockReset();
  jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  mockPaw.mockResolvedValueOnce(null);
  await act(async () => { byId('share-paw-s1').props.onPress(); });
  expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ pawed: false, paws: 2 }));
});

it('fremde Karte: Melden mit shareId, Blockieren; kein Ausblenden ohne Leitung', async () => {
  await act(async () => { node = TestRenderer.create(<ShareCard item={item()} onChange={jest.fn()} />); });
  expect(mockActions.map(a => a.key)).toEqual(['report', 'block']);
  act(() => { mockActions[0]!.onPress(); });
  expect(mockPush).toHaveBeenCalledWith({ pathname: '/community/report', params: expect.objectContaining({ userId: 'u2', shareId: 's1' }) });
});

it('Leitung kann ausblenden', async () => {
  const onChange = jest.fn();
  mockHide.mockResolvedValue(true);
  jest.spyOn(Alert, 'alert').mockImplementation((_t, _m, buttons) => { buttons?.[1]?.onPress?.(); });
  await act(async () => { node = TestRenderer.create(<ShareCard item={item({ canHide: true })} onChange={onChange} />); });
  expect(mockActions.map(a => a.key)).toEqual(['hide', 'report', 'block']);
  await act(async () => { mockActions[0]!.onPress(); });
  expect(mockHide).toHaveBeenCalledWith('s1', true);
  expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ hidden: true }));
});

it('eigene Karte: keine Pfote, «Nicht mehr teilen» entfernt sie', async () => {
  const onChange = jest.fn();
  mockWithdraw.mockResolvedValue(true);
  jest.spyOn(Alert, 'alert').mockImplementation((_t, _m, buttons) => { buttons?.[1]?.onPress?.(); });
  await act(async () => { node = TestRenderer.create(<ShareCard item={item({ mine: true, paws: 4 })} onChange={onChange} />); });
  expect(node.root.findAll(n => n.props.testID === 'share-paw-s1')).toHaveLength(0);
  expect(text()).toContain('pawsMine:4');
  expect(mockActions.map(a => a.key)).toEqual(['who', 'withdraw']);
  await act(async () => { mockActions[1]!.onPress(); });
  expect(mockWithdraw).toHaveBeenCalledWith({ id: 's1' });
  expect(onChange).toHaveBeenCalledWith(null);
});
