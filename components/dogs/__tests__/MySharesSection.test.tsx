import React from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { Text, TouchableOpacity, Text as MockText, TouchableOpacity as MockTouchableOpacity } from 'react-native';
import { MySharesSection } from '../MySharesSection';

const mockLoad = jest.fn(); const mockPush = jest.fn();
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/lib/session-context', () => ({ useSession: () => ({ user: { id: 'owner' } }) }));
jest.mock('@/services/myShares', () => ({ loadMyShares: (...args: unknown[]) => mockLoad(...args) }));
jest.mock('@/i18n', () => ({ useT: () => ({ t: (key: string, params?: Record<string, unknown>) => params ? `${key}:${Object.values(params).join(',')}` : key }) }));
jest.mock('@/i18n/format', () => ({ formatDate: (value: Date) => value.toISOString().slice(0, 10) }));
jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual('react');
  return { useRouter: () => ({ push: mockPush }), useFocusEffect: (effect: () => void) => useEffect(effect, [effect]) };
});
jest.mock('@expo/vector-icons', () => ({ Ionicons: 'Icon' }));
jest.mock('@/components/ui/AnyvoButton', () => ({ AnyvoButton: ({ label, onPress }: { label: string; onPress: () => void }) => <MockTouchableOpacity onPress={onPress}><MockText>{label}</MockText></MockTouchableOpacity> }));

let node: ReactTestRenderer;
const text = () => node.root.findAll(n => (n as unknown as { type: unknown }).type === Text).map(n => [n.props.children].flat().join('')).join(' ');
afterEach(() => { if (node) act(() => node.unmount()); mockLoad.mockReset(); mockPush.mockReset(); });

it('lists shared dogs with person, role and end date and opens the sharing screen', async () => {
  mockLoad.mockResolvedValue([{ dogId: 'd1', dogName: 'Malu', grants: [{ id: 'g', personName: 'Sandra', role: 'caregiver', startsAt: '2026-12-01T00:00:00Z', expiresAt: '2026-12-19T00:00:00Z', status: 'active' }] }]);
  await act(async () => { node = TestRenderer.create(<MySharesSection />); });
  expect(text()).toContain('Malu');
  expect(text()).toContain('Sandra · health.uxCaregiver');
  expect(text()).toContain('sharing.until:2026-12-19');
  expect(text()).toContain('sharing.activeCount:1');
  await act(async () => { node.root.findAllByType(TouchableOpacity)[0].props.onPress(); });
  expect(mockPush).toHaveBeenCalledWith({ pathname: '/dog-health-sharing/[id]', params: { id: 'd1' } });
});

it('shows a retry instead of an empty list when loading fails', async () => {
  mockLoad.mockRejectedValue(new Error('x'));
  await act(async () => { node = TestRenderer.create(<MySharesSection />); });
  expect(text()).toContain('sharing.iShareLoadFailed');
  expect(text()).not.toContain('sharing.iShareEmpty');
});
