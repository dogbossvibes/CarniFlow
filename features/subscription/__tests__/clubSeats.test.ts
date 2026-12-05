import { clubSeatOverview, isOrganizerWithoutSeat, nextSeatNumber } from '../clubSeats';
import type { GroupMember } from '@/features/tracking-exchange/groups/groupModels';

jest.mock('@/lib/supabase', () => ({ supabase: {} }));

const m = (userId: string, joinedAtMs: number, isOrganizer = false): GroupMember =>
  ({ membershipId: `m-${userId}`, userId, displayName: userId.toUpperCase(), role: userId === 'owner' ? 'owner' : 'member', isOrganizer, isTrainer: false, joinedAtMs });

const members = [m('mia', 50, true), m('owner', 10), m('reto', 20, true), m('jonas', 30)];

it('ohne Platzdaten (Mitglied oder kein Abo) gibt es keine Übersicht', () => {
  expect(clubSeatOverview(null, members, 'owner')).toBeNull();
  expect(clubSeatOverview({ tier: 'club', mySeat: true }, members, 'owner')).toBeNull();
});

it('Verein: Besitzer:in zuerst, Organisator:in ohne Platz wird erkannt', () => {
  const o = clubSeatOverview({ tier: 'club', mySeat: true, seatLimit: 2, seatsUsed: 3, seatUserIds: ['owner', 'reto'] }, members, 'owner')!;
  expect(o.holders.map(x => x.userId)).toEqual(['owner', 'reto']);
  expect(o.withoutSeat.map(x => x.userId)).toEqual(['mia']);
  expect(o.full).toBe(true);
  expect(nextSeatNumber(o)).toBeNull();
  expect(isOrganizerWithoutSeat(o, members[0])).toBe(true);
  expect(isOrganizerWithoutSeat(o, members[3])).toBe(false); // normales Mitglied
});

it('Verein mit freien Plätzen nennt die nächste Platznummer', () => {
  const o = clubSeatOverview({ tier: 'club', mySeat: true, seatLimit: 6, seatsUsed: 3, seatUserIds: ['owner', 'reto', 'mia'] }, members, 'owner')!;
  expect(o.full).toBe(false);
  expect(nextSeatNumber(o)).toBe(4);
  expect(o.withoutSeat).toEqual([]);
});

it('Verein Plus: alle Mitglieder sind Kandidat:innen, neueste ohne Platz', () => {
  const o = clubSeatOverview({ tier: 'club_plus', mySeat: true, seatLimit: 3, seatsUsed: 4, seatUserIds: ['owner', 'reto', 'jonas'] }, members, 'owner')!;
  expect(o.holders.map(x => x.userId)).toEqual(['owner', 'reto', 'jonas']);
  expect(o.withoutSeat.map(x => x.userId)).toEqual(['mia']);
  expect(isOrganizerWithoutSeat(o, members[0])).toBe(false); // Plus kennt keine Rolle-Platz-Bindung
});
