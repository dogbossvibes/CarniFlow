import {
  OBEDIENCE_GRADES, classById, exerciseById, nameOf,
  type Grade, type RingClass, type RingExercise, type RingSport, type Rulebook,
} from './catalog';

// Reine Logik für Obedience- und Mondioring-Trainings: Datenformat, Prüfung beim
// Laden, Punkte, Qualifikation, Auswertung. Keine Speicherung hier.
//
// Speicherort: local_training_sessions.payload_json.<sport> bzw. nach dem Upload
// training_sessions.track_data.<sport> (type = 'obedience' | 'mondioring'), gleicher
// Weg wie Agility und Zughund. Ältere oder fremde Felder werden beim Lesen ignoriert,
// nie verworfen; unlesbare Einträge zählen einfach nicht in die Auswertung.

export const RING_SPORTS: readonly RingSport[] = ['obedience', 'mondioring'];
/** Sparten-Label wie in constants/disciplines.ts (Trainingsdoku, Profil-Filter). */
export const RING_CATEGORY: Record<RingSport, string> = { obedience: 'Obedience', mondioring: 'Mondioring' };
/** Schlüssel für «Fürs nächste Mal» (wie die Trainingsdoku: system:<key>). */
export const RING_FOCUS_KEY: Record<RingSport, string> = { obedience: 'system:obedience', mondioring: 'system:mondioring' };
/** Stufe im Prüfungsbuch (features/exam-book/catalog.ts) zu einer Klasse. */
export const EXAM_LEVEL: Record<string, string> = {
  'ob-ch-beginners': 'beginner', 'ob-vdh-beginner': 'beginner', 'ob-1': '1', 'ob-2': '2', 'ob-3': '3',
  'mr-1': '1', 'mr-2': '2', 'mr-3': '3',
};

export type RingMode = 'exercises' | 'mock';
export const RING_MODES: readonly RingMode[] = ['exercises', 'mock'];

export const TAGS: Record<RingSport, readonly string[]> = {
  obedience: ['extraCommand', 'bodyHelp', 'creeping', 'wrongPosition', 'slow', 'anticipates'],
  mondioring: ['extraCommand', 'early', 'wrongPosition', 'grip', 'leaves', 'slow'],
};

export const MAX_RESULTS = 60;
const NOTE_MAX = 500;

export interface ExerciseResult {
  exerciseId: string;
  /** Obedience: Note 0/5–10 (halbe Schritte). Mondioring: null. */
  grade: number | null;
  /** Erreichte Punkte (Obedience: Note × Koeffizient). */
  points: number;
  tags: string[];
  note: string | null;
}

export interface RingData {
  v: 1;
  sport: RingSport;
  rulebook: Rulebook;
  classId: string;
  mode: RingMode;
  dogId: string;
  startedAt: string;
  endedAt: string | null;
  results: ExerciseResult[];
}

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj | null => (v && typeof v === 'object' && !Array.isArray(v) ? v as Obj : null);
const iso = (v: unknown) => (typeof v === 'string' && Number.isFinite(Date.parse(v)) ? v : null);
const half = (v: number) => Math.round(v * 2) / 2;

export function isGrade(v: unknown): v is number {
  return typeof v === 'number' && (OBEDIENCE_GRADES as readonly number[]).includes(v);
}

export function parseResult(raw: unknown, cls: RingClass): ExerciseResult | null {
  const o = obj(raw);
  if (!o || typeof o.exerciseId !== 'string') return null;
  const ex = exerciseById(cls, o.exerciseId);
  if (!ex) return null;
  const tags = Array.isArray(o.tags) ? o.tags.filter((t): t is string => typeof t === 'string' && TAGS[cls.sport].includes(t)).slice(0, 10) : [];
  const note = typeof o.note === 'string' && o.note.trim() ? o.note.trim().slice(0, NOTE_MAX) : null;
  if (cls.sport === 'obedience') {
    if (!isGrade(o.grade)) return null;
    return { exerciseId: ex.id, grade: o.grade, points: o.grade * (ex.coefficient ?? 0), tags, note };
  }
  if (typeof o.points !== 'number' || !Number.isFinite(o.points)) return null;
  return { exerciseId: ex.id, grade: null, points: Math.max(0, Math.min(ex.maxPoints, half(o.points))), tags, note };
}

