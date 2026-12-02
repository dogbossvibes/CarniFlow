import * as Crypto from 'expo-crypto';
import { GroupApiError, type createGroupRpcClient } from './groupRpc';
import { id, number, record, text, values } from './groupModels';

// Prüfungsplaner Teil 2: Vereinsprüfung planen, «Ich starte», Helfer:innen.
// Server: supabase/migrations/20261201120000_training_group_exams.sql (training_group_exam_v1).
// Die offizielle Anmeldung bleibt bei TKGS bzw. dem Verband; hier steht nur der Link.
// Antworten werden streng geprüft; unbekannte Felder werden ignoriert (neuere Server).
type Client = ReturnType<typeof createGroupRpcClient>;

export const CLUB_EXAM_KINDS = ['igp', 'ifh', 'fh', 'bh', 'obedience', 'rally', 'agility', 'mondioring', 'other'] as const;
export type ClubExamKind = typeof CLUB_EXAM_KINDS[number];
export const CLUB_EXAM_STATUSES = ['draft', 'published', 'done', 'cancelled'] as const;
export type ClubExamStatus = typeof CLUB_EXAM_STATUSES[number];
export const CLUB_ENTRY_STATES = ['interest', 'registered', 'confirmed'] as const;
export type ClubEntryState = typeof CLUB_ENTRY_STATES[number];
export const CLUB_HELPER_ROLES = ['layer', 'decoy', 'setup', 'catering'] as const;
export type ClubHelperRole = typeof CLUB_HELPER_ROLES[number];
export const CLUB_EXAM_MAX_STARTERS = 60;

export interface ClubExamDog { dogId: string; name: string; breed: string | null }
export interface ClubExamEntry {
  entryId: string; handlerUserId: string; handlerName: string | null;   // null = ehemaliges Mitglied
  /** Nur, solange der Hund dem Mitglied gehört und es Mitglied ist (Server prüft). */
  dog: ClubExamDog | null;
  examType: ClubExamKind; examLevel: string | null; state: ClubEntryState; updatedAtMs: number;
}
export interface ClubExamHelper { helperId: string; userId: string; role: ClubHelperRole; name: string | null }
export interface ClubExam {
  examId: string; groupId: string; createdByUserId: string | null; title: string;
  examDate: string; location: string | null; examKinds: ClubExamKind[]; judge: string | null;
  entryDeadline: string | null; maxStarters: number | null; officialUrl: string | null; practice: boolean;
  notes: string | null; helpersNeeded: Partial<Record<ClubHelperRole, number>>; status: ClubExamStatus;
  startersCount: number; createdAtMs: number; updatedAtMs: number;
}
export interface ClubExamDetail extends ClubExam { entries: ClubExamEntry[]; helpers: ClubExamHelper[] }

