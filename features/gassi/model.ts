import { chordCrossesZone, distanceM, insideHomeZone, type HomeZone } from '@/features/home-zone/zones';
import { parsePlannedSummary, type PlannedSummary } from '@/features/route-plans/model';

// ──────────────────────────────────────────────────────────────────────────
// Gassi-Modus (12.12.2026): Spaziergang mit einem Tipp, Wochenziel je Hund.
//
// Reine Logik ohne Speicher- oder Gerätezugriff (getestet). Eigener Sitzungstyp
// 'gassi' in training_sessions (Angaben in track_data.gassi), wie Zughund. Ein
// Spaziergang ist KEIN Training: er erscheint nicht im Trainingsverlauf, zählt
// nicht für Trainings-Abzeichen und bucht kein Newbie-Kontingent.
//
// GPS-Filter für Gehtempo: bewusst eigenständig. Die Fährten-Glättung ist für
// Schritttempo beim Legen gebaut, der Zughund-Filter für Lauftempo; beides wird
// hier nicht verwendet und nicht verändert.
// ──────────────────────────────────────────────────────────────────────────

export const GASSI_SESSION_TYPE = 'gassi' as const;
export const GASSI_CATEGORY = 'Gassi' as const;
export const GASSI_DATA_VERSION = 1 as const;
/** Eigener Hintergrund-Task, kollidiert nie mit Fährte ('anyvo-faehrte-bg') oder Zughund ('anyvo-zughund-bg'). */
export const GASSI_LOCATION_TASK = 'anyvo-gassi-bg';

export function isGassiSessionType(type: string | null | undefined): boolean {
  return type === GASSI_SESSION_TYPE;
}

/** Höchstens so viele Hunde pro Spaziergang. */
export const MAX_DOGS_PER_WALK = 4;
/** Punkte ungenauer als das werden verworfen (m). */
export const MAX_ACCURACY_M = 35;
/** Schneller als das geht niemand spazieren: ein solcher Sprung ist ein GPS-Ausreisser (km/h). */
export const MAX_WALK_KMH = 20;
/** Unter dieser Strecke ist ein Sprung nie ein Ausreisser (m). */
const JUMP_MIN_M = 25;
/** Zwei Punkte so kurz hintereinander zählen einmal (ms). */
const DUPLICATE_MS = 900;
/** Höchstens so viele gespeicherte Routenpunkte (≈ 3000 × 8 m = 24 km volle Auflösung). */
export const MAX_ROUTE_POINTS = 3000;
/** Höchstens so viele Pipi-/Kot-Markierungen pro Spaziergang. */
export const MAX_MARKS = 200;
/** Unter so vielen Minuten wird beim Beenden «Verwerfen?» angeboten. */
export const SHORT_WALK_S = 180;
/** Ab dieser Temperatur erscheint der Pfoten-Hinweis (Asphalt). Nur Hinweis, nie Sperre. */
export const HOT_PAVEMENT_C = 25;

export interface Fix { lat: number; lng: number; t: number; accuracy: number | null }
export type FixDecision = 'accept' | 'invalid' | 'inaccurate' | 'duplicate' | 'jump';

export type MarkKind = 'pee' | 'poo';
export const MARK_KINDS: readonly MarkKind[] = ['pee', 'poo'];
/** t = Sekunden seit Start. Ohne Ort (null), wenn die Route nicht gespeichert wird oder er in der Heimzone liegt. */
export interface WalkMark { kind: MarkKind; t: number; lat: number | null; lng: number | null }

/**
 * Wie viel von der Route gespeichert wird. Seit 17.12. (Entscheid Nutzerin) immer die ganze
 * Route oder bewusst gar keine. 'noHome' bleibt nur als Altwert: ältere Spaziergänge tragen ihn
 * weiter (dort fehlt das Stück in der Heimzone), neue Aufnahmen und die Einstellung nie.
 */
export type RouteMode = 'full' | 'noHome' | 'none';
export const ROUTE_MODES: readonly RouteMode[] = ['full', 'noHome', 'none'];
/** Was man unter «Route speichern» wählen kann. */
export const SETTABLE_ROUTE_MODES: readonly RouteMode[] = ['full', 'none'];
export const DEFAULT_ROUTE_MODE: RouteMode = 'full';
/** Gespeicherte Einstellung oder laufende Aufnahme → was ab jetzt gilt: alles ausser «Nur Zeit + km» heisst ganz. */
export function effectiveRouteMode(raw: unknown): RouteMode {
  return raw === 'none' ? 'none' : 'full';
}

