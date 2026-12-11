import React from 'react';
import renderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { Text } from 'react-native';
import { ClubPlansCard } from '../ClubPlansCard';

const mockPush = jest.fn();
let mockPackages: unknown[] = [];
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush }) }));
jest.mock('../i18n', () => ({ useClubHubT: () => (k: string, p?: Record<string, unknown>) => (p ? `${k}:${JSON.stringify(p)}` : k) }));
jest.mock('../clubStore', () => ({ useClubPackages: () => ({ packages: mockPackages, loading: false }) }));
jest.mock('@expo/vector-icons', () => ({ Ionicons: () => null }));
let mockHub: { status: string; entries: unknown[] } = { status: 'ready', entries: [] };
jest.mock('../useClubHub', () => ({ useClubHub: () => mockHub }));
beforeEach(() => { mockHub = { status: 'ready', entries: [] }; });
const entry = (role: string, club: unknown) => ({ groupId: 'g1', title: 'HS Test', role, memberCount: 3, club });
const mine = () => tree.root.findAll(n => n.props.testID === 'premium-club-mine' && typeof n.props.onPress === 'function');
const offer = () => tree.root.findAll(n => n.props.testID === 'premium-club-card' && typeof n.type === 'string');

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

it('Leitung mit Vereins-Abo: Zeile «Dein Verein» mit Plätzen statt Kaufkarte, führt in den Vereinshub', () => {
  mockPackages = [{ id: 'a', productId: 'a', tier: 'club_plus', seats: 6, period: 'monthly', priceString: 'CHF 25.00', raw: null }];
  mockHub = { status: 'ready', entries: [entry('owner', { tier: 'club_plus', mySeat: true, seatLimit: 6, seatsUsed: 2 })] };
  act(() => { tree = renderer.create(<ClubPlansCard />); });
  expect(offer()).toHaveLength(0);
  expect(text()).toContain('plansMine');
  expect(text()).toContain('plansMineSeats:{"tier":"tierPlainPlus","n":6}');
  const row = mine()[0];
  expect(row.props.accessibilityRole).toBe('button');
  expect(row.props.accessibilityLabel).toBe('plansMine, plansMineSeats:{"tier":"tierPlainPlus","n":6}');
  act(() => { row.props.onPress(); });
  expect(mockPush).toHaveBeenCalledWith('/club-hub');
});

it('Mitglied eines Vereins mit Abo: Zeile ohne Platzzahl', () => {
  mockHub = { status: 'ready', entries: [entry('member', { tier: 'club', mySeat: true })] };
  act(() => { tree = renderer.create(<ClubPlansCard />); });
  expect(offer()).toHaveLength(0);
  expect(text()).toContain('plansMineMember:{"tier":"tierPlain"}');
  expect(text()).not.toContain('plansMineSeats');
});

it('offline mit gespeichertem Stand: Zeile bleibt', () => {
  mockHub = { status: 'offline', entries: [entry('owner', { tier: 'club', mySeat: true, seatLimit: 15 })] };
  act(() => { tree = renderer.create(<ClubPlansCard />); });
  expect(text()).toContain('plansMineSeats:{"tier":"tierPlain","n":15}');
});

it.each([
  ['Ladefehler', { status: 'error', entries: [] }],
  ['lädt noch ohne gespeicherten Stand', { status: 'loading', entries: [] }],
  ['Gruppe ohne Vereins-Abo', { status: 'ready', entries: [entry('owner', null)] }],
])('%s: heutige Kaufkarte', (_label, hub) => {
  mockPackages = [];
  mockHub = hub;
  act(() => { tree = renderer.create(<ClubPlansCard />); });
  expect(offer()).toHaveLength(1);
  expect(mine()).toHaveLength(0);
});