const bad = (): never => { throw new GroupApiError('GROUP_INVALID_RESPONSE'); };
const nullable = <T>(v: unknown, parse: (x: unknown) => T): T | null => (v === null || v === undefined ? null : parse(v));
const oneOf = <T extends string>(v: unknown, list: readonly T[]): T => ((list as readonly string[]).includes(v as string) ? v as T : bad());
const bool = (v: unknown): boolean => (typeof v === 'boolean' ? v : bad());
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const date = (v: unknown): string => { const s = text(v, 10); return DATE.test(s) ? s : bad(); };
const https = (v: unknown): string => { const s = text(v, 500); return /^https:\/\/[^/?#\s]+\.\S+$/.test(s) ? s : bad(); };

export function parseExam(value: unknown): ClubExam {
  const r = record(value);
  const kinds = values(r.examKinds, k => oneOf(k, CLUB_EXAM_KINDS), CLUB_EXAM_KINDS.length);
  if (!kinds.length || new Set(kinds).size !== kinds.length) bad();
  const helpersRaw = record(r.helpersNeeded);
  const helpersNeeded: Partial<Record<ClubHelperRole, number>> = {};
  for (const [k, v] of Object.entries(helpersRaw)) {
    const n = number(v);
    if (!Number.isInteger(n) || n < 0 || n > 20) bad();
    helpersNeeded[oneOf(k, CLUB_HELPER_ROLES)] = n;
  }
  const maxStarters = nullable(r.maxStarters, number);
  if (maxStarters !== null && (!Number.isInteger(maxStarters) || maxStarters < 1 || maxStarters > CLUB_EXAM_MAX_STARTERS)) bad();
  const exam: ClubExam = {
    examId: id(r.examId), groupId: id(r.groupId), createdByUserId: nullable(r.createdByUserId, id), title: text(r.title, 80),
    examDate: date(r.examDate), location: nullable(r.location, v => text(v, 120)), examKinds: kinds,
    judge: nullable(r.judge, v => text(v, 120)), entryDeadline: nullable(r.entryDeadline, date), maxStarters,
    officialUrl: nullable(r.officialUrl, https), practice: bool(r.practice), notes: nullable(r.notes, v => text(v, 1000)),
    helpersNeeded, status: oneOf(r.status, CLUB_EXAM_STATUSES), startersCount: number(r.startersCount),
    createdAtMs: number(r.createdAtMs), updatedAtMs: number(r.updatedAtMs),
  };
  if (exam.entryDeadline && exam.entryDeadline > exam.examDate) bad();
  return exam;
}

export function parseExamEntry(value: unknown): ClubExamEntry {
  const r = record(value);
  return {
    entryId: id(r.entryId), handlerUserId: id(r.handlerUserId), handlerName: nullable(r.handlerName, v => text(v, 60)),
    dog: nullable(r.dog, v => { const d = record(v); return { dogId: id(d.dogId), name: text(d.name, 80), breed: nullable(d.breed, x => text(x, 80)) }; }),
    examType: oneOf(r.examType, CLUB_EXAM_KINDS), examLevel: nullable(r.examLevel, v => text(v, 20)),
    state: oneOf(r.state, CLUB_ENTRY_STATES), updatedAtMs: number(r.updatedAtMs),
  };
}

export function parseExamHelper(value: unknown): ClubExamHelper {
  const r = record(value);
  return { helperId: id(r.helperId), userId: id(r.userId), role: oneOf(r.role, CLUB_HELPER_ROLES), name: nullable(r.name, v => text(v, 60)) };
}

export function parseExamDetail(value: unknown): ClubExamDetail {
  const exam = parseExam(value);
  const r = record(value);
  const entries = values(r.entries, parseExamEntry, CLUB_EXAM_MAX_STARTERS);
  const helpers = values(r.helpers, parseExamHelper, 80);
  if (new Set(entries.map(e => e.entryId)).size !== entries.length || new Set(helpers.map(h => h.helperId)).size !== helpers.length) bad();
  // Server-Regel auch hier: nur ausgeschriebene Prüfungsarten.
  if (entries.some(e => !exam.examKinds.includes(e.examType))) bad();
  return { ...exam, entries, helpers };
}

export interface ClubExamInput {
  title: string; examDate: string; examKinds: ClubExamKind[]; practice: boolean;
  location?: string | null; judge?: string | null; entryDeadline?: string | null; maxStarters?: number | null;
  officialUrl?: string | null; notes?: string | null; helpersNeeded?: Partial<Record<ClubHelperRole, number>>;
}
export interface ClubEntryInput { entryId?: string; dogId: string; examType: ClubExamKind; examLevel?: string | null; state?: ClubEntryState }

const opt = (key: string, v: string | null | undefined) => (v?.trim() ? { [key]: v.trim() } : {});
export function examFields(input: ClubExamInput) {
  const helpers = Object.fromEntries(Object.entries(input.helpersNeeded ?? {}).filter(([, n]) => typeof n === 'number' && n > 0).map(([k, n]) => [k, Math.round(n!)]));
  return {
    title: input.title.trim(), examDate: input.examDate, examKinds: [...new Set(input.examKinds)].sort(), practice: input.practice,
    ...opt('location', input.location), ...opt('judge', input.judge), ...opt('entryDeadline', input.entryDeadline),
    ...(input.maxStarters != null ? { maxStarters: Math.round(input.maxStarters) } : {}),
    ...opt('officialUrl', input.officialUrl), ...opt('notes', input.notes),
    ...(Object.keys(helpers).length ? { helpersNeeded: helpers } : {}),
  };
}

export function createGroupExamService(client: Client, userId: string) {
  const call = (action: string, request: Record<string, unknown>) => client.call(userId, 'training_group_exam_v1', action, request);
  // Gleiche Eingabe nach unklarer Antwort = gleiche ID (keine doppelte Prüfung).
  const createIds = new Map<string, string>();
  const detail = async (action: string, request: Record<string, unknown>, examId: string) => {
    const exam = parseExamDetail((await call(action, request)).exam);
    if (exam.examId !== examId) bad();
    return exam;
  };
  return {
    async list(groupId: string): Promise<{ exams: ClubExam[]; canPlan: boolean; serverNowMs: number }> {
      const data = await call('list', { groupId });
      const exams = values(data.exams, parseExam, 100);
      if (data.groupId !== groupId || exams.some(e => e.groupId !== groupId)) bad();
      return { exams, canPlan: data.canPlan === true, serverNowMs: number(data.serverNowMs) };
    },
    async get(examId: string): Promise<{ exam: ClubExamDetail; canPlan: boolean }> {
      const data = await call('get', { examId });
      const exam = parseExamDetail(data.exam);
      if (exam.examId !== examId) bad();
      return { exam, canPlan: data.canPlan === true };
    },
    async create(groupId: string, input: ClubExamInput): Promise<ClubExamDetail> {
      const body = { groupId, ...examFields(input) };
      const key = JSON.stringify(body);
      let examId = createIds.get(key);
      if (!examId) { examId = Crypto.randomUUID(); createIds.set(key, examId); }
      try {
        const exam = await detail('create', { ...body, examId }, examId);
        createIds.delete(key);
        return exam;
      } catch (error) {
        if (!(error instanceof GroupApiError) || (error.code !== 'GROUP_CONNECTION' && error.code !== 'GROUP_INVALID_RESPONSE')) createIds.delete(key);
        throw error;
      }
    },
    update: (examId: string, input: ClubExamInput) => detail('update', { examId, ...examFields(input) }, examId),
    publish: (examId: string) => detail('publish', { examId }, examId),
    cancel: (examId: string) => detail('cancel', { examId }, examId),
    finish: (examId: string) => detail('finish', { examId }, examId),
    /** «Ich starte» mit eigenem Hund. Ohne entryId neu; mit entryId ändern bzw. erneut anmelden. */
    async enter(examId: string, input: ClubEntryInput): Promise<{ exam: ClubExamDetail; entryId: string }> {
      const entryId = input.entryId ?? Crypto.randomUUID();
      const exam = await detail('enter', {
        examId, entryId, dogId: input.dogId, examType: input.examType,
        ...opt('examLevel', input.examLevel), ...(input.state ? { state: input.state } : {}),
      }, examId);
      return { exam, entryId };
    },
    withdraw: (examId: string, entryId: string) => detail('withdraw', { examId, entryId }, examId),
    setState: (examId: string, entryId: string, state: ClubEntryState) => detail('set_state', { examId, entryId, state }, examId),
    /** Helfer:in: sich selbst für eine Rolle ein- oder austragen. */
    help: (examId: string, role: ClubHelperRole, on: boolean, helperId?: string) =>
      detail('help', { examId, helperId: helperId ?? Crypto.randomUUID(), role, on }, examId),
  };
}
export type GroupExamService = ReturnType<typeof createGroupExamService>;

// ---- Teil 3: Ergebnis (training_group_exam_result_v1, Migration 20261202120000) ----
export const CLUB_RESULT_STATES = ['pending', 'accepted', 'declined'] as const;
export type ClubResultState = typeof CLUB_RESULT_STATES[number];
export interface ClubResultSection { key: string; label: string; points: number | null; maxPoints: number | null; passed: boolean | null }
export interface ClubExamResult {
  entryId: string; examId: string; enteredByUserId: string | null; sections: ClubResultSection[];
  totalPoints: number | null; maxPoints: number | null; rating: string | null; passed: boolean | null;
  placement: number | null; notes: string | null; state: ClubResultState; updatedAtMs: number;
}
export interface ClubResultInput {
  sections: ClubResultSection[]; totalPoints?: number | null; maxPoints?: number | null; rating?: string | null;
  passed?: boolean | null; placement?: number | null; notes?: string | null;
}

const points = (v: unknown): number | null => {
  const n = nullable(v, number);
  return n !== null && (n < 0 || n > 99999) ? bad() : n;
};

export function parseResultSection(value: unknown): ClubResultSection {
  const r = record(value);
  const s = { key: text(r.key, 10), label: text(r.label, 80), points: points(r.points), maxPoints: points(r.maxPoints), passed: nullable(r.passed, bool) };
  if (s.points !== null && s.maxPoints !== null && s.points > s.maxPoints) bad();
  return s;
}

export function parseExamResult(value: unknown): ClubExamResult {
  const r = record(value);
  const sections = values(r.sections, parseResultSection, 12);
  if (new Set(sections.map(s => s.key)).size !== sections.length) bad();
  const placement = nullable(r.placement, number);
  if (placement !== null && (!Number.isInteger(placement) || placement < 1 || placement > 10000)) bad();
  return {
    entryId: id(r.entryId), examId: id(r.examId), enteredByUserId: nullable(r.enteredByUserId, id), sections,
    totalPoints: points(r.totalPoints), maxPoints: points(r.maxPoints), rating: nullable(r.rating, v => text(v, 30)),
    passed: nullable(r.passed, bool), placement, notes: nullable(r.notes, v => text(v, 500)),
    state: oneOf(r.state, CLUB_RESULT_STATES), updatedAtMs: number(r.updatedAtMs),
  };
}

export function resultFields(input: ClubResultInput) {
  return {
    sections: input.sections.map(s => ({
      key: s.key, label: s.label.trim() || s.key,
      ...(s.points != null ? { points: s.points } : {}), ...(s.maxPoints != null ? { maxPoints: s.maxPoints } : {}),
      ...(s.passed != null ? { passed: s.passed } : {}),
    })),
    ...(input.totalPoints != null ? { totalPoints: input.totalPoints } : {}),
    ...(input.maxPoints != null ? { maxPoints: input.maxPoints } : {}),
    ...opt('rating', input.rating),
    ...(input.passed != null ? { passed: input.passed } : {}),
    ...(input.placement != null ? { placement: Math.round(input.placement) } : {}),
    ...opt('notes', input.notes),
  };
}

export function createGroupExamResultService(client: Client, userId: string) {
  const call = (action: string, request: Record<string, unknown>) => client.call(userId, 'training_group_exam_result_v1', action, request);
  const one = async (action: string, request: Record<string, unknown>, examId: string, entryId: string) => {
    const result = parseExamResult((await call(action, request)).result);
    if (result.examId !== examId || result.entryId !== entryId) bad();
    return result;
  };
  return {
    /** Leitung: alle Ergebnisse; Mitglied: nur die eigenen (Server entscheidet). */
    async list(examId: string): Promise<{ results: ClubExamResult[]; canEnter: boolean }> {
      const data = await call('list', { examId });
      const results = values(data.results, parseExamResult, CLUB_EXAM_MAX_STARTERS);
      if (data.examId !== examId || results.some(r => r.examId !== examId)) bad();
      return { results, canEnter: data.canEnter === true };
    },
    set: (examId: string, entryId: string, input: ClubResultInput) => one('set', { examId, entryId, ...resultFields(input) }, examId, entryId),
    respond: (examId: string, entryId: string, response: 'accept' | 'decline') => one('respond', { examId, entryId, response }, examId, entryId),
  };
}
export type GroupExamResultService = ReturnType<typeof createGroupExamResultService>;
