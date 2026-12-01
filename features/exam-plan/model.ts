import { examTypeByKey } from '@/features/exam-book/catalog';
import { normalizeSections, sectionsFromTemplate, type ExamInput, type ExamSection } from '@/features/exam-book/model';
import { cleanUrl, isCountry, orgById, type CountryCode } from './orgs';

// Geplante Prüfungen pro Hund (Konzept Prüfungsplaner, Phase 1). Reine Logik, keine Speicherung.
// Eine geplante Prüfung ist eine Erinnerung mit Checkliste und Link zur offiziellen Anmeldung.
// Nach dem Termin wird daraus ein Eintrag im Prüfungsbuch; die geplante Prüfung bleibt erhalten
// und merkt sich nur, zu welchem Eintrag sie geführt hat.

export const PLAN_SCHEMA_VERSION = 1;
export const PLAN_LIMITS = Object.freeze({ text: 120, notes: 2000, checklist: 20, itemLabel: 80, plans: 200 });

export type PlanStatus = 'planned' | 'registered' | 'confirmed';
export const PLAN_STATUSES: readonly PlanStatus[] = ['planned', 'registered', 'confirmed'];

/** Vorgegebene Punkte (übersetzt angezeigt) oder eigene (Text der Person). */
export type BuiltinCheck = 'registration' | 'vaccination' | 'license' | 'chip';
export const BUILTIN_CHECKS: readonly BuiltinCheck[] = ['registration', 'vaccination', 'license', 'chip'];

export interface ChecklistItem { id: string; builtin: BuiltinCheck | null; label: string | null; done: boolean }

export interface ExamPlan {
  id: string;
  dog_id: string;
  exam_date: string;            // JJJJ-MM-TT
  exam_type: string;
  exam_level: string | null;
  location: string | null;
  club: string | null;
  status: PlanStatus;
  country: CountryCode | null;
  org_id: string | null;
  own_url: string | null;
  checklist: ChecklistItem[];
  notes: string | null;
  /** Eintrag im Prüfungsbuch, der aus dieser Planung entstanden ist. */
  result_exam_id: string | null;
  /** Vereinsprüfung, aus der diese Planung per «Ich starte» entstanden ist (sonst null). */
  club_exam_id: string | null;
  /** Vom Mitglied bestätigtes Ergebnis der Vereinsprüfung (Vorbelegung für «Ergebnis eintragen»). */
  club_result: ClubResultSnapshot | null;
  schema_version: number;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

export interface ClubResultSnapshot {
  sections: ExamSection[]; total_points: number | null; max_points: number | null;
  rating: string | null; passed: boolean | null; placement: number | null;
}

function num(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 99999 ? v : null;
}
export function parseClubResult(raw: unknown): ClubResultSnapshot | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const placement = typeof r.placement === 'number' && Number.isInteger(r.placement) && r.placement >= 1 && r.placement <= 10000 ? r.placement : null;
  return {
    sections: normalizeSections(r.sections), total_points: num(r.total_points), max_points: num(r.max_points),
    rating: text(r.rating, 30), passed: typeof r.passed === 'boolean' ? r.passed : null, placement,
  };
}

export type PlanInput = Pick<ExamPlan, 'dog_id' | 'exam_date' | 'exam_type' | 'exam_level' | 'location' | 'club' | 'status' | 'country' | 'org_id' | 'own_url' | 'checklist' | 'notes'>
  & { club_exam_id?: string | null; club_result?: ClubResultSnapshot | null };

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TYPE_RE = /^[a-z0-9_]{1,30}$/;

function text(v: unknown, max: number): string | null {
  if (typeof v !== 'string') return null;
  const t = v.trim();
  return t ? t.slice(0, max) : null;
}

