// Trainer Hub: Gruppen und Mitteilungen — reine Logik, kein React, kein Netz.
// Server: supabase/migrations/20261215120000_trainer_announcements.sql
// (trainer_hub_groups, group_announce).

export type HubGroupRole = 'owner' | 'organizer' | 'trainer';

export interface HubGroup {
  groupId: string;
  title: string;
  open: boolean;
  myRole: HubGroupRole;
  memberCount: number;
  canAnnounce: boolean;
  unread: number;
  /** Aktive Mitglieder ohne mich, nur zum Zusammenzählen im Empfänger-Wähler. */
  memberIds: string[];
}

/** Rollen-Text über einen Übersetzer (Keys roleOwner / roleOrganizer / roleTrainer). */
export function roleLabel(g: Pick<HubGroup, 'myRole'>, t: (k: 'roleOwner' | 'roleOrganizer' | 'roleTrainer') => string): string {
  return g.myRole === 'owner' ? t('roleOwner') : g.myRole === 'organizer' ? t('roleOrganizer') : t('roleTrainer');
}

const str = (v: unknown): string | null => (typeof v === 'string' && v.length > 0 ? v : null);
const num = (v: unknown): number => {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
};

export function parseHubGroups(raw: unknown): HubGroup[] {
  if (!Array.isArray(raw)) return [];
  const out: HubGroup[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const r = item as Record<string, unknown>;
    const groupId = str(r.group_id); const title = str(r.title);
    if (!groupId || !title) continue;
    const myRole: HubGroupRole = r.my_role === 'owner' || r.my_role === 'organizer' ? r.my_role : 'trainer';
    out.push({
      groupId, title, open: r.open === true, myRole,
      memberCount: num(r.member_count), canAnnounce: r.can_announce === true, unread: num(r.unread),
      memberIds: Array.isArray(r.member_ids) ? r.member_ids.filter((x): x is string => typeof x === 'string') : [],
    });
  }
  return out;
}

export interface RecipientSummary {
  /** Verschiedene Personen insgesamt. */
  people: number;
  groups: number;
  singles: number;
  /** Personen, die mehrfach vorkommen (in mehreren Gruppen oder Gruppe + einzeln). */
  duplicates: number;
}

/** Zählt Empfänger:innen; wer mehrfach vorkommt, zählt einmal. */
export function summarizeRecipients(groups: readonly Pick<HubGroup, 'memberIds'>[], singleIds: readonly string[]): RecipientSummary {
  const seen = new Map<string, number>();
  for (const g of groups) for (const id of new Set(g.memberIds)) seen.set(id, (seen.get(id) ?? 0) + 1);
  for (const id of new Set(singleIds)) seen.set(id, (seen.get(id) ?? 0) + 1);
  let duplicates = 0;
  for (const n of seen.values()) if (n > 1) duplicates++;
  return { people: seen.size, groups: groups.length, singles: new Set(singleIds).size, duplicates };
}

/**
 * Einzelne Personen, die schon über eine gewählte Gruppe erreicht werden, bekommen
 * keine zweite 1:1-Nachricht.
 */
export function singlesOutsideGroups(groups: readonly Pick<HubGroup, 'memberIds'>[], singleIds: readonly string[]): string[] {
  const inGroups = new Set(groups.flatMap(g => g.memberIds));
  return [...new Set(singleIds)].filter(id => !inGroups.has(id));
}

export const PIN_OPTIONS = ['none', '1d', '3d', '7d'] as const;
export type PinOption = typeof PIN_OPTIONS[number];

/** Ende des Anheftens: am Ende des n-ten Tages (lokal 23:59), damit «bis Samstag» passt. */
export function pinUntil(option: PinOption, now: Date = new Date()): string | null {
  if (option === 'none') return null;
  const days = option === '1d' ? 1 : option === '3d' ? 3 : 7;
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + days, 23, 59, 0, 0);
  return d.toISOString();
}

/** Text für die 1:1-Nachricht an Einzelne (gleicher Inhalt wie im Gruppenchat). */
export function directAnnouncementText(title: string, body: string): string {
  return `📣 ${title.trim()}\n\n${body.trim()}`;
}

export type AnnounceError = 'invalid' | 'rate_limited' | 'no_access' | 'failed';
export interface AnnounceResult {
  sentGroupIds: string[];
  skipped: { groupId: string; reason: 'no_access' | 'closed' }[];
}

export function parseAnnounceResult(raw: unknown): { result: AnnounceResult | null; error: AnnounceError | null } {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { result: null, error: 'failed' };
  const r = raw as Record<string, unknown>;
  if (r.error === 'invalid' || r.error === 'rate_limited' || r.error === 'no_access') return { result: null, error: r.error };
  if (r.error) return { result: null, error: 'failed' };
  const sent = Array.isArray(r.sent) ? r.sent : [];
  const skipped = Array.isArray(r.skipped) ? r.skipped : [];
  return {
    result: {
      sentGroupIds: sent.map(x => (x && typeof x === 'object' ? str((x as Record<string, unknown>).group_id) : null))
        .filter((x): x is string => !!x),
      skipped: skipped.map(x => {
        const o = (x && typeof x === 'object' ? x : {}) as Record<string, unknown>;
        const groupId = str(o.group_id);
        return groupId ? { groupId, reason: o.reason === 'closed' ? 'closed' as const : 'no_access' as const } : null;
      }).filter((x): x is { groupId: string; reason: 'no_access' | 'closed' } => !!x),
    },
    error: null,
  };
}

// ── Mini-Umfrage (Stufe 3) ──────────────────────────────────────────────────

/** Antworten für den Server: getrimmt, leere weg, doppelte (Gross/Klein egal) weg. */
export function cleanPollOptions(options: readonly string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const o of options) {
    const t = o.trim();
    if (!t || seen.has(t.toLowerCase())) continue;
    seen.add(t.toLowerCase());
    out.push(t);
  }
  return out;
}