/** Kompakter Routenpunkt: [lat, lng, Sekunden seit Start]. */
export type RouteTuple = [number, number, number];

export interface GassiData {
  version: typeof GASSI_DATA_VERSION;
  dogIds: string[];
  distanceM: number;
  /** Dauer ohne Pausen (s). */
  durationS: number;
  tempC: number | null;
  routeMode: RouteMode;
  /** Teilstücke der Route (getrennt, wo die Heimzone ausgeschnitten wurde). */
  route: RouteTuple[][];
  /** Wurde mindestens ein Punkt wegen der Heimzone weggelassen? */
  homeCut: boolean;
  marks: WalkMark[];
  note: string | null;
  /** Freiwillig vorher geplante Strecke: nur Name und Länge (13.12.); ohne/ältere: null. */
  plannedRoute?: PlannedSummary | null;
  /** Nachträglich von Hand eingetragen (13.12.), ohne GPS und ohne Route. Fehlt bei aufgezeichneten Spaziergängen. */
  manual?: true;
  /** Freiwillig «Als Training zählen» (17.12.): Sparte (Label wie in der Trainingsdoku) und was geübt wurde. Fehlt = kein Training. */
  training?: GassiTraining | null;
}

export interface GassiTraining { discipline: string; note: string | null }
export const TRAINING_NOTE_MAX = 300;

/** «Als Training zählen» robust lesen (fremde/kaputte Werte → null). Rein. */
export function parseGassiTraining(raw: unknown): GassiTraining | null {
  if (!isObj(raw) || typeof raw.discipline !== 'string') return null;
  const discipline = raw.discipline.trim().slice(0, 60);
  if (!discipline) return null;
  const note = typeof raw.note === 'string' && raw.note.trim() ? raw.note.trim().slice(0, TRAINING_NOTE_MAX) : null;
  return { discipline, note };
}

// ── GPS ──────────────────────────────────────────────────────────────────────
/** Nimmt einen neuen Punkt an oder verwirft ihn (rein; prev = letzter angenommener Punkt). */
export function judgeWalkFix(prev: Fix | null, fix: Fix): FixDecision {
  if (!Number.isFinite(fix.lat) || !Number.isFinite(fix.lng) || !Number.isFinite(fix.t)
    || Math.abs(fix.lat) > 90 || Math.abs(fix.lng) > 180 || (fix.lat === 0 && fix.lng === 0)) return 'invalid';
  if (fix.accuracy != null && fix.accuracy > MAX_ACCURACY_M) return 'inaccurate';
  if (!prev) return 'accept';
  if (fix.t <= prev.t + DUPLICATE_MS) return 'duplicate';
  const d = distanceM(prev, fix);
  const kmh = (d / ((fix.t - prev.t) / 1000)) * 3.6;
  if (kmh > MAX_WALK_KMH && d > JUMP_MIN_M) return 'jump';
  return 'accept';
}

/** Zusammenpassende verworfene Punkte über so lange heissen: der Bezugspunkt ist überholt. */
export const REANCHOR_MIN_FIXES = 3;
export const REANCHOR_MIN_SPAN_MS = 6000;
const MAX_JUMP_CANDIDATES = 20;

/**
 * Neue Punkte übernehmen (rein). Wie beim Zughund: ein einzelner Ausreisser bleibt
 * verworfen, aber nach mehreren zusammenpassenden «Sprüngen» wird an der neuen Position
 * weiter aufgezeichnet, statt für immer stehen zu bleiben (z. B. nach einem Funkloch).
 */
export function ingestWalkFixes(
  points: readonly Fix[], candidates: readonly Fix[], fixes: readonly Fix[], maxPoints: number,
): { points: Fix[]; candidates: Fix[]; accepted: number } {
  const out = [...points];
  let cand = [...candidates];
  let accepted = 0;
  const take = (f: Fix) => { if (out.length < maxPoints) { out.push(f); accepted++; } };
  for (const f of [...fixes].sort((a, b) => a.t - b.t)) {
    if (out.length >= maxPoints) break;
    const decision = judgeWalkFix(out[out.length - 1] ?? null, f);
    if (decision === 'accept') { take(f); cand = []; continue; }
    if (decision !== 'jump') continue;
    const last = cand[cand.length - 1];
    const chain = last ? judgeWalkFix(last, f) : 'jump';
    if (chain === 'duplicate') continue;
    cand = chain === 'accept' ? [...cand, f].slice(-MAX_JUMP_CANDIDATES) : [f];
    if (cand.length >= REANCHOR_MIN_FIXES && cand[cand.length - 1].t - cand[0].t >= REANCHOR_MIN_SPAN_MS) {
      for (const c of cand) take(c);
      cand = [];
    }
  }
  return { points: out, candidates: cand, accepted };
}

