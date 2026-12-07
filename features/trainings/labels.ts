import { freeSeats, type TrainingItem } from './model';
import type { TrainingsKey } from './i18n';

type T = (key: TrainingsKey, opts?: Record<string, unknown>) => string;
export type Tone = 'ok' | 'warn' | 'muted';

/** Kurzer Status für eine Zeile in «Meine Trainings». */
export function statusLine(item: TrainingItem, t: T): { text: string; tone: Tone } | null {
  if (item.kind === 'poll') {
    if (item.teilnahme === 'zugesagt') return { text: t('statusGoing'), tone: 'ok' };
    if (item.teilnahme === 'warteliste') return { text: t('statusWaitNoPos'), tone: 'warn' };
    if (item.teilnahme === 'abgesagt') return { text: t('statusDeclined'), tone: 'muted' };
    return { text: t('fromPoll'), tone: 'muted' };
  }
  const s = item.signup;
  if (item.isLead) {
    return s.open ? { text: t('leadCounts', { in: s.inCount, wait: s.waitCount }), tone: 'muted' } : { text: t('youLead'), tone: 'muted' };
  }
  if (!s.open) return item.response === 'no' ? { text: t('statusDeclined'), tone: 'muted' } : null;
  if (s.myStatus === 'in') return { text: t('statusIn'), tone: 'ok' };
  if (s.myStatus === 'wait') return { text: s.myWaitPos ? t('statusWait', { pos: s.myWaitPos }) : t('statusWaitNoPos'), tone: 'warn' };
  if (s.closed) return { text: t('statusClosed'), tone: 'muted' };
  return { text: seatsText(item.signup, t), tone: 'muted' };
}

export function seatsText(s: { seats: number | null; inCount: number }, t: T): string {
  const free = freeSeats(s);
  if (s.seats === null || free === null) return t('noLimit', { count: s.inCount });
  return free === 0 ? t('full', { seats: s.seats }) : t('freeSeats', { count: free, seats: s.seats });
}

export function whenText(startsAtMs: number, nowMs: number, days: number, t: T): string {
  if (startsAtMs <= nowMs) return t('running');
  if (days <= 0) return t('today');
  if (days === 1) return t('tomorrow');
  return t('inDays', { count: days });
}
