import { BADGES } from '@/features/badges/model';
import { nameKey } from '@/features/badges/i18n';
import { examDisplayName, examTypeByKey } from '@/features/exam-book/catalog';
import type { SharedItem, SharePayload, ShareKind } from './shareModel';

// Texte einer geteilten Karte – rein, die Übersetzungsfunktionen kommen von aussen.

type T = (key: string, opts?: Record<string, unknown>) => string;
type IconName = string;
const ROMAN = ['', 'I', 'II', 'III'] as const;

export function shareIcon(kind: ShareKind, payload: SharePayload): IconName {
  if (kind === 'badge') return BADGES.find(b => b.id === payload.badgeId)?.icon ?? 'ribbon-outline';
  if (kind === 'exam') return 'trophy-outline';
  if (payload.milestoneId === 'tracks') return 'footsteps-outline';
  if (payload.milestoneId === 'anyvoYears') return 'calendar-outline';
  return 'flag-outline';
}

function examName(p: SharePayload): string {
  if (p.examType && examTypeByKey(p.examType)) return examDisplayName(p.examType, p.examLevel ?? null, p.examLabel ?? null);
  return [p.examLabel ?? p.examType ?? '', p.examLevel ?? ''].filter(Boolean).join(' ');
}

/** Kurzer Titel des Erfolgs, z. B. «Dranbleiben II», «IGP-FH 1 bestanden», «50. Training». */
export function shareWhat(t: T, tBadge: T, kind: ShareKind, p: SharePayload): string {
  if (kind === 'badge') return t('cardBadge', { name: tBadge(nameKey(p.badgeId ?? 'streakWeeks')), tier: ROMAN[p.tier ?? 1] });
  if (kind === 'exam') return t('cardExamPassed', { exam: examName(p) });
  const count = p.count ?? 0;
  if (p.milestoneId === 'anyvoYears') return count === 1 ? t('milestone.anyvoYears.one') : t('milestone.anyvoYears.other', { count });
  return t(`milestone.${p.milestoneId ?? 'trainings'}`, { count });
}

/** Zweite Zeile: Punkte (nur wenn geteilt), Hund, Datum. */
export function shareDetails(t: T, item: Pick<SharedItem, 'kind' | 'payload' | 'dogName'>, date: string | null): string {
  const parts: string[] = [];
  const p = item.payload;
  if (item.kind === 'exam' && p.points != null && p.maxPoints != null) {
    parts.push(t('cardPoints', { points: p.points, max: p.maxPoints }) + (p.rating ? ` · ${p.rating}` : ''));
  } else if (item.kind === 'exam' && p.rating) {
    parts.push(p.rating);
  }
  if (item.dogName) parts.push(item.dogName);
  if (date) parts.push(date);
  return parts.join(' · ');
}

/** «Sichtbar: …» im Teilen-Dialog. */
export function visibleSummary(t: T, kind: ShareKind, opts: { dog: string | null; points: boolean; note: boolean }): string {
  const parts = [kind === 'badge' ? t('visibleBadge') : kind === 'milestone' ? t('visibleMilestone')
    : opts.points ? t('visibleExamPoints') : t('visibleExam')];
  if (opts.dog) parts.push(t('visibleDog', { dog: opts.dog }));
  if (opts.note) parts.push(t('visibleNote'));
  return t('visibleInfo', { what: parts.join(', ') });
}
