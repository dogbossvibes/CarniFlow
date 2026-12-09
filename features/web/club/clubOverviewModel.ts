import type { ClubExam } from '@/features/tracking-exchange/groups/examService';
import type { PlanEntry, TrainingPlan } from '@/features/tracking-exchange/groups/planService';

// Vereins-Übersicht im Browser (Mockup web-planer/mockup-vereins-uebersicht.png): reine Logik,
// ohne React und ohne Netz. Zeigt nur, was die bestehenden Gruppen-RPCs schon liefern.

export type AgendaKind = 'plan' | 'exam';
export type AgendaFilter = 'all' | AgendaKind;
export type AgendaStatus = 'draft' | 'published' | 'started' | 'entryOpen' | 'entryClosed';

export interface AgendaRow {
  kind: AgendaKind;
  id: string;
  /** Tag als YYYY-MM-DD (lokal). */
  day: string;
  /** Uhrzeit bei Trainingstagen, sonst null. */
  startsAtMs: number | null;
  title: string;
  place: string | null;
  status: AgendaStatus;
  /** Trainingstag: Zusagen der Hundeführer:innen; Prüfung: Starts. null = unbekannt. */
  count: number | null;
}

export const localDay = (ms: number): string => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** Zusagen eines Trainingstags: verschiedene Hundeführer:innen mit «ja». */
export function planYesCount(entries: readonly Pick<PlanEntry, 'handlerUserId' | 'handlerResponse'>[]): number {
  return new Set(entries.filter(e => e.handlerResponse === 'yes').map(e => e.handlerUserId)).size;
}

/**
 * Anstehende Termine (heute und später), Trainingstage und Prüfungen gemischt nach Datum.
 * Abgesagte, abgeschlossene und vergangene Termine fehlen.
 */
export function buildAgenda(input: {
  plans: readonly TrainingPlan[];
  exams: readonly ClubExam[];
  today: string;
  nowMs: number;
  yesByPlan?: ReadonlyMap<string, number>;
}): AgendaRow[] {
  const rows: AgendaRow[] = [];
  for (const p of input.plans) {
    if (p.status !== 'draft' && p.status !== 'published' && p.status !== 'started') continue;
    // Laufende Trainingstage bleiben bis 6 h nach Beginn sichtbar.
    if (p.startsAtMs < input.nowMs - 6 * 3600_000) continue;
    rows.push({
      kind: 'plan', id: p.planId, day: localDay(p.startsAtMs), startsAtMs: p.startsAtMs, title: p.title,
      place: p.meetingPoint, status: p.status, count: input.yesByPlan?.get(p.planId) ?? null,
    });
  }
  for (const e of input.exams) {
    if (e.status !== 'draft' && e.status !== 'published') continue;
    if (e.examDate < input.today) continue;
    const entryOpen = e.status === 'published' && (!e.entryDeadline || e.entryDeadline >= input.today);
    rows.push({
      kind: 'exam', id: e.examId, day: e.examDate, startsAtMs: null, title: e.title, place: e.location,
      status: e.status === 'draft' ? 'draft' : entryOpen ? 'entryOpen' : 'entryClosed', count: e.startersCount,
    });
  }
  return rows.sort((a, b) => a.day.localeCompare(b.day) || (a.startsAtMs ?? 0) - (b.startsAtMs ?? 0) || a.id.localeCompare(b.id));
}

export const filterAgenda = (rows: readonly AgendaRow[], f: AgendaFilter) => (f === 'all' ? [...rows] : rows.filter(r => r.kind === f));

/** Erster veröffentlichter bzw. laufender Termin der Art (Kennzahlen oben). */
export function nextOf(rows: readonly AgendaRow[], kind: AgendaKind): AgendaRow | null {
  return rows.find(r => r.kind === kind && r.status !== 'draft') ?? null;
}

/** Nächster Meldeschluss einer offenen Prüfung. */
export function nextDeadline(exams: readonly ClubExam[], today: string): { examId: string; title: string; deadline: string } | null {
  const open = exams
    .filter(e => e.status === 'published' && e.entryDeadline && e.entryDeadline >= today && e.examDate >= today)
    .sort((a, b) => a.entryDeadline!.localeCompare(b.entryDeadline!));
  const e = open[0];
  return e ? { examId: e.examId, title: e.title, deadline: e.entryDeadline! } : null;
}

export type TodoKind = 'requests' | 'draft' | 'deadline';
export interface TodoItem { kind: TodoKind; key: string; targetId: string | null; title: string; day: string | null; count: number | null; agendaKind: AgendaKind | null }

/**
 * «Zu erledigen»: offene Beitrittsanfragen, unveröffentlichte Entwürfe und ein bald ablaufender
 * Meldeschluss (≤ 14 Tage). Nur Hinweise; ob etwas erlaubt ist, entscheidet der Server.
 */
export function buildTodos(input: { requestCount: number; agenda: readonly AgendaRow[]; deadline: { examId: string; title: string; deadline: string } | null; today: string }): TodoItem[] {
  const out: TodoItem[] = [];
  if (input.requestCount > 0) out.push({ kind: 'requests', key: 'requests', targetId: null, title: '', day: null, count: input.requestCount, agendaKind: null });
  if (input.deadline && daysBetween(input.today, input.deadline.deadline) <= 14) {
    out.push({ kind: 'deadline', key: `deadline-${input.deadline.examId}`, targetId: input.deadline.examId, title: input.deadline.title, day: input.deadline.deadline, count: null, agendaKind: 'exam' });
  }
  for (const r of input.agenda) {
    if (r.status === 'draft') out.push({ kind: 'draft', key: `draft-${r.kind}-${r.id}`, targetId: r.id, title: r.title, day: r.day, count: null, agendaKind: r.kind });
  }
  return out.slice(0, 6);
}

/** Tage von a bis b (YYYY-MM-DD); negativ = b liegt vor a. */
export function daysBetween(a: string, b: string): number {
  const ua = Date.UTC(+a.slice(0, 4), +a.slice(5, 7) - 1, +a.slice(8, 10));
  const ub = Date.UTC(+b.slice(0, 4), +b.slice(5, 7) - 1, +b.slice(8, 10));
  return Math.round((ub - ua) / 86400_000);
}
