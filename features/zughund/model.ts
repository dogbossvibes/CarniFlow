// Zughundesport (Canicross, Bikejöring, Scooter, Skijöring, Dogtrekking) – Datenmodell
// und reine Logik. Kein React, kein Netz, kein Speicher.
//
// Grundsatz (wie Mantrailing): eigener Sitzungstyp training_sessions.type = 'zughund'.
// Fährten (type = 'track') und Mantrails (type = 'mantrail') werden nie berührt; ihre
// Abfragen sehen Zughund-Läufe nicht. Alle Angaben liegen in der bestehenden Spalte
// track_data.zughund (lokal: payload_json.zughund) – keine neue Tabelle, keine Migration.
import { parsePlannedSummary, type PlannedSummary } from '@/features/route-plans/model';

export const ZUGHUND_SESSION_TYPE = 'zughund' as const;
export const ZUGHUND_CATEGORY = 'Zughundesport' as const;      // = Sparten-Label
export const ZUGHUND_DATA_VERSION = 1 as const;

export type PullDiscipline = 'canicross' | 'bikejoring' | 'scooter' | 'skijoring' | 'dogtrekking';
export type PullGear = 'xback' | 'shortHarness' | 'bungee' | 'waistbelt' | 'booties'
  | 'antenna' | 'helmet' | 'skijorBelt' | 'trekHarness' | 'dogPack'
  | 'hback' | 'vback'
  // «Läuft frei mit»: wie der Hund dabei ist (11.12.)
  | 'offLeash' | 'handLeash' | 'beltLeash' | 'bikeSpacer';
/** Zieht der Hund eingespannt oder läuft er frei mit (11.12.)? Ältere Läufe: 'pull'. */
export type DogMode = 'pull' | 'free';
export const DOG_MODES: readonly DogMode[] = ['pull', 'free'];
export type PullSurface = 'forest' | 'gravel' | 'asphalt' | 'meadow' | 'snow' | 'sand'
  | 'loipe' | 'piste' | 'snowpath' | 'mountain';
export type SkiTechnique = 'classic' | 'skating';
/** Ballen und Krallen (Zusatzfrage bei Dogtrekking). */
export type PadState = 'ok' | 'worn' | 'torn';
export type PawState = 'ok' | 'red' | 'injured';
export type BreathState = 'recovered' | 'fast';
export type GaitState = 'normal' | 'lame';
export type DriveState = 'low' | 'good' | 'great';
export type HeatLevel = 'good' | 'caution' | 'hot';

export const PULL_DISCIPLINES: readonly PullDiscipline[] = ['canicross', 'bikejoring', 'scooter', 'skijoring', 'dogtrekking'];
export const PULL_GEAR: readonly PullGear[] = [
  'xback', 'shortHarness', 'bungee', 'waistbelt', 'booties', 'antenna', 'helmet', 'skijorBelt', 'trekHarness', 'dogPack',
  'hback', 'vback', 'offLeash', 'handLeash', 'beltLeash', 'bikeSpacer',
];
export const PULL_SURFACES: readonly PullSurface[] = [
  'forest', 'gravel', 'asphalt', 'meadow', 'snow', 'sand', 'loipe', 'piste', 'snowpath', 'mountain',
];
export const SKI_TECHNIQUES: readonly SkiTechnique[] = ['classic', 'skating'];
export const PAD_STATES: readonly PadState[] = ['ok', 'worn', 'torn'];

// ── je Sportart ──────────────────────────────────────────────────────────────
// Auswahl beim Start. Gespeicherte Läufe behalten ihre Angaben, auch wenn eine
// Angabe hier nicht mehr angeboten würde (PULL_GEAR/PULL_SURFACES bleiben vollständig).
const ROAD_SURFACES: readonly PullSurface[] = ['forest', 'gravel', 'asphalt', 'meadow', 'sand', 'snow'];
/** Zuggeschirre (mit ⓘ erklärt). «shortHarness» heisst seit 11.12. «Y-Kurzgeschirr». */
export const PULL_HARNESSES: readonly PullGear[] = ['xback', 'hback', 'vback', 'shortHarness'];
const WHEEL_OTHER: readonly PullGear[] = ['antenna', 'bungee', 'helmet', 'booties'];

