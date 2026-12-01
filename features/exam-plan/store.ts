import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Crypto from 'expo-crypto';
import { buildPlan, defaultChecklist, parsePlan, PLAN_LIMITS, type ExamPlan, type PlanInput } from './model';
import { isCountry, type CountryCode } from './orgs';

// Geplante Prüfungen nur auf dem Gerät, je Person (Phase 1, ohne Server).
// Neuer, eigener Schlüssel: bestehende Daten (Prüfungsbuch, Trainings, Fährten) werden nie
// gelesen, verändert oder migriert.
//
// Kundendatenerhalt: «Entfernen» setzt nur deleted_at (rückgängig machbar). Unlesbare oder
// unbekannte Einträge werden beim Schreiben unverändert mitgeführt, nie verworfen. Ein
// kaputter Gesamtwert wird nicht überschrieben, sondern führt zu einem Fehler.

export const plansKey = (uid: string) => `anyvo.examPlans.v1:${uid}`;

interface Stored { version: 1; country: CountryCode | null; plans: unknown[] }
const EMPTY: Stored = { version: 1, country: null, plans: [] };

export interface PlanState { plans: ExamPlan[]; country: CountryCode | null }

function decode(raw: string | null): Stored | 'corrupt' {
  if (raw == null) return EMPTY;
  try {
    const v = JSON.parse(raw) as Partial<Stored> | null;
    if (!v || typeof v !== 'object' || v.version !== 1 || !Array.isArray(v.plans)) return 'corrupt';
    return { version: 1, country: isCountry(v.country) ? v.country : null, plans: v.plans };
  } catch { return 'corrupt'; }
}

const toState = (s: Stored): PlanState => ({
  plans: s.plans.map(parsePlan).filter((p): p is ExamPlan => !!p),
  country: s.country,
});

export async function loadPlans(uid: string): Promise<PlanState> {
  if (!uid) return { plans: [], country: null };
  const s = decode(await AsyncStorage.getItem(plansKey(uid)));
  return s === 'corrupt' ? { plans: [], country: null } : toState(s);
}

// Schreibvorgänge je Person nacheinander, damit sich zwei schnelle Änderungen nicht überholen.
const queues = new Map<string, Promise<unknown>>();
function serial<T>(uid: string, fn: () => Promise<T>): Promise<T> {
  const prev = queues.get(uid) ?? Promise.resolve();
  const next = prev.catch(() => undefined).then(fn);
  queues.set(uid, next);
  return next;
}

// Benachrichtigt offene Ansichten nach jeder Änderung (z. B. «Rückgängig» im Hinweis,
// während das Prüfungsbuch schon wieder sichtbar ist).
type Listener = (uid: string, state: PlanState) => void;
const listeners = new Set<Listener>();
export function subscribePlans(fn: Listener): () => void {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}

async function mutate(uid: string, change: (s: Stored) => Stored): Promise<PlanState> {
  if (!uid) throw new Error('EXAM_PLAN_NO_USER');
  return serial(uid, async () => {
    const key = plansKey(uid);
    const current = decode(await AsyncStorage.getItem(key));
    if (current === 'corrupt') throw new Error('EXAM_PLAN_STORAGE_CORRUPT');
    const next = change(current);
    await AsyncStorage.setItem(key, JSON.stringify(next));
    const state = toState(next);
    listeners.forEach(fn => { try { fn(uid, state); } catch { /* Ansicht darf das Speichern nicht stören */ } });
    return state;
  });
}

const rawId = (raw: unknown) => (raw && typeof raw === 'object' ? (raw as { id?: unknown }).id : undefined);

function replaceById(plans: unknown[], plan: ExamPlan): unknown[] {
  let found = false;
  const out = plans.map(raw => {
    if (rawId(raw) !== plan.id) return raw;
    found = true;
    return plan;
  });
  return found ? out : [...out, plan];
}

function update(uid: string, id: string, patch: (p: ExamPlan, now: string) => ExamPlan): Promise<ExamPlan | null> {
  let result: ExamPlan | null = null;
  return mutate(uid, s => {
    const raw = s.plans.find(r => rawId(r) === id);
    const plan = raw ? parsePlan(raw) : null;
    if (!plan) return s;
    result = patch(plan, new Date().toISOString());
    return { ...s, plans: replaceById(s.plans, result) };
  }).then(() => result);
}

