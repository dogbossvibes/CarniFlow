import React from 'react';
import { Text } from 'react-native';
import renderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { GroupClubSeatsSheet } from '../GroupClubSeatsSheet';

jest.mock('@/i18n', () => ({ getLocale: () => 'de', useT: () => ({ t: (key: string, p?: Record<string, unknown>) => (p ? `${key}:${JSON.stringify(p)}` : key) }) }));
jest.mock('@/components/ui/AnyvoCard', () => ({ AnyvoCard: ({ children }: { children: React.ReactNode }) => children }));
jest.mock('react-native-safe-area-context', () => ({ SafeAreaView: ({ children }: { children: React.ReactNode }) => children }));

const member = (userId: string, joinedAtMs: number, isOrganizer = false) =>
  ({ membershipId: `m-${userId}`, userId, displayName: userId, role: 'member' as const, isOrganizer, isTrainer: false, joinedAtMs });

let tree: ReactTestRenderer;
afterEach(() => { act(() => tree.unmount()); });
const texts = () => tree.root.findAllByType(Text).map(n => String(n.props.children)).join('|');
const releaseButtons = () => tree.root.findAll(n => n.props.label === 'groups.clubRelease' && typeof n.props.onPress === 'function' && typeof n.type !== 'string' && n.type !== Text);

const club = { tier: 'club' as const, limit: 2, holders: [member('owner', 1), member('reto', 2, true)], withoutSeat: [member('mia', 3, true)], full: true };

it('Besitzer:in sieht «Mit Platz» / «Ohne Platz» und kann nur Organisator:innen freigeben', () => {
  const onRelease = jest.fn();
  act(() => { tree = renderer.create(<GroupClubSeatsSheet visible onClose={jest.fn()} seats={club} ownerUserId="owner" userId="owner" groupTitle="SC" canRelease busyUserId={null} onRelease={onRelease} />); });
  const all = texts();
  expect(all).toContain('groups.clubSeatsTitle:{"used":2,"limit":2}');
  expect(all).toContain('groups.clubWithoutSeatSection');
  expect(all).toContain('groups.clubNoSeat');
  const buttons = releaseButtons();
  expect(buttons).toHaveLength(1); // nur Reto, nicht die Besitzer:in, nicht Mia (ohne Platz)
  buttons[0].props.onPress();
  expect(onRelease).toHaveBeenCalledWith(expect.objectContaining({ userId: 'reto' }));
});

it('Organisator:in (nicht Besitzer:in) und Verein Plus: nichts freizugeben', () => {
  act(() => { tree = renderer.create(<GroupClubSeatsSheet visible onClose={jest.fn()} seats={club} ownerUserId="owner" userId="reto" groupTitle="SC" canRelease={false} busyUserId={null} onRelease={jest.fn()} />); });
  expect(releaseButtons()).toHaveLength(0);
  act(() => tree.unmount());
  const plus = { ...club, tier: 'club_plus' as const };
  act(() => { tree = renderer.create(<GroupClubSeatsSheet visible onClose={jest.fn()} seats={plus} ownerUserId="owner" userId="owner" groupTitle="SC" canRelease busyUserId={null} onRelease={jest.fn()} />); });
  expect(releaseButtons()).toHaveLength(0);
  expect(texts()).toContain('groups.clubWithoutActive');
});