/** Geschirr je Sportart (eigene Zeile beim Start). */
export const HARNESS_BY_DISCIPLINE: Record<PullDiscipline, readonly PullGear[]> = {
  canicross: PULL_HARNESSES,
  bikejoring: PULL_HARNESSES,
  scooter: PULL_HARNESSES,
  skijoring: PULL_HARNESSES,
  dogtrekking: ['trekHarness'],
};
/** Übriges Material je Sportart (eingespannt). */
export const OTHER_GEAR_BY_DISCIPLINE: Record<PullDiscipline, readonly PullGear[]> = {
  canicross: ['waistbelt', 'bungee', 'booties'],
  bikejoring: WHEEL_OTHER,
  scooter: WHEEL_OTHER,
  skijoring: ['skijorBelt', 'bungee', 'booties'],
  dogtrekking: ['waistbelt', 'bungee', 'dogPack', 'booties'],
};
/** Gesamte Auswahl eingespannt (Geschirr + Material). */
export const GEAR_BY_DISCIPLINE: Record<PullDiscipline, readonly PullGear[]> = Object.fromEntries(
  PULL_DISCIPLINES.map(d => [d, [...HARNESS_BY_DISCIPLINE[d], ...OTHER_GEAR_BY_DISCIPLINE[d]]]),
) as unknown as Record<PullDiscipline, readonly PullGear[]>;

/** «Läuft frei mit» gibt es bei Canicross (Joggen) und Bikejöring (Velo). */
export function allowsFree(d: PullDiscipline): boolean { return d === 'canicross' || d === 'bikejoring'; }
/** Gilt für diesen Lauf «Läuft frei mit»? */
export function isFree(d: PullDiscipline, mode: DogMode | null | undefined): boolean { return mode === 'free' && allowsFree(d); }
/** Frei mitlaufend: wie der Hund dabei ist. */
export function companionFor(d: PullDiscipline): readonly PullGear[] {
  return d === 'bikejoring' ? ['offLeash', 'handLeash', 'bikeSpacer'] : ['offLeash', 'handLeash', 'beltLeash'];
}
/** Frei mitlaufend: übriges Material. */
export function freeOtherFor(d: PullDiscipline): readonly PullGear[] { return d === 'bikejoring' ? ['helmet', 'booties'] : ['booties']; }
/** Alles, was beim Start angeboten wird (für keepAllowed beim Wechsel). */
export function gearOffered(d: PullDiscipline, mode: DogMode): readonly PullGear[] {
  return isFree(d, mode) ? [...companionFor(d), ...freeOtherFor(d)] : GEAR_BY_DISCIPLINE[d];
}
/** Übersetzungs-Schlüssel der Sportart (frei mitlaufend: «Joggen mit Hund» / «Velo mit Hund»). */
export function discLabelKey(d: PullDiscipline, mode?: DogMode | null): `disc.${string}` {
  return isFree(d, mode) ? `disc.free.${d}` : `disc.${d}`;
}

export const SURFACES_BY_DISCIPLINE: Record<PullDiscipline, readonly PullSurface[]> = {
  canicross: ROAD_SURFACES,
  bikejoring: ROAD_SURFACES,
  scooter: ROAD_SURFACES,
  skijoring: ['loipe', 'piste', 'snowpath'],
  dogtrekking: ['forest', 'mountain', 'gravel', 'asphalt', 'meadow', 'snow'],
};

/** Beim Wechsel der Sportart nur behalten, was die neue Sportart anbietet. */
export function keepAllowed<T extends string>(picked: readonly T[], allowed: readonly T[]): T[] {
  return picked.filter(x => allowed.includes(x));
}

/** Übersetzungs-Schlüssel eines Materials (die Antenne heisst beim Scooter anders). */
export function gearLabelKey(g: PullGear, d: PullDiscipline): `gear.${string}` {
  return g === 'antenna' && d === 'scooter' ? 'gear.antennaScooter' : `gear.${g}`;
}

/** Skijöring fragt nach der Technik. */
export function asksTechnique(d: PullDiscipline): boolean { return d === 'skijoring'; }
/** Dogtrekking fragt im Hundecheck zusätzlich nach Ballen und Krallen. */
export function asksPads(d: PullDiscipline): boolean { return d === 'dogtrekking'; }

/** Anzeige unterwegs: Tempo (min/km), Geschwindigkeit (km/h) oder Strecke (Dogtrekking). */
export type LiveMode = 'pace' | 'speed' | 'trek';
export function liveMode(d: PullDiscipline): LiveMode {
  if (d === 'dogtrekking') return 'trek';
  return d === 'bikejoring' || d === 'scooter' || d === 'skijoring' ? 'speed' : 'pace';
}