/** Längere Lücken (Pause-Knopf, Funkloch) werden nicht als gerade Strecke gezählt (s). */
export const MAX_GAP_S = 120;

/** Strecke in Metern aus angenommenen Punkten. Lücken über MAX_GAP_S zählen nicht. */
export function walkDistanceM(points: readonly Fix[]): number {
  let d = 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i];
    if ((b.t - a.t) / 1000 > MAX_GAP_S) continue;
    d += distanceM(a, b);
  }
  return Math.round(d);
}

/** Dauer ohne Pausen in Sekunden (Startknopf bis Ende, nicht erster GPS-Punkt). */
export function walkDurationS(startedAt: number, endedAt: number, pausedMs: number): number {
  return Math.max(0, Math.round((endedAt - startedAt - Math.max(0, pausedMs)) / 1000));
}

// ── Datenschutz: Route speichern ─────────────────────────────────────────────
/**
 * Route für die Speicherung: verdichtet (Punkte näher als stepM am vorigen fallen weg),
 * bei 'noHome' ohne jeden Punkt in einer Heimzone (und ohne Verbindungslinie durch sie),
 * bei 'none' leer. Die Eingabe bleibt unverändert. Rein.
 */
export function routeForStorage(
  points: readonly Fix[], startedAt: number, mode: RouteMode, zones: readonly HomeZone[], stepM = 8, max = MAX_ROUTE_POINTS,
): { route: RouteTuple[][]; homeCut: boolean } {
  if (mode === 'none' || !points.length) return { route: [], homeCut: false };
  const useZones = mode === 'noHome' && zones.length > 0;
  const parts: Fix[][] = [];
  let cur: Fix[] = [];
  let prev: Fix | null = null;
  let homeCut = false;
  const flush = () => { if (cur.length) parts.push(cur); cur = []; };
  for (const p of points) {
    const inside = useZones && insideHomeZone(p, zones);
    const gap = prev != null && (p.t - prev.t) / 1000 > MAX_GAP_S;
    const crosses = useZones && prev != null && !inside && !insideHomeZone(prev, zones) && chordCrossesZone(prev, p, zones);
    if (inside) { homeCut = true; flush(); prev = p; continue; }
    if (gap || crosses) { if (crosses) homeCut = true; flush(); }
    const last = cur[cur.length - 1];
    if (!last || distanceM(last, p) >= stepM) cur.push(p);
    prev = p;
  }
  flush();
  // Zu viele Punkte: gleichmässig ausdünnen (Anfang und Ende jedes Teilstücks bleiben).
  const total = parts.reduce((s, x) => s + x.length, 0);
  const thin = total > max ? Math.ceil(total / max) : 1;
  const r6 = (v: number) => Math.round(v * 1e6) / 1e6;
  const route = parts.map(part => part.filter((_, i) => thin === 1 || i % thin === 0 || i === part.length - 1)
    .map(p => [r6(p.lat), r6(p.lng), Math.max(0, Math.round((p.t - startedAt) / 1000))] as RouteTuple));
  return { route: route.filter(r => r.length > 0), homeCut };
}

/** Markierungen für die Speicherung: Ort nur, wo auch die Route gespeichert wird. Rein. */
export function marksForStorage(marks: readonly WalkMark[], mode: RouteMode, zones: readonly HomeZone[]): WalkMark[] {
  return marks.slice(0, MAX_MARKS).map(m => {
    if (mode === 'none' || m.lat == null || m.lng == null) return { ...m, lat: null, lng: null };
    if (mode === 'noHome' && insideHomeZone({ lat: m.lat, lng: m.lng }, zones)) return { ...m, lat: null, lng: null };
    const r6 = (v: number) => Math.round(v * 1e6) / 1e6;
    return { ...m, lat: r6(m.lat), lng: r6(m.lng) };
  });
}

export function countMarks(marks: readonly Pick<WalkMark, 'kind'>[]): Record<MarkKind, number> {
  const out: Record<MarkKind, number> = { pee: 0, poo: 0 };
  for (const m of marks) if (m.kind === 'pee' || m.kind === 'poo') out[m.kind]++;
  return out;
}

// ── robustes Lesen ───────────────────────────────────────────────────────────
type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v);
const num = (v: unknown, min: number, max: number): number | null =>
  (typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max ? v : null);

