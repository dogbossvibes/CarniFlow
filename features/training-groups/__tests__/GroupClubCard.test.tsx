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
