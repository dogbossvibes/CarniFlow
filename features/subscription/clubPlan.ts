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
