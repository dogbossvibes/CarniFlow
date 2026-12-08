import type { AttendanceStatus } from './model';

// Trainer Hub im Browser: Übersicht und Kurs-Tabelle (RPCs aus 20261217120000_trainer_web_reminders.sql).

const obj = (v: unknown): Record<string, unknown> | null => (v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : null);
const str = (v: unknown) => (typeof v === 'string' ? v : '');
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : Number.isFinite(Number(v)) && v !== null && v !== '' ? Number(v) : 0);
const arr = (v: unknown) => (Array.isArray(v) ? v : []);

export interface WebAnnouncement { title: string; createdAt: string; groups: number; groupTitle: string; readCount: number; readerTotal: number }
export interface WebPoll { question: string; createdAt: string; closesAt: string | null; anonymous: boolean; groups: number; groupTitle: string; votes: number; people: number }
export interface WebOverview { announcements: WebAnnouncement[]; polls: WebPoll[] }

export function parseWebOverview(raw: unknown): WebOverview {
  const r = obj(raw);
  if (!r) throw new Error('OVERVIEW_INVALID');
  return {
    announcements: arr(r.announcements).map(obj).filter((x): x is Record<string, unknown> => !!x).map(a => ({
      title: str(a.title), createdAt: str(a.created_at), groups: num(a.groups), groupTitle: str(a.group_title),
      readCount: num(a.read_count), readerTotal: num(a.reader_total),
    })),
    polls: arr(r.polls).map(obj).filter((x): x is Record<string, unknown> => !!x).map(p => ({
      question: str(p.question), createdAt: str(p.created_at), closesAt: typeof p.closes_at === 'string' ? p.closes_at : null,
      anonymous: p.anonymous === true, groups: num(p.groups), groupTitle: str(p.group_title), votes: num(p.votes), people: num(p.people),
    })),
  };
}

export type MarkStatus = Exclude<AttendanceStatus, 'open'>;
export interface CoursePlan { planId: string; title: string; startsAt: string; status: string; reminderMinutes: number | null }
export interface CoursePerson { userId: string; name: string; marks: Record<string, MarkStatus> }
export interface CourseMatrix {
  groupId: string; groupTitle: string; minPresent: number | null; nowMs: number;
  plans: CoursePlan[]; people: CoursePerson[];
}

const MARKS: readonly MarkStatus[] = ['present', 'excused', 'absent'];

/** null = kein Zugriff (Server gibt dann null zurück). */
export function parseCourseMatrix(raw: unknown): CourseMatrix | null {
  const r = obj(raw);
  if (!r) return null;
  const now = Date.parse(str(r.now));
  return {
    groupId: str(r.group_id), groupTitle: str(r.group_title),
    minPresent: typeof r.min_present === 'number' ? r.min_present : null,
    nowMs: Number.isFinite(now) ? now : Date.now(),
    plans: arr(r.plans).map(obj).filter((x): x is Record<string, unknown> => !!x).map(p => ({
      planId: str(p.plan_id), title: str(p.title), startsAt: str(p.starts_at), status: str(p.status),
      reminderMinutes: typeof p.reminder_minutes === 'number' ? p.reminder_minutes : null,
    })),
    people: arr(r.people).map(obj).filter((x): x is Record<string, unknown> => !!x).map(p => {
      const marks: Record<string, MarkStatus> = {};
      for (const [k, v] of Object.entries(obj(p.marks) ?? {})) if ((MARKS as readonly unknown[]).includes(v)) marks[k] = v as MarkStatus;
      return { userId: str(p.user_id), name: str(p.name) || '—', marks };
    }),
  };
}

/** Klick-Reihenfolge in der Tabelle: leer → ✓ → E → – → leer. */
export function nextMark(current: MarkStatus | undefined): AttendanceStatus {
  if (!current) return 'present';
  if (current === 'present') return 'excused';
  if (current === 'excused') return 'absent';
  return 'open';
}

export function setMark(m: CourseMatrix, userId: string, planId: string, status: AttendanceStatus): CourseMatrix {
  return {
    ...m,
    people: m.people.map(p => {
      if (p.userId !== userId) return p;
      const marks = { ...p.marks };
      if (status === 'open') delete marks[planId]; else marks[planId] = status;
      return { ...p, marks };
    }),
  };
}

/** Durchgeführt = Termin hat schon begonnen. */
export function heldPlans(m: CourseMatrix): CoursePlan[] {
  return m.plans.filter(p => { const t = Date.parse(p.startsAt); return Number.isFinite(t) && t <= m.nowMs; });
}

export function presentCount(m: CourseMatrix, person: CoursePerson): number {
  return heldPlans(m).filter(p => person.marks[p.planId] === 'present').length;
}

export function quotaSummary(m: CourseMatrix): { reached: number; open: number } {
  if (m.minPresent == null) return { reached: 0, open: m.people.length };
  const reached = m.people.filter(p => presentCount(m, p) >= (m.minPresent ?? 0)).length;
  return { reached, open: m.people.length - reached };
}

/** Ruhezeit 21–7 Uhr (Europe/Zurich), wie der Server (20261216120000_notify_quiet_hours.sql). */
export function zurichHour(nowMs: number): number {
  const parts = new Intl.DateTimeFormat('de-CH', { timeZone: 'Europe/Zurich', hour: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(nowMs));
  return Number(parts.find(p => p.type === 'hour')?.value ?? new Date(nowMs).getHours());
}
export const isQuietHour = (nowMs: number) => { const h = zurichHour(nowMs); return h >= 21 || h < 7; };
