import React from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { Text, TouchableOpacity, Text as MockText, TouchableOpacity as MockTouchableOpacity } from 'react-native';
import { MySharesSection, findUrgent } from '../MySharesSection';

const mockLoad = jest.fn(); const mockPush = jest.fn();
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/lib/session-context', () => ({ useSession: () => ({ user: { id: 'owner' } }) }));
jest.mock('@/services/myShares', () => ({ loadMySharesOverview: (...args: unknown[]) => mockLoad(...args) }));
jest.mock('@/i18n', () => ({ useT: () => ({ t: (key: string, params?: Record<string, unknown>) => params ? `${key}:${Object.values(params).join(',')}` : key }) }));
jest.mock('@/i18n/format', () => ({ formatDate: (value: Date) => value.toISOString().slice(0, 10) }));
jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual('react');
  return { useRouter: () => ({ push: mockPush }), useFocusEffect: (effect: () => void) => useEffect(effect, [effect]) };
});
jest.mock('@expo/vector-icons', () => ({ Ionicons: 'Icon' }));
jest.mock('@/components/ui/AnyvoButton', () => ({ AnyvoButton: ({ label, onPress }: { label: string; onPress: () => void }) => <MockTouchableOpacity onPress={onPress}><MockText>{label}</MockText></MockTouchableOpacity> }));

let node: ReactTestRenderer;
type Finder = { findByProps(p: Record<string, unknown>): ReturnType<ReactTestRenderer['root']['findByType']>; findAllByProps(p: Record<string, unknown>): unknown[] };
const byProps = (p: Record<string, unknown>) => (node.root as unknown as Finder).findByProps(p);
const text = () => node.root.findAll(n => (n as unknown as { type: unknown }).type === Text).map(n => [n.props.children].flat().join('')).join(' ');
afterEach(() => { if (node) act(() => node.unmount()); mockLoad.mockReset(); mockPush.mockReset(); });

it('shows one row per dog with person, short role and a neutral end badge, and opens the sharing screen', async () => {
  const inTenDays = new Date(Date.now() + 10 * 86_400_000).toISOString();
  mockLoad.mockResolvedValue({ dogs: [{ dogId: 'd1', dogName: 'Malu', grants: [{ id: 'g', personName: 'Sandra', role: 'family', startsAt: '2026-12-01T00:00:00Z', expiresAt: inTenDays, status: 'active' }] }], expired: [] });
  const onCount = jest.fn();
  await act(async () => { node = TestRenderer.create(<MySharesSection onCount={onCount} />); });
  expect(text()).toContain('Malu');
  expect(text()).toContain('Sandra (sharing.roleFamily)');
  expect(text()).toMatch(/sharing\.daysLeft:(9|10)/);
  expect(text()).toContain('sharing.activeCount:1');
  expect(text()).not.toContain('sharing.bannerGrantToday');
  expect(onCount).toHaveBeenLastCalledWith(1);
  await act(async () => { node.root.findAllByType(TouchableOpacity)[0].props.onPress(); });
  expect(mockPush).toHaveBeenCalledWith({ pathname: '/dog-health-sharing/[id]', params: { id: 'd1' } });
});

it('warns about an emergency card that ends today and links to the card', async () => {
  const later = new Date(); later.setHours(23, 59, 0, 0);
  mockLoad.mockResolvedValue({ dogs: [{ dogId: 'd2', dogName: 'Nyame', grants: [], emergencyCard: { expiresAt: later.toISOString() } }], expired: [] });
  await act(async () => { node = TestRenderer.create(<MySharesSection />); });
  expect(text()).toContain('sharing.bannerCardToday:Nyame');
  expect(text()).toContain('sharing.endsToday');
  const banner = byProps({ testID: 'share-expiry-banner' });
  await act(async () => { banner.findByType(TouchableOpacity).props.onPress(); });
  expect(mockPush).toHaveBeenCalledWith('/dog-emergency-card/d2');
});

it('keeps expired shares behind one row that expands', async () => {
  mockLoad.mockResolvedValue({ dogs: [], expired: [{ id: 'x', kind: 'card', dogId: 'd3', dogName: 'Lumo', personName: null, expiredAt: '2026-12-02T10:00:00Z' }] });
  await act(async () => { node = TestRenderer.create(<MySharesSection />); });
  expect(text()).toContain('sharing.expiredCount:1');
  expect(text()).not.toContain('sharing.iShareEmpty');
  await act(async () => { byProps({ testID: 'share-expired-toggle' }).props.onPress(); });
  expect(text()).toContain('sharing.expiredCard:Lumo');
});

it('picks only shares that end today or tomorrow for the banner', () => {
  const now = new Date(2026, 11, 12, 22, 0);
  const dog = (expiresAt: string) => ({ dogId: 'd', dogName: 'Malu', grants: [{ id: 'g', personName: 'Valentin', role: 'caregiver' as const, startsAt: '', expiresAt, status: 'active' as const }] });
  expect(findUrgent([dog(new Date(2026, 11, 17).toISOString())], now)).toBeNull();
  expect(findUrgent([dog(new Date(2026, 11, 13, 9).toISOString())], now)?.personName).toBe('Valentin');
});

it('shows a retry instead of an empty list when loading fails', async () => {
  mockLoad.mockRejectedValue(new Error('x'));
  await act(async () => { node = TestRenderer.create(<MySharesSection />); });
  expect(text()).toContain('sharing.iShareLoadFailed');
  expect(text()).not.toContain('sharing.iShareEmpty');
});
