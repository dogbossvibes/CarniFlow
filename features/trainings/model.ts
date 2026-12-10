// Termine ausgeben und «Meine Trainings» — reine Logik, kein React, kein Netz.
// Server: supabase/migrations/20261218120000_plan_signups.sql
// (plan_batch_create, plan_signup_get, plan_signup_set, plan_signup_batch_join, my_trainings).

import type { ReminderMinutes } from '@/features/training-groups/plans/reminder';

export type SignupStatus = 'in' | 'wait' | 'out';
export type Teilnahme = 'zugesagt' | 'warteliste' | 'abgesagt';

export interface SignupPerson { userId: string; name: string; status: SignupStatus }

export interface SignupState {
  open: boolean;
  seats: number | null;
  closesAtMs: number | null;
  closed: boolean;
  inCount: number;
  waitCount: number;
  myStatus: SignupStatus | null;
  myWaitPos: number | null;
  /** Nur für Leitung/Trainer:innen, sonst null. */
  people: SignupPerson[] | null;
}

export interface MyPlan {
  kind: 'plan';
  planId: string;
  groupId: string;
  groupTitle: string;
  title: string;
  startsAtMs: number;
  durationMinutes: number | null;
  meetingPoint: string | null;
  batchId: string | null;
  isLead: boolean;
  /** Zu-/Absage aus der Startliste (bestehende Trainingstage). */
  response: 'yes' | 'no' | 'open' | null;
  signup: SignupState;
}

export interface FixedPoll {
  kind: 'poll';
  umfrageId: string;
  title: string;
  trainerName: string | null;
  startsAtMs: number;
  endsAtMs: number | null;
  place: string | null;
  teilnahme: Teilnahme | null;
}

export interface OpenPoll {
  umfrageId: string;
  title: string;
  trainerName: string | null;
  answerUntilMs: number | null;
  answered: boolean;
}

export type TrainingItem = MyPlan | FixedPoll;

export interface MyTrainings { items: TrainingItem[]; openPolls: OpenPoll[] }

const str = (v: unknown): string | null => (typeof v === 'string' && v.length > 0 ? v : null);
const count = (v: unknown): number => {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
};
const posInt = (v: unknown): number | null => {
  if (v === null || v === undefined) return null;
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : null;
};
const ms = (v: unknown): number | null => {
  if (typeof v !== 'string') return null;
  const t = Date.parse(v);
  return Number.isFinite(t) ? t : null;
};
const rec = (v: unknown): Record<string, unknown> | null =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
const status = (v: unknown): SignupStatus | null => (v === 'in' || v === 'wait' || v === 'out' ? v : null);

export function parseSignupState(raw: unknown): SignupState {
  const r = rec(raw) ?? {};
  const people = Array.isArray(r.people)
    ? r.people.flatMap((p): SignupPerson[] => {
      const x = rec(p); const userId = str(x?.user_id); const st = status(x?.status);
      return x && userId && st ? [{ userId, name: str(x.name) ?? '', status: st }] : [];
    })
    : null;
  return {
    open: r.open === true,
    seats: posInt(r.seats),
    closesAtMs: ms(r.closes_at),
    closed: r.closed === true,
    inCount: count(r.in_count),
    waitCount: count(r.wait_count),
    myStatus: status(r.my_status),
    myWaitPos: posInt(r.my_wait_pos),
    people,
  };
}