export function parseRingData(raw: unknown): RingData | null {
  const o = obj(raw);
  if (!o || o.v !== 1) return null;
  const cls = classById(typeof o.classId === 'string' ? o.classId : null);
  if (!cls || o.sport !== cls.sport) return null;
  const startedAt = iso(o.startedAt);
  if (!startedAt || typeof o.dogId !== 'string' || !o.dogId) return null;
  const rulebook: Rulebook = o.rulebook === 'vdh' || o.rulebook === 'fci' ? o.rulebook : 'ch';
  const results = (Array.isArray(o.results) ? o.results : []).map(r => parseResult(r, cls)).filter((r): r is ExerciseResult => !!r);
  // Je Übung zählt das letzte Ergebnis.
  const byId = new Map<string, ExerciseResult>();
  for (const r of results) { byId.delete(r.exerciseId); byId.set(r.exerciseId, r); }
  return {
    v: 1, sport: cls.sport, rulebook, classId: cls.id, mode: o.mode === 'mock' ? 'mock' : 'exercises',
    dogId: o.dogId, startedAt, endedAt: iso(o.endedAt), results: [...byId.values()].slice(-MAX_RESULTS),
  };
}

/** Ergebnis setzen oder ersetzen (eine Zeile je Übung). */
export function putResult(data: RingData, result: ExerciseResult): RingData {
  const rest = data.results.filter(r => r.exerciseId !== result.exerciseId);
  return { ...data, results: [...rest, result].slice(-MAX_RESULTS) };
}

export function removeResult(data: RingData, exerciseId: string): RingData {
  return { ...data, results: data.results.filter(r => r.exerciseId !== exerciseId) };
}

export function obedienceResult(ex: RingExercise, grade: number, tags: string[] = [], note: string | null = null): ExerciseResult {
  return { exerciseId: ex.id, grade, points: grade * (ex.coefficient ?? 0), tags, note };
}

export function mondioResult(ex: RingExercise, points: number, tags: string[] = [], note: string | null = null): ExerciseResult {
  return { exerciseId: ex.id, grade: null, points: Math.max(0, Math.min(ex.maxPoints, half(points))), tags, note };
}

/**
 * Zählende Ergebnisse: Bei Mondioring Kat. I/II zählen von den wählbaren Sprüngen nur
 * so viele wie vorgesehen (die besten), wie im Ring nur der gewählte Sprung zählt.
 */
export function countingResults(cls: RingClass, results: readonly ExerciseResult[]): ExerciseResult[] {
  if (!cls.jumpsToChoose) return [...results];
  const isChoice = (r: ExerciseResult) => !!exerciseById(cls, r.exerciseId)?.jumpChoice;
  const jumps = results.filter(isChoice).sort((a, b) => b.points - a.points).slice(0, cls.jumpsToChoose);
  return results.filter(r => !isChoice(r) || jumps.includes(r));
}

export function totals(data: RingData): { points: number; max: number } {
  const cls = classById(data.classId);
  if (!cls) return { points: 0, max: 0 };
  const counting = countingResults(cls, data.results);
  const points = counting.reduce((s, r) => s + r.points, 0);
  const max = counting.reduce((s, r) => s + (exerciseById(cls, r.exerciseId)?.maxPoints ?? 0), 0);
  return { points: half(points), max };
}

/** Ganzes Programm bewertet (alle Pflichtübungen, bei Sprung-Wahl genug Sprünge)? */
export function isComplete(data: RingData): boolean {
  const cls = classById(data.classId);
  if (!cls) return false;
  const done = new Set(data.results.map(r => r.exerciseId));
  const required = cls.exercises.filter(e => !e.jumpChoice);
  const choice = cls.exercises.filter(e => e.jumpChoice && done.has(e.id)).length;
  return required.every(e => done.has(e.id)) && choice >= (cls.jumpsToChoose ?? 0);
}

export function gradeFor(cls: RingClass, points: number): Grade | null {
  return cls.grades.find(g => points >= g.min) ?? null;
}

export function exercisesForMode(cls: RingClass, mode: RingMode, groups?: readonly NonNullable<RingExercise['group']>[]): RingExercise[] {
  if (mode === 'mock' || cls.sport === 'obedience' || !groups?.length) return cls.exercises;
  return cls.exercises.filter(e => e.group && groups.includes(e.group));
}

// ── Auswertung über mehrere Trainings ─────────────────────────────────────────

export interface RingStats {
  /** Letztes vollständig bewertetes Programm (Probe-Prüfung) dieser Klasse. */
  lastMock: { points: number; max: number; at: string } | null;
  bestMock: { points: number; max: number; at: string } | null;
  /** Schwächste Übung im Zeitraum: tiefster Anteil der Höchstpunkte (mind. 1 Bewertung). */
  weakest: { exerciseId: string; avgGrade: number | null; avgPct: number; count: number } | null;
  /** Häufigster angetippter Grund im Zeitraum. */
  topTag: { tag: string; count: number } | null;
  scored: number;
}