/** Ansage und Kilometer-Hinweis alle so viele km. */
export function announceStepKm(d: PullDiscipline): number { return d === 'dogtrekking' ? 5 : 1; }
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
  /** Nur bei Dogtrekking gefragt; ältere Checks: null. */
  pads: PadState | null;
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
  /** Skijöring: klassisch oder Skating; sonst und bei älteren Läufen null. */
  technique: SkiTechnique | null;
  /** Höchsttempo (km/h, über mind. 10 s gemittelt); ältere Läufe: null. */
  maxSpeedKmh: number | null;
  /** Eingespannt oder frei mitlaufend (11.12.); ältere Läufe: 'pull'. */
  dogMode: DogMode;
  /** Pausen (mind. 2 Minuten am selben Ort); ältere Läufe: null. */
  pauseCount: number | null;
  pauseS: number | null;
  /** Freiwillig vorher geplante Strecke: nur Name und Länge (13.12.); ohne Plan/ältere Läufe: null. */
  plannedRoute?: PlannedSummary | null;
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
    pads: oneOf(raw.pads, PAD_STATES),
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
    technique: oneOf(raw.technique, SKI_TECHNIQUES),
    maxSpeedKmh: num(raw.maxSpeedKmh, 0, MAX_SPEED_KMH),
    dogMode: oneOf(raw.dogMode, DOG_MODES) ?? 'pull',
    pauseCount: num(raw.pauseCount, 0, 10_000),
    pauseS: num(raw.pauseS, 0, 7 * 86_400),
    // Nur vorhanden, wenn der Lauf eine gültige geplante Strecke hat (ältere Daten bleiben unverändert).
    ...(() => { const planned = parsePlannedSummary(raw.plannedRoute); return planned ? { plannedRoute: planned } : {}; })(),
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
/** Höhenänderungen unter dieser Schwelle sind Rauschen (m), gemessen an der geglätteten Höhe. */
export const ELEVATION_HYSTERESIS_M = 4;
/** Halbe Fensterbreite der Glättung (s): die GPS-Höhe schwankt sonst um 5–15 m von Punkt zu Punkt. */
export const ELEVATION_SMOOTH_S = 20;

/**
 * Höhenmeter (Anstieg) aus GPS-Höhen. Die rohe GPS-Höhe springt von Punkt zu Punkt;
 * jede Schwankung zu zählen ergibt auf flacher Strecke Hunderte Meter. Darum zuerst
 * über ±ELEVATION_SMOOTH_S Sekunden mitteln, dann erst Anstiege ab
 * ELEVATION_HYSTERESIS_M zählen. null, wenn kein Punkt eine Höhe hat. Rein.
 */
export function elevationGain(points: readonly { t: number; altitude: number | null }[]): number | null {
  const alt: { t: number; a: number }[] = [];
  for (const p of points) if (p.altitude != null && Number.isFinite(p.altitude) && Number.isFinite(p.t)) alt.push({ t: p.t, a: p.altitude });
  if (!alt.length) return null;
  if (alt.length < 2) return 0;
  const win = ELEVATION_SMOOTH_S * 1000;
  // Gleitendes Mittel über ein Zeitfenster (zwei Zeiger, O(n)).
  const smooth: number[] = [];
  let lo = 0, hi = 0, sum = 0;
  for (let i = 0; i < alt.length; i++) {
    while (hi < alt.length && alt[hi].t <= alt[i].t + win) { sum += alt[hi].a; hi++; }
    while (alt[lo].t < alt[i].t - win) { sum -= alt[lo].a; lo++; }
    smooth.push(sum / (hi - lo));
  }
  let gain = 0, ref = smooth[0];
  for (let i = 1; i < smooth.length; i++) {
    const h = smooth[i];
    if (h - ref >= ELEVATION_HYSTERESIS_M) { gain += h - ref; ref = h; }
    else if (ref - h >= ELEVATION_HYSTERESIS_M) ref = h;
  }
  return Math.round(gain);
}

/**
 * Höhenmeter zur Anzeige eines gespeicherten Laufs: aus der gespeicherten Route neu
 * gerechnet (ältere Läufe haben noch den ungeglätteten Wert). Ohne Höhen in der
 * Route bleibt der gespeicherte Wert. Liest nur, ändert keine Daten.
 */
export function displayElevationGain(d: Pick<ZughundData, 'route' | 'elevationGainM'>): number | null {
  if (d.route.length >= 2 && d.route.some(p => p[3] != null)) {
    return elevationGain(d.route.map(p => ({ t: p[2] * 1000, altitude: p[3] })));
  }
  return d.elevationGainM;
}

/**
 * Reststück nach dem letzten vollen Kilometer: Meter und Sekunden (Uhrzeit wie die
 * Splits). null, wenn es kürzer als 50 m ist oder die Route fehlt.
 */
export function restSplit(d: Pick<ZughundData, 'route' | 'distanceM' | 'splitsS'>): { m: number; s: number } | null {
  const m = Math.round(d.distanceM - d.splitsS.length * 1000);
  if (m < 50 || d.route.length < 2) return null;
  const total = d.route[d.route.length - 1][2] - d.route[0][2];
  const s = Math.round(total - d.splitsS.reduce((a, b) => a + b, 0));
  return s > 0 ? { m, s } : null;
}