export function parseMyTrainings(raw: unknown): MyTrainings {
  const r = rec(raw) ?? {};
  const items: TrainingItem[] = [];
  for (const p of Array.isArray(r.plans) ? r.plans : []) {
    const x = rec(p); if (!x) continue;
    const planId = str(x.plan_id); const groupId = str(x.group_id); const startsAtMs = ms(x.starts_at);
    if (!planId || !groupId || startsAtMs === null) continue;
    const resp = x.response;
    items.push({
      kind: 'plan', planId, groupId, groupTitle: str(x.group_title) ?? '', title: str(x.title) ?? '', startsAtMs,
      durationMinutes: posInt(x.duration_minutes), meetingPoint: str(x.meeting_point), batchId: str(x.batch_id),
      isLead: x.is_lead === true,
      response: resp === 'yes' || resp === 'no' || resp === 'open' ? resp : null,
      signup: parseSignupState(x.signup),
    });
  }
  for (const p of Array.isArray(r.fixed_polls) ? r.fixed_polls : []) {
    const x = rec(p); if (!x) continue;
    const umfrageId = str(x.umfrage_id); const startsAtMs = ms(x.starts_at);
    if (!umfrageId || startsAtMs === null) continue;
    const tn = x.teilnahme;
    items.push({
      kind: 'poll', umfrageId, title: str(x.title) ?? '', trainerName: str(x.trainer_name), startsAtMs,
      endsAtMs: ms(x.ends_at), place: str(x.place),
      teilnahme: tn === 'zugesagt' || tn === 'warteliste' || tn === 'abgesagt' ? tn : null,
    });
  }
  items.sort((a, b) => a.startsAtMs - b.startsAtMs);
  const openPolls: OpenPoll[] = [];
  for (const p of Array.isArray(r.open_polls) ? r.open_polls : []) {
    const x = rec(p); if (!x) continue;
    const umfrageId = str(x.umfrage_id); if (!umfrageId) continue;
    openPolls.push({ umfrageId, title: str(x.title) ?? '', trainerName: str(x.trainer_name), answerUntilMs: ms(x.answer_until), answered: x.answered === true });
  }
  return { items, openPolls };
}

/** Bin ich bei diesem Training dabei? Für die Kachel «Nächstes Training». */
export function isGoing(item: TrainingItem): boolean {
  if (item.kind === 'poll') return item.teilnahme === 'zugesagt';
  if (item.isLead) return true;
  if (item.signup.open) return item.signup.myStatus === 'in';
  return item.response !== 'no';
}

/** Nächstes Training, an dem ich teilnehme (läuft noch oder kommt). */
export function nextTraining(items: readonly TrainingItem[], nowMs: number): TrainingItem | null {
  return items.find(i => isGoing(i) && endMs(i) > nowMs) ?? null;
}

/** Ende eines Trainings; ohne Dauer zählt 2 Stunden. */
export function endMs(item: TrainingItem): number {
  if (item.kind === 'poll') return item.endsAtMs ?? item.startsAtMs + 2 * 3600_000;
  return item.startsAtMs + (item.durationMinutes ?? 120) * 60_000;
}

/** Ganze Kalendertage bis zum Start (lokal). 0 = heute. */
export function daysUntil(startsAtMs: number, nowMs: number): number {
  const a = new Date(nowMs); a.setHours(0, 0, 0, 0);
  const b = new Date(startsAtMs); b.setHours(0, 0, 0, 0);
  return Math.round((b.getTime() - a.getTime()) / 86_400_000);
}

/** Nach Monat gruppieren (Schlüssel JJJJ-MM, lokale Zeit), Reihenfolge bleibt. */
export function groupByMonth<T extends { startsAtMs: number }>(items: readonly T[]): { key: string; firstMs: number; items: T[] }[] {
  const out: { key: string; firstMs: number; items: T[] }[] = [];
  for (const it of items) {
    const d = new Date(it.startsAtMs);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    const last = out[out.length - 1];
    if (last && last.key === key) last.items.push(it);
    else out.push({ key, firstMs: it.startsAtMs, items: [it] });
  }
  return out;
}

export type SignupAction = 'join' | 'waitlist' | 'leave' | 'closed' | 'none';

/** Welcher Knopf passt? Leitung/Trainer:innen melden sich nie an. */
export function signupAction(plan: Pick<MyPlan, 'isLead' | 'signup'>): SignupAction {
  const s = plan.signup;
  if (!s.open || plan.isLead) return 'none';
  if (s.myStatus === 'in' || s.myStatus === 'wait') return 'leave';
  if (s.closed) return 'closed';
  return s.seats !== null && s.inCount >= s.seats ? 'waitlist' : 'join';
}

export function freeSeats(s: Pick<SignupState, 'seats' | 'inCount'>): number | null {
  return s.seats === null ? null : Math.max(0, s.seats - s.inCount);
}

