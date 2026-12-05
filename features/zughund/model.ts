// Zughundesport (Canicross, Bikejöring, Scooter, Skijöring, Dogtrekking) – Datenmodell
// und reine Logik. Kein React, kein Netz, kein Speicher.
//
// Grundsatz (wie Mantrailing): eigener Sitzungstyp training_sessions.type = 'zughund'.
// Fährten (type = 'track') und Mantrails (type = 'mantrail') werden nie berührt; ihre
// Abfragen sehen Zughund-Läufe nicht. Alle Angaben liegen in der bestehenden Spalte
// track_data.zughund (lokal: payload_json.zughund) – keine neue Tabelle, keine Migration.

export const ZUGHUND_SESSION_TYPE = 'zughund' as const;
export const ZUGHUND_CATEGORY = 'Zughundesport' as const;      // = Sparten-Label
export const ZUGHUND_DATA_VERSION = 1 as const;

export type PullDiscipline = 'canicross' | 'bikejoring' | 'scooter' | 'skijoring' | 'dogtrekking';
export type PullGear = 'xback' | 'shortHarness' | 'bungee' | 'waistbelt' | 'booties';
export type PullSurface = 'forest' | 'gravel' | 'asphalt' | 'meadow' | 'snow' | 'sand';
export type PawState = 'ok' | 'red' | 'injured';
export type BreathState = 'recovered' | 'fast';
export type GaitState = 'normal' | 'lame';
export type DriveState = 'low' | 'good' | 'great';
export type HeatLevel = 'good' | 'caution' | 'hot';

export const PULL_DISCIPLINES: readonly PullDiscipline[] = ['canicross', 'bikejoring', 'scooter', 'skijoring', 'dogtrekking'];
export const PULL_GEAR: readonly PullGear[] = ['xback', 'shortHarness', 'bungee', 'waistbelt', 'booties'];
export const PULL_SURFACES: readonly PullSurface[] = ['forest', 'gravel', 'asphalt', 'meadow', 'snow', 'sand'];
export const PAW_STATES: readonly PawState[] = ['ok', 'red', 'injured'];
export const BREATH_STATES: readonly BreathState[] = ['recovered', 'fast'];
export const GAIT_STATES: readonly GaitState[] = ['normal', 'lame'];
export const DRIVE_STATES: readonly DriveState[] = ['low', 'good', 'great'];
export const HEAT_LEVELS: readonly HeatLevel[] = ['good', 'caution', 'hot'];

/** Höchstens so viele Hunde pro Lauf (Gespann). */
export const MAX_DOGS_PER_RUN = 4;
/** Höchstens so viele gespeicherte Routenpunkte (≈ 4000 × 5 m = 20 km volle Auflösung, darüber gröber). */
export const MAX_ROUTE_POINTS = 4000;

export interface DogCheck {
  dogId: string;
  paws: PawState | null;
  breath: BreathState | null;
  gait: GaitState | null;
  drive: DriveState | null;
  note: string | null;
  /** id des Eintrags in der Gesundheitsakte (dog_health_conditions), sobald übernommen. */
  healthConditionId: string | null;
}

export interface HeatSnapshot { tempC: number | null; humidity: number | null; level: HeatLevel | null }

/** Kompakter Routenpunkt: [lat, lng, Sekunden seit Start, Höhe in m oder null]. */
export type RouteTuple = [number, number, number, number | null];

export interface ZughundData {
  version: typeof ZUGHUND_DATA_VERSION;
  discipline: PullDiscipline;
  dogIds: string[];
  gear: PullGear[];
  surfaces: PullSurface[];
  heat: HeatSnapshot | null;
  distanceM: number;
  durationS: number;
  movingS: number;
  elevationGainM: number | null;
  /** Sekunden je vollem Kilometer, in Reihenfolge. */
  splitsS: number[];
  route: RouteTuple[];
  checks: DogCheck[];
}

// ── robustes Lesen ───────────────────────────────────────────────────────────
type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v);
const oneOf = <T extends string>(v: unknown, list: readonly T[]): T | null =>
  (typeof v === 'string' && (list as readonly string[]).includes(v) ? v as T : null);
const listOf = <T extends string>(v: unknown, list: readonly T[]): T[] =>
  Array.isArray(v) ? [...new Set(v.map(x => oneOf(x, list)).filter((x): x is T => !!x))] : [];
const num = (v: unknown, min: number, max: number): number | null =>
  (typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max ? v : null);
const text = (v: unknown, max: number): string | null => {
  if (typeof v !== 'string') return null;
  const t = v.trim();
  return t ? t.slice(0, max) : null;
};
const ids = (v: unknown): string[] =>
  Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === 'string' && x.length > 0 && x.length <= 64))].slice(0, MAX_DOGS_PER_RUN) : [];