// ── Training fällt aus (Stufe 3) ────────────────────────────────────────────

export interface UpcomingTraining {
  planId: string;
  groupId: string;
  groupTitle: string;
  title: string;
  startsAt: string;
  yesCount: number;
}

export function parseUpcomingTrainings(raw: unknown): UpcomingTraining[] {
  if (!Array.isArray(raw)) return [];
  return raw.map(x => {
    const o = (x && typeof x === 'object' ? x : {}) as Record<string, unknown>;
    const planId = str(o.plan_id); const groupId = str(o.group_id); const startsAt = str(o.starts_at);
    if (!planId || !groupId || !startsAt) return null;
    const yes = typeof o.yes_count === 'number' ? o.yes_count : Number(o.yes_count);
    return { planId, groupId, groupTitle: str(o.group_title) ?? '—', title: str(o.title) ?? '—', startsAt,
      yesCount: Number.isFinite(yes) && yes > 0 ? Math.floor(yes) : 0 };
  }).filter((x): x is UpcomingTraining => !!x);
}

export const CANCEL_REASONS = ['weather', 'sick', 'closed', 'other'] as const;
export type CancelReason = typeof CANCEL_REASONS[number];
export const CANCEL_REASON_ICON: Record<CancelReason, string> = { weather: '🌧️', sick: '🤒', closed: '🚧', other: '📣' };

export type CancelError = 'invalid' | 'no_access' | 'failed';
export function parseCancelResult(raw: unknown): { cancelled: number; groupIds: string[]; error: CancelError | null } {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { cancelled: 0, groupIds: [], error: 'failed' };
  const r = raw as Record<string, unknown>;
  if (r.error === 'invalid' || r.error === 'no_access') return { cancelled: 0, groupIds: [], error: r.error };
  const n = typeof r.cancelled === 'number' ? r.cancelled : NaN;
  if (!Number.isFinite(n) || n < 1) return { cancelled: 0, groupIds: [], error: 'failed' };
  const groupIds = Array.isArray(r.group_ids) ? r.group_ids.filter((g): g is string => typeof g === 'string') : [];
  return { cancelled: Math.floor(n), groupIds, error: null };
}

// ── Kurs mit Anwesenheit (Stufe 4) ──────────────────────────────────────────

export type AttendanceStatus = 'open' | 'present' | 'excused' | 'absent';
export const ATTENDANCE_STATUSES: readonly AttendanceStatus[] = ['present', 'excused', 'absent', 'open'];
export interface AttendancePerson {
  userId: string; name: string; isMe: boolean; dog: string | null; declined: boolean;
  status: AttendanceStatus; presentSoFar: number; heldSoFar: number;
}
export interface AttendanceList {
  canEdit: boolean;
  plan: { planId: string; groupId: string; groupTitle: string; title: string; startsAt: string; status: string; index: number; total: number };
  people: AttendancePerson[];
}

const n0 = (v: unknown): number => { const n = typeof v === 'number' ? v : Number(v); return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0; };
const status = (v: unknown): AttendanceStatus => (v === 'present' || v === 'excused' || v === 'absent' ? v : 'open');

export function parseAttendance(raw: unknown): AttendanceList | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const p = (r.plan && typeof r.plan === 'object' ? r.plan : {}) as Record<string, unknown>;
  const planId = str(p.plan_id); const groupId = str(p.group_id); const startsAt = str(p.starts_at);
  if (!planId || !groupId || !startsAt) return null;
  const people = (Array.isArray(r.people) ? r.people : []).map(x => {
    const o = (x && typeof x === 'object' ? x : {}) as Record<string, unknown>;
    const userId = str(o.user_id);
    if (!userId) return null;
    return { userId, name: str(o.name) ?? '—', isMe: o.is_me === true, dog: str(o.dog), declined: o.response === 'no',
      status: status(o.status), presentSoFar: n0(o.present_so_far), heldSoFar: n0(o.held_so_far) };
  }).filter((x): x is AttendancePerson => !!x);
  return {
    canEdit: r.can_edit === true,
    plan: { planId, groupId, groupTitle: str(p.group_title) ?? '—', title: str(p.title) ?? '—', startsAt, status: str(p.status) ?? 'published',
      index: n0(p.index), total: n0(p.total) },
    people,
  };
}

export function attendanceCounts(people: readonly Pick<AttendancePerson, 'status'>[]): Record<AttendanceStatus, number> {
  const c: Record<AttendanceStatus, number> = { open: 0, present: 0, excused: 0, absent: 0 };
  for (const p of people) c[p.status]++;
  return c;
}

/** Nach dem Setzen lokal nachführen (inkl. «x von y bisher»). */
export function applyAttendance(list: AttendanceList, userId: string, next: AttendanceStatus): AttendanceList {
  return { ...list, people: list.people.map(p => {
    if (p.userId !== userId) return p;
    const delta = (next === 'present' ? 1 : 0) - (p.status === 'present' ? 1 : 0);
    return { ...p, status: next, presentSoFar: Math.max(0, p.presentSoFar + delta) };
  }) };
}

export interface CourseConfirmation { groupTitle: string; name: string; held: number; total: number; present: number; dates: string[]; issuedBy: string }
export function parseConfirmation(raw: unknown): CourseConfirmation | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const name = str(r.name);
  if (!name) return null;
  return { groupTitle: str(r.group_title) ?? '—', name, held: n0(r.held), total: n0(r.total), present: n0(r.present),
    dates: Array.isArray(r.dates) ? r.dates.filter((d): d is string => typeof d === 'string') : [], issuedBy: str(r.issued_by) ?? '—' };
}
