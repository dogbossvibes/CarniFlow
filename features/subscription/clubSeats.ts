import type { GroupMember } from '@/features/tracking-exchange/groups/groupModels';
import type { GroupClub } from './clubPlan';

// Platzverwaltung im Vereins-Abo (Spec 6, Teil B4). Nur Anzeige: Wer einen Platz hat,
// entscheidet allein der Server (seatUserIds aus club_plan_v1('group_status')).
// Die App ordnet nur zu und vergibt Plätze weiter über die bestehende Rolle
// Organisator:in (training_group_join_v1('set_role')).

export interface ClubSeatOverview {
  tier: GroupClub['tier'];
  limit: number;
  /** Personen mit Platz, Besitzer:in zuerst, danach nach Beitritt. */
  holders: GroupMember[];
  /** Kandidat:innen ohne Platz (Verein: Organisator:innen, Plus: Mitglieder). */
  withoutSeat: GroupMember[];
  full: boolean;
}

const byJoin = (ownerUserId: string) => (a: GroupMember, b: GroupMember) =>
  Number(b.userId === ownerUserId) - Number(a.userId === ownerUserId)
  || a.joinedAtMs - b.joinedAtMs || a.userId.localeCompare(b.userId);

/** null, wenn die Gruppe kein Vereins-Abo hat oder die Platzdaten fehlen (nur Leitung sieht sie). */
export function clubSeatOverview(club: GroupClub | null, members: GroupMember[], ownerUserId: string): ClubSeatOverview | null {
  if (!club || club.seatLimit === undefined || !club.seatUserIds) return null;
  const seats = new Set(club.seatUserIds);
  const candidates = members
    .filter(m => club.tier === 'club_plus' || m.userId === ownerUserId || m.isOrganizer)
    .sort(byJoin(ownerUserId));
  const holders = candidates.filter(m => seats.has(m.userId));
  const withoutSeat = candidates.filter(m => !seats.has(m.userId));
  return { tier: club.tier, limit: club.seatLimit, holders, withoutSeat, full: holders.length >= club.seatLimit };
}

/** Platznummer, die eine neue Organisator:in bekäme; null, wenn alle Plätze belegt sind. */
export function nextSeatNumber(overview: ClubSeatOverview): number | null {
  return overview.full ? null : overview.holders.length + 1;
}

/** Organisator:in ohne Platz (nur «Verein»; bei Plus gibt es keine Rolle-Platz-Bindung). */
export function isOrganizerWithoutSeat(overview: ClubSeatOverview | null, member: GroupMember): boolean {
  return !!overview && overview.tier === 'club' && overview.withoutSeat.some(m => m.userId === member.userId);
}
