import React from 'react';
import { Text } from 'react-native';
import renderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { GroupClubCard } from '../GroupClubCard';

jest.mock('@/i18n', () => ({ getLocale: () => 'de', useT: () => ({ t: (key: string, p?: Record<string, unknown>) => (p ? `${key}:${JSON.stringify(p)}` : key) }) }));
jest.mock('@/components/ui/AnyvoCard', () => ({ AnyvoCard: ({ children }: { children: React.ReactNode }) => children }));
jest.mock('@/lib/supabase', () => ({ supabase: {} }));

let tree: ReactTestRenderer;
afterEach(() => { act(() => tree.unmount()); });
const texts = () => tree.root.findAllByType(Text).map(n => String(n.props.children));
const render = (club: React.ComponentProps<typeof GroupClubCard>['club']) => act(() => { tree = renderer.create(<GroupClubCard club={club} />); });

it('Besitzer:in sieht Stufe, Plätze und Ablauf', () => {
  render({ tier: 'club', mySeat: true, seatLimit: 6, seatsUsed: 4, activeUntilMs: Date.UTC(2027, 5, 1) });
  const all = texts().join('|');
  expect(all).toContain('groups.clubTier:{"n":6}'.toUpperCase());
  expect(all).toContain('groups.clubCount:{"used":4,"limit":6}');
  expect(all).toContain('groups.clubUntil');
  expect(all).toContain('groups.clubOwnerHint');
  expect(all).not.toContain('groups.clubFull');
});

it('volle Plätze werden genannt', () => {
  render({ tier: 'club_plus', mySeat: true, seatLimit: 15, seatsUsed: 15 });
  expect(texts().join('|')).toContain('groups.clubFullPlus');
});

it('Mitglied mit Platz sieht nur den eigenen Stand, keine Zahlen', () => {
  render({ tier: 'club', mySeat: true });
  const all = texts().join('|');
  expect(all).toContain('groups.clubSeatTitle');
  expect(all).not.toContain('groups.clubCount');
});

it('Verein Plus: Mitglied sieht ACTIVE-Hinweis; ohne Platz nur das Kennzeichen', () => {
  render({ tier: 'club_plus', mySeat: true });
  expect(texts().join('|')).toContain('groups.clubPlusMemberTitle');
  act(() => tree.unmount());
  render({ tier: 'club_plus', mySeat: false });
  expect(texts()).toEqual(['GROUPS.CLUBBADGE']);
});

const member = (userId: string, joinedAtMs: number, isOrganizer = false) =>
  ({ membershipId: `m-${userId}`, userId, displayName: userId, role: 'member' as const, isOrganizer, isTrainer: false, joinedAtMs });

it('B4: Organisator:in ohne Platz wird genannt, «Plätze verwalten» öffnet die Liste', () => {
  const onManage = jest.fn();
  const seats = { tier: 'club' as const, limit: 2, holders: [member('owner', 1), member('reto', 2, true)], withoutSeat: [member('mia', 3, true)], full: true };
  act(() => { tree = renderer.create(<GroupClubCard club={{ tier: 'club', mySeat: true, seatLimit: 2, seatsUsed: 3 }} seats={seats} onManage={onManage} />); });
  const all = texts().join('|');
  expect(all).toContain('groups.clubWithoutSeat:{"count":1,"names":"mia"}');
  expect(all).not.toContain('groups.clubFull');
  expect(all).toContain('groups.clubCount:{"used":2,"limit":2}');
  const manage = tree.root.findAll(n => n.props.label === 'groups.clubManageSeats' && typeof n.props.onPress === 'function');
  manage[0].props.onPress();
  expect(onManage).toHaveBeenCalled();
});

it('B4: ohne Platzdaten kein Knopf «Plätze verwalten»', () => {
  render({ tier: 'club', mySeat: true });
  expect(tree.root.findAll(n => n.props.label === 'groups.clubManageSeats')).toHaveLength(0);
});
