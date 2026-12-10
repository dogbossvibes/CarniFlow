import type { HubEntry } from './clubHubModel';

// Anleitung für Vereine (Mockup vereins-anleitung/mockup-1.png + mockup-2.png).
// Reine Logik: welche Schritte gibt es und welche sind schon erledigt.
// «Erledigt» kommt nur aus Daten, die der Vereinshub ohnehin lädt. Nichts wird gespeichert.

export type GuideAudience = 'lead' | 'member';

export type LeadStepId = 'abo' | 'invite' | 'helpers' | 'days' | 'exam' | 'computer' | 'manage';
export type MemberStepId = 'join' | 'active' | 'days' | 'chat' | 'exams';
export type GuideStepId = LeadStepId | MemberStepId;

export const LEAD_STEPS: readonly LeadStepId[] = ['abo', 'invite', 'helpers', 'days', 'exam', 'computer', 'manage'];
export const MEMBER_STEPS: readonly MemberStepId[] = ['join', 'active', 'days', 'chat', 'exams'];

/** Schritte der Leitung, die einen Haken bekommen können (Rest ist zum Nachlesen). */
export const LEAD_CHECKABLE: readonly LeadStepId[] = ['abo', 'invite', 'helpers', 'days', 'exam'];

export interface GuideFacts {
  entry: HubEntry | null;
  hasPlan: boolean;
  hasExam: boolean;
}

/** Erledigte Schritte der Leitung. Ohne freigeschalteten Verein ist nichts erledigt. */
export function leadDone(f: GuideFacts): Set<LeadStepId> {
  const done = new Set<LeadStepId>();
  const e = f.entry;
  if (!e?.club) return done;
  done.add('abo');
  if (e.memberCount > 1) done.add('invite');
  if (typeof e.organizerCount === 'number' && e.organizerCount > 0) done.add('helpers');
  if (f.hasPlan) done.add('days');
  if (f.hasExam) done.add('exam');
  return done;
}

export function leadProgress(f: GuideFacts): { done: number; total: number } {
  return { done: leadDone(f).size, total: LEAD_CHECKABLE.length };
}

/** Mitglied: «beitreten» ist erledigt, sobald das Konto in einer Vereinsgruppe ist. */
export function memberDone(f: GuideFacts): Set<MemberStepId> {
  return f.entry ? new Set<MemberStepId>(['join']) : new Set<MemberStepId>();
}

/** Start-Ansicht: Mitglieder ohne Rolle sehen ihren Teil, alle anderen den der Leitung. */
export function defaultAudience(entry: HubEntry | null): GuideAudience {
  return entry && entry.role === 'member' ? 'member' : 'lead';
}

/** Im Vereinshub: grosse Karte, solange die Leitung noch Startschritte offen hat; sonst nur ein Link. */
export function showGuideCard(f: GuideFacts): boolean {
  if (!f.entry?.club || f.entry.role === 'member') return false;
  const p = leadProgress(f);
  return p.done < p.total;
}