export function validDate(v: unknown): v is string {
  if (typeof v !== 'string' || !DATE_RE.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v && v >= '1970-01-01' && v <= '2100-12-31';
}

export function defaultChecklist(): ChecklistItem[] {
  return BUILTIN_CHECKS.map(b => ({ id: `b_${b}`, builtin: b, label: null, done: false }));
}

export function normalizeChecklist(raw: unknown): ChecklistItem[] {
  if (!Array.isArray(raw)) return [];
  const out: ChecklistItem[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const r = item as Record<string, unknown>;
    const id = text(r.id, 40);
    if (!id || seen.has(id)) continue;
    const builtin = typeof r.builtin === 'string' && (BUILTIN_CHECKS as readonly string[]).includes(r.builtin) ? r.builtin as BuiltinCheck : null;
    const label = text(r.label, PLAN_LIMITS.itemLabel);
    if (!builtin && !label) continue;
    seen.add(id);
    out.push({ id, builtin, label: builtin ? null : label, done: r.done === true });
    if (out.length >= PLAN_LIMITS.checklist) break;
  }
  return out;
}

export type PlanIssue = 'dog' | 'date' | 'type' | 'url';

export function validatePlan(input: Partial<PlanInput>, ownUrlText?: string): PlanIssue[] {
  const issues: PlanIssue[] = [];
  if (!input.dog_id) issues.push('dog');
  if (!validDate(input.exam_date)) issues.push('date');
  if (!input.exam_type || !TYPE_RE.test(input.exam_type)) issues.push('type');
  if (ownUrlText != null && ownUrlText.trim() && !cleanUrl(ownUrlText)) issues.push('url');
  return issues;
}

function cleanInput(input: PlanInput): PlanInput {
  return {
    dog_id: input.dog_id,
    exam_date: input.exam_date,
    exam_type: input.exam_type,
    exam_level: text(input.exam_level, 20),
    location: text(input.location, PLAN_LIMITS.text),
    club: text(input.club, PLAN_LIMITS.text),
    status: PLAN_STATUSES.includes(input.status) ? input.status : 'planned',
    country: isCountry(input.country) ? input.country : null,
    org_id: orgById(input.org_id) ? input.org_id : null,
    own_url: cleanUrl(input.own_url),
    checklist: normalizeChecklist(input.checklist),
    notes: text(input.notes, PLAN_LIMITS.notes),
  };
}

/** Neue oder bearbeitete Planung. Bestehende Felder (result_exam_id, club_exam_id, created_at) bleiben. */
export function buildPlan(input: PlanInput, ids: { id: string }, nowIso: string, previous?: ExamPlan | null): ExamPlan {
  return {
    ...cleanInput(input),
    id: ids.id,
    result_exam_id: previous?.result_exam_id ?? null,
    club_exam_id: input.club_exam_id !== undefined ? text(input.club_exam_id, 80) : previous?.club_exam_id ?? null,
    club_result: input.club_result !== undefined ? parseClubResult(input.club_result) : previous?.club_result ?? null,
    schema_version: PLAN_SCHEMA_VERSION,
    created_at: previous?.created_at ?? nowIso,
    updated_at: nowIso,
    deleted_at: previous?.deleted_at ?? null,
  };
}

/** Liest eine gespeicherte Planung robust; unbrauchbare Werte → null (Rohwert bleibt im Speicher). */
export function parsePlan(raw: unknown): ExamPlan | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const id = text(r.id, 80);
  const dog = text(r.dog_id, 80);
  if (!id || !dog || !validDate(r.exam_date) || typeof r.exam_type !== 'string' || !TYPE_RE.test(r.exam_type)) return null;
  const iso = (v: unknown) => (typeof v === 'string' && !Number.isNaN(Date.parse(v)) ? v : null);
  const created = iso(r.created_at) ?? new Date(0).toISOString();
  return {
    ...cleanInput({
      dog_id: dog, exam_date: r.exam_date, exam_type: r.exam_type,
      exam_level: r.exam_level as string | null, location: r.location as string | null, club: r.club as string | null,
      status: r.status as PlanStatus, country: r.country as CountryCode | null, org_id: r.org_id as string | null,
      own_url: r.own_url as string | null, checklist: r.checklist as ChecklistItem[], notes: r.notes as string | null,
    }),
    id,
    result_exam_id: text(r.result_exam_id, 80),
    club_exam_id: text(r.club_exam_id, 80),
    club_result: parseClubResult(r.club_result),
    schema_version: PLAN_SCHEMA_VERSION,
    created_at: created,
    updated_at: iso(r.updated_at) ?? created,
    deleted_at: iso(r.deleted_at),
  };
}

/** Lokales Datum JJJJ-MM-TT. */
export function isoDay(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Ganze Tage von heute bis zum Termin (negativ = vorbei). */
export function daysUntil(examDate: string, today: string): number {
  const a = Date.UTC(+today.slice(0, 4), +today.slice(5, 7) - 1, +today.slice(8, 10));
  const b = Date.UTC(+examDate.slice(0, 4), +examDate.slice(5, 7) - 1, +examDate.slice(8, 10));
  return Math.round((b - a) / 86_400_000);
}

export type PlanPhase = 'upcoming' | 'today' | 'awaitingResult' | 'done';

export function planPhase(plan: ExamPlan, today: string): PlanPhase {
  if (plan.result_exam_id) return 'done';
  const d = daysUntil(plan.exam_date, today);
  return d > 0 ? 'upcoming' : d === 0 ? 'today' : 'awaitingResult';
}

/** Sichtbar im Prüfungsbuch: offene Planungen eines Hundes, nächster Termin zuerst. */
export function openPlansForDog(plans: readonly ExamPlan[], dogId: string, today: string): ExamPlan[] {
  return plans
    .filter(p => p.dog_id === dogId && !p.deleted_at && planPhase(p, today) !== 'done')
    .sort((a, b) => a.exam_date.localeCompare(b.exam_date) || a.created_at.localeCompare(b.created_at));
}

export function checklistProgress(items: readonly ChecklistItem[]): { done: number; total: number } {
  return { done: items.filter(i => i.done).length, total: items.length };
}

/** Link, den der Knopf öffnet: eigener Link vor Organisation. */
export function planLink(plan: Pick<ExamPlan, 'own_url' | 'org_id'>): { url: string; orgId: string | null } | null {
  if (plan.own_url) return { url: plan.own_url, orgId: null };
  const org = orgById(plan.org_id);
  return org ? { url: org.url, orgId: org.id } : null;
}

/** Vorbelegung für «Ergebnis eintragen» im Prüfungsbuch. Punkte bleiben leer. */
export function examInputFromPlan(plan: ExamPlan): ExamInput {
  const def = examTypeByKey(plan.exam_type) ?? examTypeByKey('other')!;
  const level = plan.exam_level && def.levels.some(l => l.key === plan.exam_level) ? plan.exam_level : def.levels.length ? null : plan.exam_level;
  // Bestätigtes Vereinsergebnis: Werte vorbelegen; die Person prüft und speichert selbst.
  const club = plan.club_result;
  return {
    dog_id: plan.dog_id, exam_date: plan.exam_date, location: plan.location, club: plan.club, judge: null,
    exam_type: def.key, exam_type_label: null, exam_level: level,
    sections: club && club.sections.length ? club.sections : sectionsFromTemplate(def.key),
    total_points: club?.total_points ?? null, max_points: club?.max_points ?? null, rating: club?.rating ?? null,
    passed: club?.passed ?? null, placement: club?.placement ?? null, notes: null,
  };
}
