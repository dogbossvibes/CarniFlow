import { examDisplayName, examTypeByKey } from '@/features/exam-book/catalog';
import type { PlanStatus as LocalPlanStatus } from '@/features/exam-plan/model';
import {
  CLUB_HELPER_ROLES, type ClubEntryState, type ClubExam, type ClubExamDetail, type ClubExamInput, type ClubExamKind,
  type ClubExamStatus, type ClubHelperRole,
} from '@/features/tracking-exchange/groups/examService';

// Reine Anzeige- und Ablauflogik der Vereinsprüfung (Prüfungsplaner Teil 2). Kein React, kein Netz.
// Die Rechte prüft der Server; hier wird nur entschieden, was angeboten wird.

export const canEditExam = (s: ClubExamStatus) => s === 'draft' || s === 'published';
export const canEnter = (s: ClubExamStatus) => s === 'published';

/** Kommende zuerst (nächste oben), danach vergangene/abgeschlossene (neueste oben). */
export function sortExams<T extends Pick<ClubExam, 'examDate' | 'status' | 'examId'>>(list: readonly T[], today: string): T[] {
  const upcoming = (e: T) => e.examDate >= today && canEditExam(e.status);
  return [...list].sort((a, b) => {
    const ua = upcoming(a), ub = upcoming(b);
    if (ua !== ub) return ua ? -1 : 1;
    return (ua ? a.examDate.localeCompare(b.examDate) : b.examDate.localeCompare(a.examDate)) || a.examId.localeCompare(b.examId);
  });
}

/** Anzeigename einer Prüfungsart mit Stufe, z. B. «IGP 2»; «other» übersetzt die Ansicht. */
export function kindLabel(kind: ClubExamKind, level: string | null, otherLabel: string): string {
  if (kind === 'other') return level ? `${otherLabel} ${level}` : otherLabel;
  return examDisplayName(kind, level);
}
export const levelsFor = (kind: ClubExamKind) => examTypeByKey(kind)?.levels ?? [];

/** Stand im Verein → Stand der geplanten Prüfung im Prüfungsbuch. */
export function localStatus(state: ClubEntryState): LocalPlanStatus {
  return state === 'interest' ? 'planned' : state;
}

export function myEntry(exam: Pick<ClubExamDetail, 'entries'>, userId: string | null) {
  return userId ? exam.entries.filter(e => e.handlerUserId === userId) : [];
}

export function helperSummary(exam: Pick<ClubExamDetail, 'helpers' | 'helpersNeeded'>, userId: string | null) {
  return CLUB_HELPER_ROLES
    .map(role => {
      const list = exam.helpers.filter(h => h.role === role);
      return { role, need: exam.helpersNeeded[role] ?? 0, names: list.map(h => h.name), mine: list.find(h => h.userId === userId) ?? null };
    })
    .filter(r => r.need > 0 || r.names.length > 0);
}

export const isFull = (exam: Pick<ClubExam, 'maxStarters' | 'startersCount'>) =>
  exam.startersCount >= (exam.maxStarters ?? 60);

export type ExamFormIssue = 'title' | 'date' | 'kinds' | 'deadline' | 'url' | 'max';

export function validateExamInput(input: ClubExamInput): ExamFormIssue | null {
  if (!input.title.trim() || input.title.trim().length > 80) return 'title';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.examDate)) return 'date';
  if (!input.examKinds.length) return 'kinds';
  if (input.entryDeadline && input.entryDeadline > input.examDate) return 'deadline';
  const url = input.officialUrl?.trim();
  if (url && (url.length < 12 || url.length > 500 || !/^https:\/\/[^/?#\s]+\.\S+$/.test(url))) return 'url';
  if (input.maxStarters != null && (!Number.isInteger(input.maxStarters) || input.maxStarters < 1 || input.maxStarters > 60)) return 'max';
  return null;
}

export const ROLE_ICON: Record<ClubHelperRole, string> = { layer: 'footsteps-outline', decoy: 'shield-outline', setup: 'construct-outline', catering: 'cafe-outline' };