export function parseDogCheck(raw: unknown): DogCheck | null {
  if (!isObj(raw) || typeof raw.dogId !== 'string' || !raw.dogId) return null;
  return {
    dogId: raw.dogId,
    paws: oneOf(raw.paws, PAW_STATES),
    breath: oneOf(raw.breath, BREATH_STATES),
    gait: oneOf(raw.gait, GAIT_STATES),
    drive: oneOf(raw.drive, DRIVE_STATES),
    note: text(raw.note, 500),
    healthConditionId: typeof raw.healthConditionId === 'string' && raw.healthConditionId ? raw.healthConditionId : null,
  };
}

function parseRoute(v: unknown): RouteTuple[] {
  if (!Array.isArray(v)) return [];
  const out: RouteTuple[] = [];
  for (const p of v) {
    if (!Array.isArray(p)) continue;
    const lat = num(p[0], -90, 90), lng = num(p[1], -180, 180), t = num(p[2], 0, 7 * 86_400);
    if (lat == null || lng == null || t == null) continue;
    out.push([lat, lng, t, num(p[3], -500, 9000)]);
    if (out.length >= MAX_ROUTE_POINTS) break;
  }
  return out;
}

/** Liest Zughund-Angaben robust (Teilstände und künftige Felder führen nie zu einem Fehler). */
export function parseZughundData(raw: unknown): ZughundData | null {
  if (!isObj(raw) || raw.version !== ZUGHUND_DATA_VERSION) return null;
  const discipline = oneOf(raw.discipline, PULL_DISCIPLINES);
  if (!discipline) return null;
  const heat = isObj(raw.heat)
    ? { tempC: num(raw.heat.tempC, -60, 60), humidity: num(raw.heat.humidity, 0, 100), level: oneOf(raw.heat.level, HEAT_LEVELS) }
    : null;
  return {
    version: ZUGHUND_DATA_VERSION,
    discipline,
    dogIds: ids(raw.dogIds),
    gear: listOf(raw.gear, PULL_GEAR),
    surfaces: listOf(raw.surfaces, PULL_SURFACES),
    heat,
    distanceM: num(raw.distanceM, 0, 1_000_000) ?? 0,
    durationS: num(raw.durationS, 0, 7 * 86_400) ?? 0,
    movingS: num(raw.movingS, 0, 7 * 86_400) ?? 0,
    elevationGainM: num(raw.elevationGainM, 0, 100_000),
    splitsS: Array.isArray(raw.splitsS) ? raw.splitsS.map(x => num(x, 1, 86_400)).filter((x): x is number => x != null).slice(0, 1000) : [],
    route: parseRoute(raw.route),
    checks: Array.isArray(raw.checks) ? raw.checks.map(parseDogCheck).filter((c): c is DogCheck => !!c).slice(0, MAX_DOGS_PER_RUN) : [],
  };
}

export function isZughundSession(row: { type?: string | null } | null | undefined): boolean {
  return row?.type === ZUGHUND_SESSION_TYPE;
}

// ── Hitzeampel ───────────────────────────────────────────────────────────────
// Startwerte aus den IFSS-Rennregeln 2022–2024 (Annex B.III): normale Rennen unter
// 16 °C (Canicross 18 °C) bei unter 85 % Luftfeuchte; darüber nur kurze Strecken; ab
// 22 °C wird ausser bei Canicross nicht mehr angespannt (Canicross: bis 25 °C).
// Nur ein Hinweis, kein Verbot.
export interface HeatLimits { goodBelowC: number; hotFromC: number }

export function heatLimits(discipline: PullDiscipline): HeatLimits {
  return discipline === 'canicross' ? { goodBelowC: 18, hotFromC: 25 } : { goodBelowC: 16, hotFromC: 22 };
}

export const HUMID_PERCENT = 85;

export function heatLevel(tempC: number | null | undefined, humidity: number | null | undefined, discipline: PullDiscipline): HeatLevel | null {
  if (tempC == null || !Number.isFinite(tempC)) return null;
  const { goodBelowC, hotFromC } = heatLimits(discipline);
  let level: HeatLevel = tempC >= hotFromC ? 'hot' : tempC >= goodBelowC ? 'caution' : 'good';
  // Schwüle Luft: eine Stufe strenger (der Hund kühlt über das Hecheln schlechter).
  if (humidity != null && Number.isFinite(humidity) && humidity >= HUMID_PERCENT && tempC >= 10) {
    level = level === 'good' ? 'caution' : 'hot';
  }
  return level;
}

// ── GPS-Punkte ───────────────────────────────────────────────────────────────
export interface Fix { lat: number; lng: number; t: number; accuracy: number | null; altitude: number | null }