export function parseDogIds(v: unknown): string[] {
  return Array.isArray(v)
    ? [...new Set(v.filter((x): x is string => typeof x === 'string' && x.length > 0 && x.length <= 64))].slice(0, MAX_DOGS_PER_WALK)
    : [];
}

function parseRoute(v: unknown): RouteTuple[][] {
  if (!Array.isArray(v)) return [];
  const out: RouteTuple[][] = [];
  let count = 0;
  for (const part of v) {
    if (!Array.isArray(part)) continue;
    const list: RouteTuple[] = [];
    for (const p of part) {
      if (!Array.isArray(p) || count >= MAX_ROUTE_POINTS) continue;
      const lat = num(p[0], -90, 90), lng = num(p[1], -180, 180), t = num(p[2], 0, 7 * 86_400);
      if (lat == null || lng == null || t == null) continue;
      list.push([lat, lng, t]);
      count++;
    }
    if (list.length) out.push(list);
  }
  return out;
}

export function parseMarks(v: unknown): WalkMark[] {
  if (!Array.isArray(v)) return [];
  const out: WalkMark[] = [];
  for (const raw of v) {
    if (!isObj(raw) || (raw.kind !== 'pee' && raw.kind !== 'poo')) continue;
    const t = num(raw.t, 0, 7 * 86_400);
    if (t == null) continue;
    const lat = num(raw.lat, -90, 90), lng = num(raw.lng, -180, 180);
    out.push({ kind: raw.kind, t, lat: lat != null && lng != null ? lat : null, lng: lat != null && lng != null ? lng : null });
    if (out.length >= MAX_MARKS) break;
  }
  return out;
}

/** Liest Gassi-Angaben robust (Teilstände und künftige Felder führen nie zu einem Fehler). */
export function parseGassiData(raw: unknown): GassiData | null {
  if (!isObj(raw) || raw.version !== GASSI_DATA_VERSION) return null;
  const note = typeof raw.note === 'string' && raw.note.trim() ? raw.note.trim().slice(0, 500) : null;
  return {
    version: GASSI_DATA_VERSION,
    dogIds: parseDogIds(raw.dogIds),
    distanceM: num(raw.distanceM, 0, 1_000_000) ?? 0,
    durationS: num(raw.durationS, 0, 7 * 86_400) ?? 0,
    tempC: num(raw.tempC, -60, 60),
    // Gespeicherte Spaziergänge behalten ihren Wert (Altwert 'noHome' erklärt fehlende Heimzonen-Stücke).
    routeMode: ROUTE_MODES.includes(raw.routeMode as RouteMode) ? raw.routeMode as RouteMode : 'noHome',
    route: parseRoute(raw.route),
    homeCut: raw.homeCut === true,
    marks: parseMarks(raw.marks),
    note,
    // Nur vorhanden, wenn der Lauf eine gültige geplante Strecke hat (ältere Daten bleiben unverändert).
    ...(() => { const planned = parsePlannedSummary(raw.plannedRoute); return planned ? { plannedRoute: planned } : {}; })(),
    // Nachgetragen: nur das Kennzeichen übernehmen, wenn es ausdrücklich gesetzt ist.
    ...(raw.manual === true ? { manual: true as const } : {}),
    ...(() => { const training = parseGassiTraining(raw.training); return training ? { training } : {}; })(),
  };
}

// ── Spaziergang nachtragen ───────────────────────────────────────────────────
/** Grenzen beim Nachtragen. Dauer in Minuten, Strecke in km. */
export const MANUAL_LIMITS = {
  durationMin: { min: 5, max: 600, step: 5, start: 30 },
  km: { max: 60 },
  marks: { max: 20 },
  /** So weit zurück darf ein Tag liegen (Tage). */
  maxAgeDays: 365,
} as const;

export interface ManualWalkInput {
  dogIds: readonly string[];
  /** Start (Ortszeit, ms). */
  startMs: number;
  durationMin: number;
  /** Freiwillige Strecke; null = keine Angabe. */
  km: number | null;
  pee: number;
  poo: number;
  note: string | null;
}

export type ManualWalkError = 'noDog' | 'future' | 'tooOld' | 'duration' | 'endFuture' | 'km';

/**
 * Nachgetragenen Spaziergang prüfen und in Gassi-Angaben umwandeln (rein).
 * Ohne Route (routeMode 'none'), Pipi/Kot nur als Anzahl ohne Ort, Kennzeichen `manual`.
 */
