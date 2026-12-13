import React from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { Modal, Text } from 'react-native';
import { SharedDogsInbox, groupPermissions } from '../SharedDogsInbox';

const mockPush = jest.fn();
const mockDogs = { dogs: [] as unknown[], loading: false, error: null as string | null, reload: jest.fn() };
const mockExams = jest.fn(); const mockShares = jest.fn();
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/lib/session-context', () => ({ useSession: () => ({ user: { id: 'me' } }) }));
jest.mock('@/hooks/useSharedHealthDogs', () => ({ useSharedHealthDogs: () => mockDogs }));
jest.mock('@/hooks/useTabContentBottomInset', () => ({ useTabContentBottomInset: () => 100 }));
jest.mock('@/stores/liveBarScroll', () => ({ reportScroll: jest.fn() }));
jest.mock('@/features/exam-book/service', () => ({ listExamGrantsToMe: (...a: unknown[]) => mockExams(...a), listOwnerNames: async () => new Map([['o1', 'Valentin']]) }));
jest.mock('@/services/communityShareService', () => ({ listMyShares: (...a: unknown[]) => mockShares(...a) }));
jest.mock('@/features/community/shareI18n', () => ({ useShareT: () => (key: string) => key }));
jest.mock('../MySharesSection', () => ({ MySharesSection: ({ onCount }: { onCount: (n: number) => void }) => { const { useEffect } = jest.requireActual('react'); useEffect(() => onCount(3), [onCount]); return null; } }));
jest.mock('@/i18n', () => ({ useT: () => ({ t: (key: string, params?: Record<string, unknown>) => params ? `${key}:${Object.values(params).join(',')}` : key }) }));
jest.mock('@/i18n/format', () => ({ formatDate: (d: Date) => d.toISOString().slice(0, 10), formatTime: () => '12:00' }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ bottom: 0, top: 0, left: 0, right: 0 }) }));
jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual('react');
  return { useRouter: () => ({ push: mockPush }), useFocusEffect: (effect: () => void) => useEffect(effect, [effect]) };
});
jest.mock('@expo/vector-icons', () => ({ Ionicons: 'Icon' }));
jest.mock('@/components/ui/AnyvoButton', () => {
  const { Text: T } = jest.requireActual('react-native');
  return { AnyvoButton: ({ label }: { label: string }) => <T>{label}</T> };
});

let node: ReactTestRenderer;
type Finder = { findByProps(p: Record<string, unknown>): ReturnType<ReactTestRenderer['root']['findByType']>; findAllByProps(p: Record<string, unknown>): unknown[] };
const byProps = (p: Record<string, unknown>) => (node.root as unknown as Finder).findByProps(p);
const allByProps = (p: Record<string, unknown>) => (node.root as unknown as Finder).findAllByProps(p);
const text = () => node.root.findAll(n => (n as unknown as { type: unknown }).type === Text).map(n => [n.props.children].flat().join('')).join(' | ');
const ALL = ['can_view_health_summary', 'can_view_weight', 'can_view_vaccinations', 'can_view_parasite_treatments', 'can_view_medications', 'can_view_diagnoses', 'can_view_allergies', 'can_view_vet_visits', 'can_view_vet_reports', 'can_view_lab_results', 'can_view_health_documents', 'can_view_emergency_info'];
afterEach(() => { if (node) act(() => node.unmount()); mockPush.mockReset(); });

it('groups the 12 areas into record, documents and general', () => {
  const g = groupPermissions(ALL as never);
  expect([g.record.length, g.documents.length, g.general.length]).toEqual([7, 3, 2]);
});

it('shows count tiles, one compact row per received dog with its trial record, and the areas sheet', async () => {
  mockDogs.dogs = [{ id: 'n1', name: 'Nyame', ownerName: 'Valentin', grants: [{ grant_id: 'g1', expires_at: null, permissions: ALL }], permissions: ALL }];
  mockExams.mockResolvedValue({ data: [
    { id: 'e1', owner_id: 'o1', dog_id: 'n1', dog_name: 'Nyame' },
    { id: 'e2', owner_id: 'o1', dog_id: 'x9', dog_name: 'Lumo' },
  ] });
  mockShares.mockResolvedValue([]);
  await act(async () => { node = TestRenderer.create(<SharedDogsInbox />); });
  const tiles = ['ishare', 'withme', 'successes'].map(k => byProps({ testID: `shared-tile-${k}` }).props.accessibilityLabel);
  expect(tiles).toEqual(['sharing.tileA11y:3,sharing.iShare', 'sharing.tileA11y:2,sharing.withMe', 'sharing.tileA11y:0,sharing.tileSuccesses']);
  expect(text()).toContain('sharing.areasMany:12 · sharing.examBook');
  expect(text()).toContain('Lumo');
  expect(text()).toContain('sharing.successesNone');
  expect(text()).not.toContain('health.uxWeight');
  expect(node.root.findAllByType(Modal)).toHaveLength(0);
  await act(async () => { byProps({ testID: 'shared-areas-n1' }).props.onPress(); });
  expect(text()).toContain('sharing.groupRecord · 7');
  expect(text()).toContain('sharing.openExamBook');
});

it('hides everything about achievements when the server function is missing', async () => {
  mockDogs.dogs = [];
  mockExams.mockResolvedValue({ data: [] });
  mockShares.mockResolvedValue(null);
  await act(async () => { node = TestRenderer.create(<SharedDogsInbox />); });
  expect(allByProps({ testID: 'shared-tile-successes' })).toHaveLength(0);
  expect(allByProps({ testID: 'shared-successes-row' })).toHaveLength(0);
  expect(text()).toContain('sharing.emptyTitle');
});