/** Unschärfere Punkte werden verworfen (Meter). */
export const MAX_ACCURACY_M = 35;
/** Schneller ist kein Hundegespann – ein solcher Sprung ist ein GPS-Ausreisser (km/h). */
export const MAX_SPEED_KMH = 60;

const R = 6371000;
const rad = (d: number) => (d * Math.PI) / 180;

export function distanceM(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const dLat = rad(b.lat - a.lat), dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

export type FixDecision = 'accept' | 'inaccurate' | 'duplicate' | 'jump' | 'invalid';

/** Nimmt einen neuen Fix an oder verwirft ihn (rein; prev = letzter angenommener Punkt). */
export function judgeFix(prev: Fix | null, fix: Fix): FixDecision {
  if (!Number.isFinite(fix.lat) || !Number.isFinite(fix.lng) || !Number.isFinite(fix.t)
    || Math.abs(fix.lat) > 90 || Math.abs(fix.lng) > 180 || (fix.lat === 0 && fix.lng === 0)) return 'invalid';
  if (fix.accuracy != null && fix.accuracy > MAX_ACCURACY_M) return 'inaccurate';
  if (!prev) return 'accept';
  if (fix.t <= prev.t + 400) return 'duplicate';
  const d = distanceM(prev, fix);
  const kmh = (d / ((fix.t - prev.t) / 1000)) * 3.6;
  if (kmh > MAX_SPEED_KMH && d > 25) return 'jump';
  return 'accept';
}

// ── Auswertung ───────────────────────────────────────────────────────────────
export interface RouteStats {
  distanceM: number;
  durationS: number;
  movingS: number;
  elevationGainM: number | null;
  splitsS: number[];
}

/** Unterhalb dieser Geschwindigkeit gilt ein Abschnitt als Pause (km/h). */
const MOVING_KMH = 2.5;
/** Längere Lücken zählen nicht als Bewegung (z. B. ohne GPS), Sekunden. */
const MAX_GAP_S = 30;
/** Höhenänderungen unter dieser Schwelle sind Rauschen (m). */
const ELEVATION_HYSTERESIS_M = 3;

/**
 * Kennzahlen aus angenommenen Punkten. `pausedS`: von Hand pausierte Zeit, wird von der
 * Gesamtdauer abgezogen. Splits = Zeit je vollem Kilometer (Übergang linear interpoliert).
 */
export function routeStats(points: readonly Fix[], pausedS = 0): RouteStats {
  if (points.length < 2) return { distanceM: 0, durationS: 0, movingS: 0, elevationGainM: null, splitsS: [] };
  let dist = 0, moving = 0, gain = 0, hasAlt = false;
  let ref: number | null = points[0].altitude;
  const splits: number[] = [];
  let lastSplitT = points[0].t;
  let nextKm = 1000;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i];
    const d = distanceM(a, b);
    const dtS = (b.t - a.t) / 1000;
    if (dtS > 0 && dtS <= MAX_GAP_S && (d / dtS) * 3.6 >= MOVING_KMH) moving += dtS;
    while (dist + d >= nextKm && d > 0) {
      const f = (nextKm - dist) / d;
      const tCross = a.t + f * (b.t - a.t);
      splits.push(Math.max(1, Math.round((tCross - lastSplitT) / 1000)));
      lastSplitT = tCross;
      nextKm += 1000;
    }
    dist += d;
    if (b.altitude != null && Number.isFinite(b.altitude)) {
      hasAlt = true;
      if (ref == null) ref = b.altitude;
      else if (b.altitude - ref >= ELEVATION_HYSTERESIS_M) { gain += b.altitude - ref; ref = b.altitude; }
      else if (ref - b.altitude >= ELEVATION_HYSTERESIS_M) ref = b.altitude;
    }
  }
  const total = Math.max(0, (points[points.length - 1].t - points[0].t) / 1000 - Math.max(0, pausedS));
  return {
    distanceM: Math.round(dist),
    durationS: Math.round(total),
    movingS: Math.round(Math.min(moving, total || moving)),
    elevationGainM: hasAlt ? Math.round(gain) : null,
    splitsS: splits,
  };
}

/** Index des schnellsten Kilometers oder null. */
export function fastestSplit(splitsS: readonly number[]): number | null {
  if (!splitsS.length) return null;
  let best = 0;
  for (let i = 1; i < splitsS.length; i++) if (splitsS[i] < splitsS[best]) best = i;
  return best;
}

/** Tempo in Sekunden pro km; null ohne Strecke. */
export function paceSecPerKm(distance: number, seconds: number): number | null {
  if (!(distance > 20) || !(seconds > 0)) return null;
  return Math.round(seconds / (distance / 1000));
}