export function buildManualWalk(input: ManualWalkInput, nowMs: number):
  { ok: true; data: GassiData; startedAt: string; endedAt: string } | { ok: false; error: ManualWalkError } {
  const dogIds = parseDogIds([...input.dogIds]);
  if (!dogIds.length) return { ok: false, error: 'noDog' };
  if (!Number.isFinite(input.startMs) || input.startMs > nowMs + 60_000) return { ok: false, error: 'future' };
  if (input.startMs < nowMs - MANUAL_LIMITS.maxAgeDays * 86_400_000) return { ok: false, error: 'tooOld' };
  const dl = MANUAL_LIMITS.durationMin;
  if (!Number.isFinite(input.durationMin) || input.durationMin < dl.min || input.durationMin > dl.max) return { ok: false, error: 'duration' };
  // Nachtragen heisst: Der Spaziergang ist vorbei. Auch das Ende darf nicht in der Zukunft liegen.
  if (input.startMs + Math.round(input.durationMin) * 60_000 > nowMs + 60_000) return { ok: false, error: 'endFuture' };
  const km = input.km;
  if (km != null && (!Number.isFinite(km) || km < 0 || km > MANUAL_LIMITS.km.max)) return { ok: false, error: 'km' };
  const count = (n: number) => Math.min(MANUAL_LIMITS.marks.max, Math.max(0, Math.round(Number.isFinite(n) ? n : 0)));
  const marks: WalkMark[] = [
    ...Array.from({ length: count(input.pee) }, () => ({ kind: 'pee' as const, t: 0, lat: null, lng: null })),
    ...Array.from({ length: count(input.poo) }, () => ({ kind: 'poo' as const, t: 0, lat: null, lng: null })),
  ];
  const durationS = Math.round(input.durationMin) * 60;
  const note = input.note?.trim() ? input.note.trim().slice(0, 500) : null;
  return {
    ok: true,
    startedAt: new Date(input.startMs).toISOString(),
    endedAt: new Date(input.startMs + durationS * 1000).toISOString(),
    data: {
      version: GASSI_DATA_VERSION, dogIds, distanceM: km != null ? Math.round(km * 1000) : 0, durationS,
      tempC: null, routeMode: 'none', route: [], homeCut: false, marks, note, manual: true,
    },
  };
}

/** «2,5» oder «2.5» → 2.5; leer → null; Unsinn → NaN (rein). */
export function parseKmInput(text: string): number | null {
  const t = text.trim().replace(',', '.');
  if (!t) return null;
  return /^\d{0,3}(\.\d{0,2})?$/.test(t) && t !== '.' ? Number(t) : NaN;
}

// ── Wochenziel ───────────────────────────────────────────────────────────────
export type GoalUnit = 'min' | 'km' | 'none';
export const GOAL_UNITS: readonly GoalUnit[] = ['min', 'km', 'none'];
export interface WalkGoal {
  unit: GoalUnit;
  target: number;
  /** Bewegungstyp für den Richtwert (nur Vorschlag, optional). */
  energy?: 'calm' | 'medium' | 'active' | null;
  /** Training: Einheiten pro Woche. null/fehlt = automatisch, 0 = aus (siehe activity.ts). */
  training?: number | null;
  /** Zughundesport: km pro Woche. null/fehlt = automatisch, 0 = aus. */
  pullKm?: number | null;
  /**
   * Kein eigenes Spazier-Ziel gewählt: Es gilt der Richtwert nach Rasse und Alter
   * (`resolveGoal`). `unit`/`target` sind dann nur Platzhalter (`AUTO_GOAL`). Im Konto:
   * Zeile mit leerem `unit` (Migration 20261231120000), damit Training/Zughund/Bewegungstyp
   * gespeichert werden können, ohne den Richtwert als eigenes Ziel festzuschreiben.
   */
  auto?: true;
}

/** Platzhalter für ein Ziel «automatisch» (nie direkt anzeigen, immer über `resolveGoal`). */
export const AUTO_GOAL: WalkGoal = { unit: 'min', target: 0, auto: true };

const ENERGY_VALUES = ['calm', 'medium', 'active'] as const;
const extraNum = (v: unknown, max: number): number | null => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN;
  if (!Number.isFinite(n) || n < 0) return null;
  return n === 0 ? 0 : Math.min(max, Math.max(1, Math.round(n)));
};
/** Zusatzangaben (Bewegungstyp, Training, Zughund) bereinigt übernehmen; Fehlendes weglassen. */
function goalExtras(raw: Partial<WalkGoal> | Record<string, unknown>): Pick<WalkGoal, 'energy' | 'training' | 'pullKm'> {
  const r = raw as Record<string, unknown>;
  const out: Pick<WalkGoal, 'energy' | 'training' | 'pullKm'> = {};
  if (typeof r.energy === 'string' && (ENERGY_VALUES as readonly string[]).includes(r.energy)) out.energy = r.energy as WalkGoal['energy'];
  const t = extraNum(r.training, 14); if (t != null) out.training = t;
  const k = extraNum(r.pullKm ?? r.pull_km, 300); if (k != null) out.pullKm = k;
  return out;
}