/**
 * Kennzahlen aus angenommenen Punkten. `pausedS`: von Hand pausierte Zeit, wird von der
 * Gesamtdauer abgezogen. Splits = Zeit je vollem Kilometer (Übergang linear interpoliert).
 */
export function routeStats(points: readonly Fix[], pausedS = 0): RouteStats {
  if (points.length < 2) return { distanceM: 0, durationS: 0, movingS: 0, elevationGainM: null, splitsS: [] };
  let dist = 0, moving = 0;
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
  }
  const total = Math.max(0, (points[points.length - 1].t - points[0].t) / 1000 - Math.max(0, pausedS));
  return {
    distanceM: Math.round(dist),
    durationS: Math.round(total),
    movingS: Math.round(Math.min(moving, total || moving)),
    elevationGainM: elevationGain(points),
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

/** Läufer:innen denken in min/km; auf Rad, Scooter, Ski und beim Wandern zählt km/h. */
export function showsSpeed(discipline: PullDiscipline): boolean {
  return liveMode(discipline) !== 'pace';
}

/** Höchsttempo wird über mindestens so viele Sekunden gemittelt (ein GPS-Zacken zählt nicht). */
export const MAX_SPEED_WINDOW_S = 10;

/** Höchsttempo in km/h (eine Nachkommastelle) oder null bei zu kurzer Aufnahme. */
export function maxSpeedKmh(points: readonly Fix[]): number | null {
  if (points.length < 2) return null;
  const cum: number[] = [0];
  for (let i = 1; i < points.length; i++) cum.push(cum[i - 1] + distanceM(points[i - 1], points[i]));
  let best: number | null = null;
  let j = 0;
  for (let i = 0; i < points.length; i++) {
    if (j < i) j = i;
    while (j < points.length - 1 && (points[j].t - points[i].t) / 1000 < MAX_SPEED_WINDOW_S) j++;
    const dt = (points[j].t - points[i].t) / 1000;
    if (dt < MAX_SPEED_WINDOW_S) break;
    // Fenster mit Funkloch oder Pause zählen nicht.
    if (dt > MAX_SPEED_WINDOW_S * 3) continue;
    const kmh = ((cum[j] - cum[i]) / dt) * 3.6;
    if (best == null || kmh > best) best = kmh;
  }
  return best == null ? null : Math.round(Math.min(best, MAX_SPEED_KMH) * 10) / 10;
}

/** Wer so lange im Umkreis bleibt, macht Pause (s). */
export const PAUSE_MIN_S = 120;
/** Umkreis, in dem GPS-Rauschen beim Stehen bleibt (m). */
export const PAUSE_RADIUS_M = 25;
/** Längere Lücke ohne Punkte (Pause-Knopf, Funkloch) zählt zur Pause (s). */
const PAUSE_GAP_S = 60;

/**
 * Pausen unterwegs: mindestens 2 Minuten im Umkreis von 25 m (auch mit Pause-Knopf).
 * Ein Halt ganz am Ende zählt nicht, das ist das Ziel.
 */
export function pauseStats(points: readonly Fix[]): { count: number; totalS: number } {
  let count = 0, total = 0;
  if (points.length < 2) return { count, totalS: 0 };
  let anchor = points[0], lastIn = points[0];
  for (let i = 1; i < points.length; i++) {
    const p = points[i];
    if (distanceM(anchor, p) <= PAUSE_RADIUS_M) { lastIn = p; continue; }
    let stay = (lastIn.t - anchor.t) / 1000;
    const gap = (p.t - lastIn.t) / 1000;
    if (gap > PAUSE_GAP_S) stay += gap;
    if (stay >= PAUSE_MIN_S) { count++; total += stay; }
    anchor = p; lastIn = p;
  }
  return { count, totalS: Math.round(total) };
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
  return { dogId, paws: null, breath: null, gait: null, drive: null, pads: null, note: null, healthConditionId: null };
}

/** Auffälligkeiten, die in die Gesundheitsakte gehören (Atmung allein nicht – sie erholt sich meist). */
export type CheckIssue = 'pawsRed' | 'pawsInjured' | 'lame' | 'padsWorn' | 'padsTorn';

export function checkIssues(c: DogCheck): CheckIssue[] {
  const out: CheckIssue[] = [];
  if (c.paws === 'red') out.push('pawsRed');
  if (c.paws === 'injured') out.push('pawsInjured');
  if (c.gait === 'lame') out.push('lame');
  if (c.pads === 'worn') out.push('padsWorn');
  if (c.pads === 'torn') out.push('padsTorn');
  return out;
}

export function needsHealthEntry(c: DogCheck): boolean {
  return checkIssues(c).length > 0 && !c.healthConditionId;
}