export function speedKmh(distance: number, seconds: number): number | null {
  if (!(distance > 20) || !(seconds > 0)) return null;
  return Math.round(((distance / seconds) * 3.6) * 10) / 10;
}

/** Läufer:innen denken in min/km, Fahrer:innen in km/h. */
export function showsSpeed(discipline: PullDiscipline): boolean {
  return discipline === 'bikejoring' || discipline === 'scooter';
}

/**
 * Route für die Speicherung verdichten: Punkte näher als `stepM` am vorigen fallen weg
 * (Start und Ende bleiben); ist es dann noch zu viel, wird gleichmässig ausgedünnt.
 */
export function compactRoute(points: readonly Fix[], stepM = 5, max = MAX_ROUTE_POINTS): RouteTuple[] {
  if (!points.length) return [];
  const t0 = points[0].t;
  const kept: Fix[] = [points[0]];
  for (let i = 1; i < points.length; i++) {
    const p = points[i];
    if (i === points.length - 1 || distanceM(kept[kept.length - 1], p) >= stepM) kept.push(p);
  }
  let list = kept;
  if (list.length > max) {
    const step = (list.length - 1) / (max - 1);
    list = Array.from({ length: max }, (_, i) => kept[Math.round(i * step)]);
  }
  const r6 = (v: number) => Math.round(v * 1e6) / 1e6;
  return list.map(p => [r6(p.lat), r6(p.lng), Math.round((p.t - t0) / 1000), p.altitude != null && Number.isFinite(p.altitude) ? Math.round(p.altitude) : null]);
}

// ── Belastung je Hund ────────────────────────────────────────────────────────
export interface LoadRun { dogIds: readonly string[]; startedAt: string | null; distanceM: number }
export interface DogLoad {
  /** km in den letzten 7 Tagen (inkl. heute). */
  weekKm: number;
  /** Durchschnitt km pro Woche in den 4 Wochen davor; null ohne Läufe in dieser Zeit. */
  avgKm: number | null;
  /** Veränderung gegenüber dem Durchschnitt in Prozent; null ohne Vergleich. */
  changePct: number | null;
  level: 'none' | 'ok' | 'high';
}

/** Ab diesem Anstieg gegenüber dem 4-Wochen-Schnitt erscheint ein Hinweis (Startwert, kein Tierarztwert). */
export const LOAD_RISE_PCT = 30;
/** …und nur, wenn der Anstieg mindestens so viele km ausmacht. */
const LOAD_RISE_MIN_KM = 3;

export function dogLoad(runs: readonly LoadRun[], dogId: string, nowMs: number): DogLoad {
  const day = 86_400_000;
  let week = 0, before = 0, beforeRuns = 0;
  for (const r of runs) {
    if (!r.dogIds.includes(dogId)) continue;
    const t = r.startedAt ? Date.parse(r.startedAt) : NaN;
    if (!Number.isFinite(t) || t > nowMs + day || !(r.distanceM > 0)) continue;
    const age = nowMs - t;
    if (age < 7 * day) week += r.distanceM;
    else if (age < 35 * day) { before += r.distanceM; beforeRuns++; }
  }
  const weekKm = Math.round(week / 100) / 10;
  if (!beforeRuns) return { weekKm, avgKm: null, changePct: null, level: weekKm > 0 ? 'ok' : 'none' };
  const avgKm = Math.round(before / 4 / 100) / 10;
  const changePct = avgKm > 0 ? Math.round(((weekKm - avgKm) / avgKm) * 100) : null;
  const high = changePct != null && changePct > LOAD_RISE_PCT && weekKm - avgKm >= LOAD_RISE_MIN_KM;
  return { weekKm, avgKm, changePct, level: high ? 'high' : weekKm > 0 ? 'ok' : 'none' };
}

// ── Hundecheck → Gesundheitsakte ─────────────────────────────────────────────
export function emptyCheck(dogId: string): DogCheck {
  return { dogId, paws: null, breath: null, gait: null, drive: null, note: null, healthConditionId: null };
}

/** Auffälligkeiten, die in die Gesundheitsakte gehören (Atmung allein nicht – sie erholt sich meist). */
export type CheckIssue = 'pawsRed' | 'pawsInjured' | 'lame';

export function checkIssues(c: DogCheck): CheckIssue[] {
  const out: CheckIssue[] = [];
  if (c.paws === 'red') out.push('pawsRed');
  if (c.paws === 'injured') out.push('pawsInjured');
  if (c.gait === 'lame') out.push('lame');
  return out;
}

export function needsHealthEntry(c: DogCheck): boolean {
  return checkIssues(c).length > 0 && !c.healthConditionId;
}