/** Grenzen und Schritte der Zielwahl. */
export const GOAL_LIMITS: Record<Exclude<GoalUnit, 'none'>, { min: number; max: number; step: number }> = {
  min: { min: 30, max: 2100, step: 15 },
  km: { min: 1, max: 200, step: 1 },
};

export function clampGoal(goal: WalkGoal): WalkGoal {
  const extras = goalExtras(goal);
  if (goal.auto) return { ...AUTO_GOAL, ...extras };
  if (goal.unit === 'none') return { unit: 'none', target: 0, ...extras };
  const l = GOAL_LIMITS[goal.unit];
  const t = Number.isFinite(goal.target) ? goal.target : l.min;
  return { unit: goal.unit, target: Math.min(l.max, Math.max(l.min, Math.round(t / l.step) * l.step)), ...extras };
}

export function parseGoal(raw: unknown): WalkGoal | null {
  // «automatisch»: Konto-Zeile mit leerem unit oder Geräte-Kopie mit auto-Markierung.
  if (isObj(raw) && (raw.auto === true || raw.unit === null)) return { ...AUTO_GOAL, ...goalExtras(raw) };
  if (!isObj(raw) || !GOAL_UNITS.includes(raw.unit as GoalUnit)) return null;
  const target = typeof raw.target === 'number' ? raw.target : typeof raw.target === 'string' ? Number(raw.target) : NaN;
  if (raw.unit !== 'none' && !Number.isFinite(target)) return null;
  return clampGoal({ ...goalExtras(raw), unit: raw.unit as GoalUnit, target });
}

/**
 * Startwert, solange kein eigenes Ziel gesetzt ist: Minuten pro Woche nach Alter.
 * Nur ein Vorschlag (keine tierärztliche Empfehlung), frei änderbar.
 */
export function defaultGoal(birthDate: string | null | undefined, nowMs: number): WalkGoal {
  const born = birthDate ? Date.parse(birthDate) : NaN;
  const years = Number.isFinite(born) ? (nowMs - born) / (365.25 * 86_400_000) : null;
  if (years != null && years >= 0 && years < 1) return { unit: 'min', target: 150 };
  if (years != null && years >= 10) return { unit: 'min', target: 210 };
  return { unit: 'min', target: 300 };
}

/** Montag 00:00 Ortszeit der Woche von `ms`. */
export function weekStartMs(ms: number): number {
  const d = new Date(ms);
  const offset = (d.getDay() + 6) % 7;
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() - offset).getTime();
}

/**
 * Hunde eines gespeicherten Nachtrags, die nicht (mehr) in der Hundeliste sind (gelöscht,
 * nicht mehr geteilt). Reihenfolge wie gespeichert. Der Bildschirm zeigt sie als eigene
 * Chips, damit sie sichtbar und abwählbar sind; nichts wird still entfernt.
 */
export function missingDogIds(savedIds: readonly string[], knownIds: readonly string[]): string[] {
  const known = new Set(knownIds);
  return [...new Set(savedIds)].filter(id => !known.has(id));
}

/**
 * Hund in der Auswahl umschalten. Abwählen geht immer; Dazuwählen nur bis zur Grenze.
 * `full` = Grenze erreicht, Auswahl unverändert. Die Reihenfolge bleibt erhalten
 * (der erste Hund ist der Haupthund der Zeile).
 */
export function toggleDogSelection(current: readonly string[], dogId: string, max: number = MAX_DOGS_PER_WALK): { ids: string[]; full: boolean } {
  if (current.includes(dogId)) return { ids: current.filter(x => x !== dogId), full: false };
  if (current.length >= max) return { ids: [...current], full: true };
  return { ids: [...current, dogId], full: false };
}

/** Ein Spaziergang, auf das Nötige reduziert. */
export interface WalkLite {
  id: string; startedAt: string | null; dogIds: readonly string[]; distanceM: number; durationS: number;
  /** Nachgetragen (ohne GPS): zählt fürs Wochenziel, aber nicht für die Gassi-km-Abzeichen. */
  manual?: boolean;
}