/** Lokaler Stand nach An-/Abmelden, bis der Server neu geladen ist. */
export function applySignup(plan: MyPlan, next: SignupStatus): MyPlan {
  const s = plan.signup;
  const was = s.myStatus;
  let inCount = s.inCount - (was === 'in' ? 1 : 0) + (next === 'in' ? 1 : 0);
  let waitCount = s.waitCount - (was === 'wait' ? 1 : 0) + (next === 'wait' ? 1 : 0);
  // Wer abspringt, macht Platz: die erste Person der Warteliste rückt nach.
  if (was === 'in' && next === 'out' && waitCount > 0 && (s.seats === null || inCount < s.seats)) { inCount += 1; waitCount -= 1; }
  return { ...plan, signup: { ...s, myStatus: next, inCount, waitCount, myWaitPos: next === 'wait' ? waitCount : null } };
}

/** Termine eines Ausgabe-Pakets (Benachrichtigung «Neue Trainingstermine»). */
export function batchPlans(items: readonly TrainingItem[], batchId: string): MyPlan[] {
  return items.filter((i): i is MyPlan => i.kind === 'plan' && i.batchId === batchId);
}

/** Wie viele Termine kann ich mit «Bei allen freien Terminen anmelden» noch buchen? */
export function joinableCount(plans: readonly MyPlan[]): number {
  return plans.filter(p => signupAction(p) === 'join').length;
}

// ── Termine ausgeben (Trainerin) ────────────────────────────────────────────

/** Länge in Minuten (Server: 15 bis 720), null = kein Ende. Ergibt sich aus Von und Bis im Termin-Blatt. */
export type DurationMinutes = number | null;
export const CLOSE_OPTIONS = [null, 60, 720, 1440, 2880] as const;
export type CloseMinutes = typeof CLOSE_OPTIONS[number];
export const SEAT_MAX = 200;
export const DATES_MAX = 20;

export interface BatchForm {
  groupIds: string[];
  title: string;
  startsAtMs: number[];
  durationMinutes: DurationMinutes;
  meetingPoint: string;
  signup: boolean;
  seats: number | null;
  closeMinutes: CloseMinutes;
  reminderMinutes: ReminderMinutes;
}

export type BatchProblem = 'needGroup' | 'needTitle' | 'needDate' | 'pastDate' | 'tooMany' | 'seats';

export function validateBatch(f: BatchForm, nowMs: number): BatchProblem | null {
  if (f.groupIds.length === 0) return 'needGroup';
  if (f.title.trim().length === 0) return 'needTitle';
  if (f.startsAtMs.length === 0) return 'needDate';
  if (f.startsAtMs.length > DATES_MAX) return 'tooMany';
  if (f.startsAtMs.some(t => t <= nowMs)) return 'pastDate';
  if (f.signup && f.seats !== null && (f.seats < 1 || f.seats > SEAT_MAX)) return 'seats';
  return null;
}

export function batchRequest(f: BatchForm): Record<string, unknown> {
  return {
    groupIds: f.groupIds,
    title: f.title.trim().slice(0, 80),
    startsAtMs: [...new Set(f.startsAtMs)].sort((a, b) => a - b),
    durationMinutes: f.durationMinutes,
    meetingPoint: f.meetingPoint.trim().slice(0, 120) || null,
    signup: f.signup,
    seats: f.signup ? f.seats : null,
    closeMinutes: f.signup ? f.closeMinutes : null,
    reminderMinutes: f.reminderMinutes,
  };
}

/** Termin hinzufügen: sortiert, ohne Doppelte, höchstens DATES_MAX. */
export function addDates(list: readonly number[], more: readonly number[]): number[] {
  return [...new Set([...list, ...more])].sort((a, b) => a - b).slice(0, DATES_MAX);
}

export type BatchError = 'invalid' | 'no_access' | 'limit' | 'active' | 'club' | 'failed';

export function parseBatchResult(raw: unknown): { batchId: string; plans: number; notified: number } | { error: BatchError } {
  const r = rec(raw);
  if (!r) return { error: 'failed' };
  const e = r.error;
  if (e === 'invalid' || e === 'no_access' || e === 'limit') return { error: e };
  const batchId = str(r.batch_id);
  if (!batchId) return { error: 'failed' };
  return { batchId, plans: count(r.plans), notified: count(r.notified) };
}