export function statsFor(sessions: readonly RingData[], classId: string, sinceMs = 0): RingStats {
  const cls = classById(classId);
  const mine = sessions.filter(s => s.classId === classId)
    .sort((a, b) => a.startedAt.localeCompare(b.startedAt));
  let lastMock: RingStats['lastMock'] = null;
  let bestMock: RingStats['bestMock'] = null;
  for (const s of mine) {
    if (!isComplete(s)) continue;
    const t = totals(s);
    const entry = { points: t.points, max: cls?.maxTotal ?? t.max, at: s.startedAt };
    lastMock = entry;
    if (!bestMock || entry.points > bestMock.points) bestMock = entry;
  }
  const recent = mine.filter(s => Date.parse(s.startedAt) >= sinceMs);
  const per = new Map<string, { sum: number; grades: number; gradeSum: number; count: number }>();
  const tags = new Map<string, number>();
  let scored = 0;
  for (const s of recent) {
    for (const r of s.results) {
      const ex = cls ? exerciseById(cls, r.exerciseId) : null;
      if (!ex || ex.maxPoints <= 0) continue;
      scored++;
      const p = per.get(r.exerciseId) ?? { sum: 0, grades: 0, gradeSum: 0, count: 0 };
      p.sum += r.points / ex.maxPoints; p.count++;
      if (r.grade != null) { p.grades++; p.gradeSum += r.grade; }
      per.set(r.exerciseId, p);
      for (const t of r.tags) tags.set(t, (tags.get(t) ?? 0) + 1);
    }
  }
  let weakest: RingStats['weakest'] = null;
  for (const [exerciseId, p] of per) {
    const avgPct = p.sum / p.count;
    if (!weakest || avgPct < weakest.avgPct) {
      weakest = { exerciseId, avgPct, count: p.count, avgGrade: p.grades ? Math.round((p.gradeSum / p.grades) * 10) / 10 : null };
    }
  }
  let topTag: RingStats['topTag'] = null;
  for (const [tag, count] of tags) if (!topTag || count > topTag.count) topTag = { tag, count };
  return { lastMock, bestMock, weakest, topTag, scored };
}

/** Aufstieg nach dem Prüfungsbuch: Ergebnisse dieser Klasse mit genügend Punkten. */
export function promotionProgress(cls: RingClass, exams: readonly { exam_type: string; exam_level: string | null; total_points: number | null; deleted_at?: string | null }[]): { have: number; need: number; minPoints: number } | null {
  if (!cls.promotion) return null;
  const level = EXAM_LEVEL[cls.id];
  const have = exams.filter(e => !e.deleted_at && e.exam_type === cls.sport && e.exam_level === level
    && typeof e.total_points === 'number' && e.total_points >= cls.promotion!.minPoints).length;
  return { have: Math.min(have, cls.promotion.times), need: cls.promotion.times, minPoints: cls.promotion.minPoints };
}

// ── Text für die Trainingsdoku ───────────────────────────────────────────────

export function formatPoints(value: number, locale: string | null | undefined): string {
  const l = locale === 'en' ? 'en-GB' : locale === 'fr' ? 'fr-CH' : locale === 'it' ? 'it-CH' : 'de-CH';
  return new Intl.NumberFormat(l, { maximumFractionDigits: 1, minimumFractionDigits: 0 }).format(value).replace(/’/g, '’');
}

type T = (key: string, params?: Record<string, string | number>) => string;

/** Zusammenfassung für das Notizfeld der Trainingsdoku (eine Zeile je Übung). */
export function summaryLines(data: RingData, t: T, locale: string | null | undefined): string {
  const cls = classById(data.classId);
  if (!cls || data.results.length === 0) return '';
  const order = new Map(cls.exercises.map((e, i) => [e.id, i]));
  const rows = [...data.results].sort((a, b) => (order.get(a.exerciseId) ?? 0) - (order.get(b.exerciseId) ?? 0));
  const lines = [t(data.mode === 'mock' ? 'summaryHeadMock' : 'summaryHead', { cls: nameOf(cls.label, locale) })];
  for (const r of rows) {
    const ex = exerciseById(cls, r.exerciseId)!;
    const pts = `${formatPoints(r.points, locale)}/${ex.maxPoints}`;
    const score = r.grade != null ? t('summaryGrade', { grade: formatPoints(r.grade, locale), points: pts }) : pts;
    const extra = [...r.tags.map(tag => t(`tag.${tag}`)), ...(r.note ? [r.note] : [])].join(', ');
    lines.push(`• ${nameOf(ex.name, locale)}: ${score}${extra ? ` · ${extra}` : ''}`);
  }
  const tot = totals(data);
  if (isComplete(data)) {
    const g = gradeFor(cls, tot.points);
    lines.push(t('summaryTotal', { points: formatPoints(tot.points, locale), max: cls.maxTotal }) + (g ? ` · ${t(`grade.${g.key}`)}` : ''));
  } else {
    lines.push(t('summaryPartial', { points: formatPoints(tot.points, locale), max: tot.max }));
  }
  return lines.join('\n');
}

export function durationS(data: Pick<RingData, 'startedAt' | 'endedAt'>, nowMs = Date.now()): number {
  const end = data.endedAt ? Date.parse(data.endedAt) : nowMs;
  return Math.max(0, Math.round((end - Date.parse(data.startedAt)) / 1000));
}
