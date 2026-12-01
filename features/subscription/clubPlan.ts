import { supabase } from '@/lib/supabase';

// Vereins-Abo (Spec 6). Der Server entscheidet über Plätze und Grenzen;
// der Client liest nur den Status. Fehlt die RPC (Migration noch nicht live)
// oder schlägt sie fehl, gilt: keine Vereinsrechte, kein Verein Plus.
export interface ClubStatus {
  clubRights: boolean;
  clubPlus: boolean;
}

export const NO_CLUB: ClubStatus = { clubRights: false, clubPlus: false };

export function parseClubStatus(data: unknown): ClubStatus {
  if (!data || typeof data !== 'object') return NO_CLUB;
  const d = data as Record<string, unknown>;
  const clubPlus = d.clubPlus === true;
  // Verein Plus schliesst die Vereinsrechte ein.
  return { clubRights: d.clubRights === true || clubPlus, clubPlus };
}

export async function getMyClubStatus(): Promise<ClubStatus> {
  try {
    const { data, error } = await supabase.rpc('club_plan_v1', { p_action: 'my_status', p_request: {} });
    if (error) return NO_CLUB;
    return parseClubStatus(data);
  } catch {
    return NO_CLUB;
  }
}

// Gruppen-Anzeige (Spec 6): Vereins-Abo einer Gruppe. Zahlen und Plätze
// liefert der Server nur an Besitzer:in/Organisator:innen.
export interface GroupClub {
  tier: 'club' | 'club_plus';
  mySeat: boolean;
  seatLimit?: number;
  seatsUsed?: number;
  activeUntilMs?: number;
  seatUserIds?: string[];
}

const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : undefined);

export function parseGroupClub(data: unknown): GroupClub | null {
  if (!data || typeof data !== 'object') return null;
  const club = (data as Record<string, unknown>).club;
  if (!club || typeof club !== 'object') return null;
  const c = club as Record<string, unknown>;
  if (c.tier !== 'club' && c.tier !== 'club_plus') return null;
  const ids = Array.isArray(c.seatUserIds) ? c.seatUserIds.filter((x): x is string => typeof x === 'string') : undefined;
  return {
    tier: c.tier,
    mySeat: c.mySeat === true,
    seatLimit: num(c.seatLimit),
    seatsUsed: num(c.seatsUsed),
    activeUntilMs: num(c.activeUntilMs),
    seatUserIds: ids,
  };
}

// Ohne Migration, ohne Netz oder ohne Mitgliedschaft: kein Vereins-Abo anzeigen.
export async function getGroupClub(groupId: string): Promise<GroupClub | null> {
  if (!groupId) return null;
  try {
    const { data, error } = await supabase.rpc('club_plan_v1', { p_action: 'group_status', p_request: { groupId } });
    if (error) return null;
    return parseGroupClub(data);
  } catch {
    return null;
  }
}
