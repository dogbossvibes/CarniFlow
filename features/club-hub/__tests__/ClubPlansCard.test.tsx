import React from 'react';
import renderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { Text } from 'react-native';
import { ClubPlansCard } from '../ClubPlansCard';

const mockPush = jest.fn();
let mockPackages: unknown[] = [];
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush }) }));
jest.mock('../i18n', () => ({ useClubHubT: () => (k: string, p?: Record<string, unknown>) => (p ? `${k}:${JSON.stringify(p)}` : k) }));
jest.mock('../clubStore', () => ({ useClubPackages: () => ({ packages: mockPackages, loading: false }) }));

let tree: ReactTestRenderer;
afterEach(() => { act(() => tree.unmount()); jest.clearAllMocks(); });
const text = () => tree.root.findAllByType(Text).map(n => [n.props.children].flat(3).join('')).join('\n');
const open = () => act(() => { tree.root.findAll(n => n.props.testID === 'premium-club-open' && typeof n.props.onPress === 'function')[0].props.onPress(); });

it('ohne Store-Produkte: Stufen ohne Preis, führt in den Vereinshub (Anmeldung per Mail)', () => {
  mockPackages = [];
  act(() => { tree = renderer.create(<ClubPlansCard />); });
  expect(text()).toContain('60');
  expect(text()).not.toContain('plansFrom');
  open();
  expect(mockPush).toHaveBeenCalledWith('/club-hub');
});

it('mit Store-Produkten: Preis aus dem Store, führt zum Vereinskauf', () => {
  mockPackages = [{ id: 'a', productId: 'a', tier: 'club_plus', seats: 6, period: 'monthly', priceString: 'CHF 25.00', raw: null }];
  act(() => { tree = renderer.create(<ClubPlansCard />); });
  expect(text()).toContain('plansFrom:{"price":"CHF 25.00"}');
  open();
  expect(mockPush).toHaveBeenCalledWith('/club-purchase');
});