/** Beitrag eines Spaziergangs in der Zieleinheit (Minuten bzw. km). */
export function walkAmount(w: Pick<WalkLite, 'distanceM' | 'durationS'>, unit: GoalUnit): number {
  if (unit === 'km') return w.distanceM / 1000;
  return w.durationS / 60;
}

function walksInWeek(walks: readonly WalkLite[], dogId: string, weekStart: number): WalkLite[] {
  const end = weekStart + 7 * 86_400_000 + 3_600_000;   // +1 h: Zeitumstellung
  const nextStart = weekStartMs(end);
  return walks.filter(w => {
    if (!w.dogIds.includes(dogId) || !w.startedAt) return false;
    const t = Date.parse(w.startedAt);
    return Number.isFinite(t) && t >= weekStart && t < nextStart;
  });
}

export interface WeekProgress { done: number; target: number; ratio: number; reached: boolean; unit: GoalUnit }

export function weekProgress(walks: readonly WalkLite[], dogId: string, goal: WalkGoal, nowMs: number): WeekProgress {
  const unit = goal.unit === 'none' ? 'min' : goal.unit;
  const done = walksInWeek(walks, dogId, weekStartMs(nowMs)).reduce((s, w) => s + walkAmount(w, unit), 0);
  const target = goal.unit === 'none' ? 0 : goal.target;
  const ratio = target > 0 ? Math.min(1, done / target) : 0;
  return { done, target, ratio, reached: target > 0 && done >= target, unit: goal.unit };
}

/** Menge je Wochentag (Mo … So) der Woche von nowMs, in der Zieleinheit. */
export function dailyAmounts(walks: readonly WalkLite[], dogId: string, unit: GoalUnit, nowMs: number): number[] {
  const start = weekStartMs(nowMs);
  const out = [0, 0, 0, 0, 0, 0, 0];
  for (const w of walksInWeek(walks, dogId, start)) {
    const d = new Date(Date.parse(w.startedAt as string));
    out[(d.getDay() + 6) % 7] += walkAmount(w, unit === 'none' ? 'min' : unit);
  }
  return out;
}

/** Wochen-Anfänge, in denen das Ziel erreicht wurde (aufsteigend). */
function reachedWeeks(walks: readonly WalkLite[], dogId: string, goal: WalkGoal): number[] {
  if (goal.unit === 'none' || !(goal.target > 0)) return [];
  const sums = new Map<number, number>();
  for (const w of walks) {
    if (!w.dogIds.includes(dogId) || !w.startedAt) continue;
    const t = Date.parse(w.startedAt);
    if (!Number.isFinite(t)) continue;
    const ws = weekStartMs(t);
    sums.set(ws, (sums.get(ws) ?? 0) + walkAmount(w, goal.unit));
  }
  return [...sums.entries()].filter(([, v]) => v >= goal.target).map(([k]) => k).sort((a, b) => a - b);
}

const nextWeek = (ws: number) => weekStartMs(ws + 7 * 86_400_000 + 3_600_000);

/**
 * Laufende Serie: so viele Wochen in Folge mit erreichtem Ziel, bis heute. Die laufende
 * Woche zählt mit, wenn das Ziel schon erreicht ist; sonst zählt die Serie bis letzte Woche.
 */
export function currentStreak(walks: readonly WalkLite[], dogId: string, goal: WalkGoal, nowMs: number): number {
  const set = new Set(reachedWeeks(walks, dogId, goal));
  let ws = weekStartMs(nowMs);
  if (!set.has(ws)) ws = weekStartMs(ws - 86_400_000);
  let n = 0;
  while (set.has(ws)) { n++; ws = weekStartMs(ws - 86_400_000); }
  return n;
}

/** Längste Serie überhaupt (für Abzeichen: geht nie verloren). */
export function longestStreak(walks: readonly WalkLite[], dogId: string, goal: WalkGoal): number {
  const weeks = reachedWeeks(walks, dogId, goal);
  let best = 0, run = 0, prev: number | null = null;
  for (const w of weeks) {
    run = prev != null && nextWeek(prev) === w ? run + 1 : 1;
    best = Math.max(best, run);
    prev = w;
  }
  return best;
}

// ── Anzeige ──────────────────────────────────────────────────────────────────
/** 41 → «41 min», 205 → «3:25 h». */
export function formatMinutes(min: number): string {
  const m = Math.max(0, Math.round(min));
  if (m < 60) return `${m} min`;
  return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')} h`;
}

