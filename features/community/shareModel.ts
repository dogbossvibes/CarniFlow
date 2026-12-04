import { BADGES, type BadgeActivity, type BadgeId } from '@/features/badges/model';

// Fortschritt teilen (Spec 7, Funktion A) — reine Logik ohne Netz oder Speicher.
// Server: supabase/migrations/20261210130000_community_shares.sql.

export type ShareKind = 'badge' | 'exam' | 'milestone';
export type ShareAudience = 'contacts' | 'group';
export type ShareCreateError =
  | 'disabled' | 'invalid' | 'no_access' | 'closed' | 'not_found'
  | 'already_shared' | 'rate_limited' | 'blocked_word' | 'failed';

export const SHARE_NOTE_MAX = 280;
/** Anyvis zeigt höchstens so viele Karten, darunter «Alle anzeigen». */
export const NEWS_PREVIEW = 3;

export interface SharePayload {
  key: string;
  badgeId?: BadgeId;
  tier?: 1 | 2 | 3;
  examType?: string;
  examLabel?: string | null;
  examLevel?: string | null;
  points?: number | null;
  maxPoints?: number | null;
  rating?: string | null;
  milestoneId?: MilestoneId;
  count?: number;
  date: string | null;
}

export interface SharedItem {
  id: string;
  kind: ShareKind;
  payload: SharePayload;
  dogName: string | null;
  note: string | null;
  audience: ShareAudience;
  groupId: string | null;
  groupTitle: string | null;
  authorId: string | null;
  authorName: string | null;
  mine: boolean;
  hidden: boolean;
  canHide: boolean;
  paws: number;
  pawed: boolean;
  createdAt: string;
}

export interface ShareFeed { items: SharedItem[]; unseen: number }

/** Was die App zum Teilen schickt (der Server prüft und baut die Karte). */
export type ShareDraft =
  | { kind: 'badge'; badgeId: BadgeId; tier: 1 | 2 | 3; date: string; dogName?: string | null }
  | { kind: 'milestone'; milestoneId: MilestoneId; count: number; date: string; dogName?: string | null }
  | { kind: 'exam'; examId: string; date: string; label: string; dogName?: string | null; hasPoints: boolean };

const KNOWN_BADGES = new Set<string>(BADGES.map(b => b.id));
const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v : null);
const num = (v: unknown): number | null => {
  const n = typeof v === 'string' && v.trim() ? Number(v) : v;
  return typeof n === 'number' && Number.isFinite(n) ? n : null;
};
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export const CREATE_ERRORS: readonly ShareCreateError[] = [
  'disabled', 'invalid', 'no_access', 'closed', 'not_found', 'already_shared', 'rate_limited', 'blocked_word',
];

export function isCreateError(v: unknown): v is ShareCreateError {
  return typeof v === 'string' && (CREATE_ERRORS as readonly string[]).includes(v);
}

export function parsePayload(kind: ShareKind, raw: unknown): SharePayload | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const key = str(r.key);
  if (!key) return null;
  const date = typeof r.date === 'string' && DATE_RE.test(r.date) ? r.date : null;
  if (kind === 'badge') {
    const badgeId = str(r.badge_id);
    const tier = num(r.tier);
    if (!badgeId || !KNOWN_BADGES.has(badgeId) || (tier !== 1 && tier !== 2 && tier !== 3)) return null;
    return { key, badgeId: badgeId as BadgeId, tier, date };
  }
  if (kind === 'milestone') {
    const milestoneId = str(r.milestone_id);
    const count = num(r.count);
    if (!milestoneId || !isMilestoneId(milestoneId) || count == null || count < 1) return null;
    return { key, milestoneId, count, date };
  }
  const examType = str(r.exam_type);
  if (!examType) return null;
  return {
    key, examType, examLabel: str(r.exam_label), examLevel: str(r.exam_level),
    points: num(r.points), maxPoints: num(r.max_points), rating: str(r.rating), date,
  };
}

export function parseSharedItem(raw: unknown): SharedItem | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const id = str(r.id);
  const kind = r.kind === 'badge' || r.kind === 'exam' || r.kind === 'milestone' ? r.kind : null;
  const audience = r.audience === 'contacts' || r.audience === 'group' ? r.audience : null;
  const createdAt = str(r.created_at);
  if (!id || !kind || !audience || !createdAt) return null;
  const payload = parsePayload(kind, r.payload);
  // Unbekannte oder neuere Arten (z. B. ein Abzeichen aus einer späteren
  // App-Version) werden ausgelassen statt falsch dargestellt.
  if (!payload) return null;
  return {
    id, kind, payload, audience, createdAt,
    dogName: str(r.dog_name),
    note: str(r.note),
    groupId: str(r.group_id),
    groupTitle: str(r.group_title),
    authorId: str(r.author_id),
    authorName: str(r.author_name) && r.author_name !== '—' ? str(r.author_name) : null,
    mine: r.mine === true,
    hidden: r.state === 'hidden',
    canHide: r.can_hide === true,
    paws: Math.max(0, num(r.paws) ?? 0),
    pawed: r.pawed === true,
  };
}

