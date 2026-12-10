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
  /** Nur für die Leitung: Store-Abo oder Freischaltung von Hand. */
  source?: 'store' | 'grant';
  /** Store-Abo gekündigt: läuft bis activeUntilMs, danach keine Vereinsrechte. */
  cancelAtPeriodEnd?: boolean;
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
    source: c.source === 'store' || c.source === 'grant' ? c.source : undefined,
    cancelAtPeriodEnd: c.cancelAtPeriodEnd === true ? true : undefined,
  };
}

// Letzter abgelaufener Plan einer Gruppe (nur für die Leitung, Anzeige «Abgelaufen»).
export interface GroupClubLastPlan { tier: 'club' | 'club_plus'; source?: 'store' | 'grant'; activeUntilMs?: number }
export function parseGroupClubLastPlan(data: unknown): GroupClubLastPlan | null {
  if (!data || typeof data !== 'object') return null;
  const d = data as Record<string, unknown>;
  if (d.club && typeof d.club === 'object') return null;
  const last = d.lastPlan;
  if (!last || typeof last !== 'object') return null;
  const l = last as Record<string, unknown>;
  if (l.tier !== 'club' && l.tier !== 'club_plus') return null;
  return { tier: l.tier, source: l.source === 'store' || l.source === 'grant' ? l.source : undefined, activeUntilMs: num(l.activeUntilMs) };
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

// ── Kauf (Spec 6, B3) ────────────────────────────────────────────────────────
// Vereinsname vor dem Kauf reservieren (Entscheid E3 A). Legt KEINE Gruppe an; der Server
// legt sie erst nach dem bestätigten Kauf an. null = nicht möglich (offline, Limit, alte DB).
export async function reserveClubGroup(title: string, displayName: string): Promise<string | null> {
  try {
    const { data, error } = await supabase.rpc('club_plan_reserve_v1', { p_request: { title: title.trim(), displayName: displayName.trim() } });
    const id = !error && data && typeof data === 'object' ? (data as Record<string, unknown>).groupId : null;
    return typeof id === 'string' ? id : null;
  } catch {
    return null;
  }
}

/**
 * Nach dem Kauf: Server-Prüfung anstossen (kein Ergebnis aus der App gilt als Beweis) und
 * warten, bis die Gruppe ihren Plan hat. false = noch nicht bestätigt («wird geprüft»).
 */
export async function confirmClubPurchase(groupId: string, opts: { attempts?: number; delayMs?: number } = {}): Promise<boolean> {
  return !!await confirmClubPurchaseStatus(groupId, opts);
}

/**
 * Wie confirmClubPurchase, liefert aber den Plan laut Server. Mit `matches` wird weiter gewartet,
 * solange der Server einen anderen Plan meldet (z. B. Stufenwechsel noch nicht verbucht); nach
 * dem letzten Versuch gilt der zuletzt gemeldete Plan (z. B. Herabstufung erst zur Verlängerung).
 * null = noch kein Plan bestätigt.
 */
export async function confirmClubPurchaseStatus(
  groupId: string,
  opts: { attempts?: number; delayMs?: number; matches?: (club: GroupClub) => boolean } = {},
): Promise<GroupClub | null> {
  const attempts = opts.attempts ?? 6, delayMs = opts.delayMs ?? 1500;
  let last: GroupClub | null = null;
  for (let i = 0; i < attempts; i++) {
    try { await supabase.functions.invoke('subscription-sync', { body: {} }); } catch { /* nächster Versuch */ }
    const club = await getGroupClub(groupId);
    if (club) {
      last = club;
      if (!opts.matches || opts.matches(club)) return club;
    }
    if (i < attempts - 1) await new Promise(resolve => setTimeout(resolve, delayMs * (i + 1)));
  }
  return last;
}