export function formatKm(meters: number, comma: boolean): string {
  const s = (Math.max(0, meters) / 1000).toFixed(2);
  return comma ? s.replace('.', ',') : s;
}

/** Zielmenge mit Einheit: Minuten als Zeit, km mit einer Nachkommastelle. */
export function formatAmount(v: number, unit: GoalUnit, comma: boolean): string {
  if (unit === 'km') { const s = (Math.round(v * 10) / 10).toFixed(1); return `${comma ? s.replace('.', ',') : s} km`; }
  return formatMinutes(v);
}

/** Tempo «18:14» (min/km). Unter 100 m oder ohne Dauer: null (wäre nicht aussagekräftig). */
export function formatWalkPace(distanceM: number, durationS: number): string | null {
  if (!(distanceM >= 100) || !(durationS > 0)) return null;
  const secPerKm = Math.round(durationS / (distanceM / 1000));
  if (secPerKm > 99 * 60) return null;
  return `${Math.floor(secPerKm / 60)}:${String(secPerKm % 60).padStart(2, '0')}`;
}

/** Warum es keine Karte gibt (null = Route vorhanden). */
export function missingRouteReason(d: Pick<GassiData, 'routeMode' | 'route' | 'homeCut'>): 'none' | 'home' | 'other' | null {
  if (d.route.some(seg => seg.length >= 2)) return null;
  if (d.routeMode === 'none') return 'none';
  return d.homeCut ? 'home' : 'other';
}

/** Uhr «23:41» bzw. «1:05:12». */
export function formatClock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  const mm = String(m).padStart(h ? 2 : 1, '0'), ss = String(sec).padStart(2, '0');
  return h ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

/**
 * Eigenes Ziel des Hundes, sonst `fallback` (Richtwert nach Rasse, siehe activity.ts autoGoal),
 * sonst der Startwert nach Alter.
 */
export function resolveGoal(
  goals: Readonly<Record<string, WalkGoal>>, dogId: string, birthDate: string | null | undefined, nowMs: number, fallback?: WalkGoal,
): WalkGoal {
  const stored = goals[dogId];
  if (stored && !stored.auto) return stored;
  const base = fallback ?? defaultGoal(birthDate, nowMs);
  // «automatisch»: Richtwert, aber gespeicherte Zusatzangaben (Training, Zughund, Bewegungstyp) behalten.
  return stored ? { ...base, ...goalExtras(stored) } : base;
}

/**
 * Werte für die Gassi-Abzeichen: Strecke aller Spaziergänge (je Spaziergang einmal, auch
 * mit mehreren Hunden) und die längste Serie mit erreichtem Wochenziel über alle Hunde.
 * Nachgetragene Spaziergänge zählen für die Serie, aber nicht für die Strecke.
 * Mit `dogId` nur dieser Hund. Gemessen am heutigen Ziel des Hundes (einfach und stabil).
 */
export function walkBadgeStats(
  walks: readonly WalkLite[],
  goals: Readonly<Record<string, WalkGoal>>,
  dogs: readonly { id: string; birth_date?: string | null }[],
  dogId: string | null,
  nowMs: number,
  /** Startziel je Hund ohne eigenes Ziel (Richtwert nach Rasse); ohne: Startwert nach Alter. */
  fallbackFor?: (dog: { id: string; birth_date?: string | null }) => WalkGoal,
): { meters: number; bestStreak: number } {
  const mine = dogId ? walks.filter(w => w.dogIds.includes(dogId)) : walks;
  // Nachgetragene km sind nicht gemessen und zählen deshalb nicht für die km-Abzeichen (Serie schon).
  const meters = mine.reduce((s, w) => s + (!w.manual && Number.isFinite(w.distanceM) && w.distanceM > 0 ? w.distanceM : 0), 0);
  const list = dogId ? dogs.filter(d => d.id === dogId) : dogs;
  let bestStreak = 0;
  for (const d of list) bestStreak = Math.max(bestStreak, longestStreak(mine, d.id, resolveGoal(goals, d.id, d.birth_date ?? null, nowMs, fallbackFor?.(d))));
  return { meters, bestStreak };
}

/** Zielwert kurz: «5 h» statt «5:00 h», «20 km» statt «20,0 km» (sonst wie formatAmount). */
export function formatTarget(v: number, unit: GoalUnit, comma: boolean): string {
  if (unit === 'km' && Number.isInteger(v)) return `${v} km`;
  if (unit !== 'km' && Math.round(v) % 60 === 0 && v >= 60) return `${Math.round(v) / 60} h`;
  return formatAmount(v, unit, comma);
}