export function parseShareList(raw: unknown): SharedItem[] | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const items = (raw as { items?: unknown }).items;
  if (!Array.isArray(items)) return null;
  return items.map(parseSharedItem).filter((x): x is SharedItem => !!x);
}

export function parseShareFeed(raw: unknown): ShareFeed | null {
  const items = parseShareList(raw);
  if (!items) return null;
  const unseen = num((raw as { unseen?: unknown }).unseen) ?? 0;
  return { items, unseen: Math.max(0, Math.min(99, Math.round(unseen))) };
}

/** Argumente für community_share_create. */
export function createArgs(draft: ShareDraft, target: { audience: ShareAudience; groupId: string | null },
  opts: { showDog: boolean; showPoints: boolean; note: string }) {
  const note = opts.note.trim().slice(0, SHARE_NOTE_MAX);
  const dog = opts.showDog ? (draft.dogName?.trim() || null) : null;
  let payload: Record<string, unknown>;
  if (draft.kind === 'badge') payload = { badge_id: draft.badgeId, tier: draft.tier, date: draft.date };
  else if (draft.kind === 'milestone') payload = { milestone_id: draft.milestoneId, count: draft.count, date: draft.date };
  else payload = { exam_id: draft.examId, show_points: draft.hasPoints && opts.showPoints };
  return {
    p_kind: draft.kind,
    p_payload: payload,
    p_audience: target.audience,
    p_group: target.audience === 'group' ? target.groupId : null,
    // Bei Prüfungen nimmt der Server den Namen aus dem Prüfungsbuch; hier
    // zählt nur, ob er gezeigt werden soll.
    p_dog_name: draft.kind === 'exam' ? (opts.showDog ? 'ja' : null) : dog,
    p_note: note || null,
  };
}

/** Schlüssel einer Karte, wie der Server ihn bildet (für «schon geteilt»). */
export function draftKey(draft: ShareDraft): string {
  if (draft.kind === 'badge') return `badge:${draft.badgeId}:${draft.tier}`;
  if (draft.kind === 'milestone') return `milestone:${draft.milestoneId}:${draft.count}`;
  return `exam:${draft.examId}`;
}

export function examShareKey(clientLocalId: string): string {
  return `exam:${clientLocalId}`;
}

/** Pfote lokal umschalten, bevor der Server antwortet. */
export function togglePaw(item: SharedItem, on: boolean): SharedItem {
  if (item.pawed === on) return item;
  return { ...item, pawed: on, paws: Math.max(0, item.paws + (on ? 1 : -1)) };
}

export function badgeText(count: number): string | null {
  if (count <= 0) return null;
  return count > 9 ? '9+' : String(count);
}

// ── Meilensteine (A3): rein aus vorhandenen Einträgen berechnet ─────────────

export type MilestoneId = 'trainings' | 'tracks' | 'anyvoYears';
export const MILESTONES: Record<MilestoneId, readonly number[]> = {
  trainings: [10, 25, 50, 100, 250, 500, 1000],
  tracks: [5, 10, 25, 50, 100, 250],
  anyvoYears: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
};
export function isMilestoneId(v: string): v is MilestoneId {
  return v === 'trainings' || v === 'tracks' || v === 'anyvoYears';
}

export interface Milestone { id: MilestoneId; count: number; date: string }

function nthDate(dates: readonly string[], n: number): string | null {
  if (dates.length < n) return null;
  return [...dates].sort()[n - 1] ?? null;
}

function highest(id: MilestoneId, value: number, dateFor: (n: number) => string | null): Milestone | null {
  const reached = MILESTONES[id].filter(n => n <= value);
  const count = reached[reached.length - 1];
  if (!count) return null;
  const date = dateFor(count);
  return date ? { id, count, date } : null;
}

/**
 * Höchster erreichter Meilenstein je Art. Trainings und Fährten zählen
 * Einträge (Fährten nur GPS-Fährten mit Länge), Jahre zählen ab der
 * Kontoeröffnung. Datum = Tag, an dem der Meilenstein erreicht wurde.
 */
export function computeMilestones(activities: readonly BadgeActivity[], accountCreatedAt: string | null,
  today: Date = new Date()): Milestone[] {
  const trainingDates = activities.map(a => a.date);
  const trackDates = activities.filter(a => a.trackMeters != null).map(a => a.date);
  const out: Milestone[] = [];
  const t = highest('trainings', trainingDates.length, n => nthDate(trainingDates, n));
  if (t) out.push(t);
  const f = highest('tracks', trackDates.length, n => nthDate(trackDates, n));
  if (f) out.push(f);
  const start = accountCreatedAt && DATE_RE.test(accountCreatedAt.slice(0, 10)) ? accountCreatedAt.slice(0, 10) : null;
  if (start) {
    const [y, m, d] = start.split('-').map(Number) as [number, number, number];
    const todayIso = today.toISOString().slice(0, 10);
    const anniversary = (n: number) => `${String(y + n).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    let years = 0;
    while (years < 10 && anniversary(years + 1) <= todayIso) years++;
    const a = highest('anyvoYears', years, n => anniversary(n));
    if (a) out.push(a);
  }
  return out;
}