/** Neue Planung anlegen oder bestehende bearbeiten. Merkt sich das Land als Vorgabe. */
export async function savePlan(uid: string, input: PlanInput, existingId?: string | null): Promise<ExamPlan> {
  let saved: ExamPlan | null = null;
  await mutate(uid, s => {
    const previousRaw = existingId ? s.plans.find(r => rawId(r) === existingId) : undefined;
    const previous = previousRaw ? parsePlan(previousRaw) : null;
    if (existingId && !previous) throw new Error('EXAM_PLAN_NOT_FOUND');
    if (!previous && s.plans.length >= PLAN_LIMITS.plans) throw new Error('EXAM_PLAN_LIMIT');
    saved = buildPlan(input, { id: previous?.id ?? Crypto.randomUUID() }, new Date().toISOString(), previous);
    return { ...s, country: saved.country ?? s.country, plans: replaceById(s.plans, saved) };
  });
  return saved!;
}

export type ClubExamPlanInput = Pick<PlanInput, 'dog_id' | 'exam_date' | 'exam_type' | 'exam_level' | 'location' | 'club' | 'status' | 'own_url'>
  & { club_result?: PlanInput['club_result'] };

/**
 * «Ich starte» bei einer Vereinsprüfung: geplante Prüfung im Prüfungsbuch des Hundes anlegen,
 * oder die bestehende (gleiche Vereinsprüfung, gleicher Hund) mit Datum/Ort/Art aktualisieren.
 * Checkliste, Notizen, Land, Organisation und Ergebnis-Bezug der Person bleiben erhalten;
 * ein eigener Link wird nur ersetzt, wenn der Verein einen Link angibt. Ein bestätigtes
 * Ergebnis (club_result) wird mitgegeben, sonst bleibt das bisherige.
 */
export async function saveClubExamPlan(uid: string, clubExamId: string, input: ClubExamPlanInput): Promise<ExamPlan> {
  let saved: ExamPlan | null = null;
  await mutate(uid, s => {
    const previous = s.plans.map(parsePlan)
      .find((p): p is ExamPlan => !!p && !p.deleted_at && p.club_exam_id === clubExamId && p.dog_id === input.dog_id) ?? null;
    if (!previous && s.plans.length >= PLAN_LIMITS.plans) throw new Error('EXAM_PLAN_LIMIT');
    const base: PlanInput = previous
      ? { ...previous, ...input, own_url: input.own_url ?? previous.own_url, club_exam_id: clubExamId }
      : { ...input, country: null, org_id: null, checklist: defaultChecklist(), notes: null, club_exam_id: clubExamId };
    saved = buildPlan(base, { id: previous?.id ?? Crypto.randomUUID() }, new Date().toISOString(), previous);
    return { ...s, plans: replaceById(s.plans, saved) };
  });
  return saved!;
}

export const removePlan = (uid: string, id: string) =>
  update(uid, id, (p, now) => ({ ...p, deleted_at: p.deleted_at ?? now, updated_at: now }));

export const restorePlan = (uid: string, id: string) =>
  update(uid, id, (p, now) => ({ ...p, deleted_at: null, updated_at: now }));

export const toggleChecklistItem = (uid: string, id: string, itemId: string) =>
  update(uid, id, (p, now) => ({ ...p, updated_at: now, checklist: p.checklist.map(i => i.id === itemId ? { ...i, done: !i.done } : i) }));

/** Nach «Ergebnis eintragen»: Planung zeigt auf den neuen Eintrag im Prüfungsbuch. */
export const linkPlanResult = (uid: string, id: string, examId: string) =>
  update(uid, id, (p, now) => ({ ...p, result_exam_id: examId, updated_at: now }));

export async function getPlan(uid: string, id: string): Promise<ExamPlan | null> {
  const { plans } = await loadPlans(uid);
  return plans.find(p => p.id === id) ?? null;
}
