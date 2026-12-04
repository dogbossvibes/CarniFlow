import React from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { Switch, Text, TouchableOpacity, Text as MockText, TouchableOpacity as MockTouchableOpacity, View as MockView } from 'react-native';
import { ShareSheet } from '../ShareSheet';
import type { ShareDraft } from '../shareModel';

const mockCreate = jest.fn();
const mockGroups = jest.fn();
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/services/communityShareService', () => ({
  createShare: (...a: unknown[]) => mockCreate(...a),
  listShareGroups: () => mockGroups(),
}));
const tr = (key: string, params?: Record<string, unknown>) => (params ? `${key}:${Object.values(params).join(',')}` : key);
jest.mock('../shareI18n', () => ({ useShareT: () => tr }));
jest.mock('@/features/badges/components', () => ({ useBadgeT: () => (k: string) => k }));
jest.mock('@/i18n/format', () => ({ formatDate: (d: Date) => d.toISOString().slice(0, 10) }));
jest.mock('@/lib/haptics', () => ({ haptic: { success: jest.fn(), error: jest.fn() } }));
jest.mock('@expo/vector-icons', () => ({ Ionicons: 'Icon' }));
jest.mock('@/components/ui/AnyvoBottomSheet', () => ({
  AnyvoBottomSheet: ({ visible, children }: { visible: boolean; children: React.ReactNode }) => (visible ? <MockView>{children}</MockView> : null),
}));
jest.mock('@/components/ui/AnyvoButton', () => ({
  AnyvoButton: ({ label, onPress, disabled }: { label: string; onPress: () => void; disabled?: boolean }) =>
    <MockTouchableOpacity testID="share-submit" onPress={onPress} disabled={disabled}><MockText>{label}</MockText></MockTouchableOpacity>,
}));

let node: ReactTestRenderer;
const text = () => node.root.findAll(n => (n as unknown as { type: unknown }).type === Text).map(n => [n.props.children].flat().join('')).join(' | ');
const byId = (id: string) => node.root.find(n => n.props.testID === id && typeof n.props.onPress === 'function');
const submit = () => node.root.findAllByType(TouchableOpacity).find(n => n.props.testID === 'share-submit')!;

afterEach(() => { if (node) act(() => node.unmount()); mockCreate.mockReset(); mockGroups.mockReset(); });

const badge: ShareDraft = { kind: 'badge', badgeId: 'streakWeeks', tier: 2, date: '2026-12-04', dogName: 'Nala' };

it('nichts vorausgewählt: Teilen erst nach Wahl der Zielgruppe aktiv', async () => {
  mockGroups.mockResolvedValue([{ groupId: 'g1', title: 'Testgruppe' }]);
  mockCreate.mockResolvedValue({ item: { id: 's' }, error: null });
  const onShared = jest.fn(); const onClose = jest.fn();
  await act(async () => { node = TestRenderer.create(<ShareSheet draft={badge} onClose={onClose} onShared={onShared} />); });
  expect(text()).toContain('audGroup:Testgruppe');
  expect(submit().props.disabled).toBe(true);
  await act(async () => { byId('share-target-group-g1').props.onPress(); });
  expect(submit().props.disabled).toBe(false);
  expect(text()).toContain('visibleInfo:visibleBadge, visibleDog:Nala');
  await act(async () => { submit().props.onPress(); });
  expect(mockCreate).toHaveBeenCalledWith(badge, { audience: 'group', groupId: 'g1' }, { showDog: true, showPoints: false, note: '' });
  expect(onShared).toHaveBeenCalledWith('sharedDone');
  expect(onClose).toHaveBeenCalled();
});

it('Hundename abschaltbar, Wortliste zeigt Hinweis und schliesst nicht', async () => {
  mockGroups.mockResolvedValue([]);
  mockCreate.mockResolvedValue({ item: null, error: 'blocked_word' });
  const onClose = jest.fn();
  await act(async () => { node = TestRenderer.create(<ShareSheet draft={badge} onClose={onClose} />); });
  expect(text()).toContain('noGroups');
  await act(async () => { byId('share-target-contacts').props.onPress(); });
  await act(async () => { node.root.findAllByType(Switch)[0].props.onValueChange(false); });
  expect(text()).toContain('visibleInfo:visibleBadge |');
  await act(async () => { submit().props.onPress(); });
  expect(mockCreate.mock.calls[0][2]).toEqual({ showDog: false, showPoints: false, note: '' });
  expect(text()).toContain('err.blocked_word');
  expect(onClose).not.toHaveBeenCalled();
});

it('Prüfung: Punkte-Schalter nur mit Punkten, Standard aus (E10)', async () => {
  mockGroups.mockResolvedValue([]);
  const exam: ShareDraft = { kind: 'exam', examId: 'loc', date: '2026-11-20', label: 'IGP-FH 1', hasPoints: true, dogName: null };
  await act(async () => { node = TestRenderer.create(<ShareSheet draft={exam} onClose={jest.fn()} />); });
  const sw = node.root.findAllByType(Switch);
  expect(sw).toHaveLength(1);
  expect(sw[0].props.testID).toBe('share-show-points');
  expect(sw[0].props.value).toBe(false);
  expect(text()).toContain('visibleInfo:visibleExam');
  act(() => node.unmount());
  await act(async () => { node = TestRenderer.create(<ShareSheet draft={{ ...exam, hasPoints: false }} onClose={jest.fn()} />); });
  expect(node.root.findAllByType(Switch)).toHaveLength(0);
});
