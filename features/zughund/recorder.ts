import { parseSnapshot, type RoutePlanSnapshot } from '@/features/route-plans/model';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Location from 'expo-location';
import * as TaskManager from 'expo-task-manager';
import { AppState, Platform } from 'react-native';
import { watchWalkPosition } from '@/features/gassi/androidStart';
import {
  HEAT_LEVELS, judgeFix, MAX_DOGS_PER_RUN, PULL_DISCIPLINES, PULL_GEAR, PULL_SURFACES, SKI_TECHNIQUES,
  type DogMode, type Fix, type HeatSnapshot, type PullDiscipline, type PullGear, type PullSurface, type SkiTechnique,
} from './model';

// ──────────────────────────────────────────────────────────────────────────
// Aufnahme eines Zughund-Laufs.
//
// Bewusst EIGENSTÄNDIG und schlank: kein Teil der Fährtenaufnahme. Die Fährten-
// Glättung ist auf Schritttempo gebaut; hier wird nur gefiltert (Genauigkeit,
// Doppelte, unmögliche Sprünge) und gezählt. Eigener Hintergrund-Task-Name, damit
// er nie mit 'anyvo-faehrte-bg' (Fährte/Mantrailing) kollidiert.
//
// Quellen:
//   • Vordergrund: watchPositionAsync (für die Live-Anzeige).
//   • Hintergrund: startLocationUpdatesAsync + TaskManager, nur mit Hintergrund-
//     Freigabe (vorher prominente Offenlegung im Bildschirm). Android zeigt die
//     Pflicht-Benachrichtigung, iOS die blaue Pille.
// Beide liefern in denselben Puffer; doppelte Zeitpunkte werden verworfen.
//
// Absturz- und Neustartschutz: Der laufende Lauf liegt zusätzlich in AsyncStorage
// (Schlüssel unten) und wird erst nach dem erfolgreichen lokalen Speichern
// gelöscht. Ein unterbrochener Lauf wird beim nächsten Öffnen angeboten.
// ──────────────────────────────────────────────────────────────────────────

export const ZUGHUND_LOCATION_TASK = 'anyvo-zughund-bg';
const STORAGE_KEY = 'anyvo.zughund.active.v1';
/** ≈ 8 Stunden bei 1 Hz – darüber werden keine Punkte mehr angenommen. */
export const MAX_ACTIVE_POINTS = 30_000;
const PERSIST_EVERY_MS = 5000;

export interface ActiveRun {
  version: 1;
  sessionId: string;
  userId: string;
  discipline: PullDiscipline;
  dogIds: string[];
  gear: PullGear[];
  surfaces: PullSurface[];
  /** Skijöring-Technik; ältere Puffer haben das Feld nicht. */
  technique?: SkiTechnique | null;
  /** Eingespannt oder frei mitlaufend; ältere Puffer haben das Feld nicht (= eingespannt). */
  dogMode?: DogMode;
  heat: HeatSnapshot | null;
  voice: boolean;
  startedAt: number;
  points: Fix[];
  pausedAt: number | null;
  pausedMs: number;
  lastAccuracy: number | null;
  /**
   * Zuletzt als «Sprung» verworfene Punkte, die untereinander zusammenpassen (siehe
   * ingestFixes). Nur Zwischenspeicher der Aufnahme, nie Teil des gespeicherten Laufs;
   * ältere Puffer haben das Feld nicht.
   */
  jumpCandidates?: Fix[];
  /**
   * Freiwillig gewählte geplante Strecke (Kopie, nur Anzeige unterwegs). Ältere Puffer haben
   * das Feld nicht. Kommt nie in den gespeicherten Lauf, dort stehen nur Name und Länge.
   */
  routePlan?: RoutePlanSnapshot | null;
}

export type NewRun = Omit<ActiveRun, 'version' | 'points' | 'pausedAt' | 'pausedMs' | 'lastAccuracy' | 'jumpCandidates'>;

/**
 * So viele zusammenhängende, als Sprung verworfene Punkte über mindestens diese Zeit
 * heissen: nicht der neue Punkt ist falsch, sondern der Bezugspunkt ist überholt
 * (z. B. nach einem Abschnitt über dem Tempolimit oder einer GPS-Lücke). Dann wird
 * an der neuen Position weiter aufgezeichnet, statt für immer alles zu verwerfen.
 */
export const REANCHOR_MIN_FIXES = 3;
export const REANCHOR_MIN_SPAN_MS = 3000;
const MAX_JUMP_CANDIDATES = 20;

// ── reine Hilfen (getestet) ──────────────────────────────────────────────────
const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const strList = <T extends string>(v: unknown, list: readonly T[]): T[] =>
  Array.isArray(v) ? v.filter((x): x is T => typeof x === 'string' && (list as readonly string[]).includes(x)) : [];

export function parseActiveRun(raw: unknown): ActiveRun | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (r.version !== 1 || typeof r.sessionId !== 'string' || typeof r.userId !== 'string' || !finite(r.startedAt)) return null;
  const discipline = PULL_DISCIPLINES.includes(r.discipline as PullDiscipline) ? r.discipline as PullDiscipline : null;
  if (!discipline) return null;
  const points: Fix[] = Array.isArray(r.points) ? r.points.flatMap(p => {
    const o = p as Record<string, unknown> | null;
    if (!o || !finite(o.lat) || !finite(o.lng) || !finite(o.t)) return [];
    return [{ lat: o.lat, lng: o.lng, t: o.t, accuracy: finite(o.accuracy) ? o.accuracy : null, altitude: finite(o.altitude) ? o.altitude : null }];
  }).slice(0, MAX_ACTIVE_POINTS) : [];
  const h = r.heat as Record<string, unknown> | null | undefined;
  return {
    version: 1, sessionId: r.sessionId, userId: r.userId, discipline,
    dogIds: Array.isArray(r.dogIds) ? r.dogIds.filter((x): x is string => typeof x === 'string').slice(0, MAX_DOGS_PER_RUN) : [],
    gear: strList(r.gear, PULL_GEAR), surfaces: strList(r.surfaces, PULL_SURFACES),
    technique: SKI_TECHNIQUES.includes(r.technique as SkiTechnique) ? r.technique as SkiTechnique : null,
    dogMode: r.dogMode === 'free' ? 'free' : 'pull',
    heat: h && typeof h === 'object'
      ? { tempC: finite(h.tempC) ? h.tempC : null, humidity: finite(h.humidity) ? h.humidity : null, level: HEAT_LEVELS.includes(h.level as never) ? h.level as HeatSnapshot['level'] : null }
      : null,
    voice: r.voice === true, startedAt: r.startedAt, points,
    pausedAt: finite(r.pausedAt) ? r.pausedAt : null, pausedMs: finite(r.pausedMs) && r.pausedMs >= 0 ? r.pausedMs : 0,
    lastAccuracy: finite(r.lastAccuracy) ? r.lastAccuracy : null,
    jumpCandidates: Array.isArray(r.jumpCandidates) ? r.jumpCandidates.flatMap(p => {
      const o = p as Record<string, unknown> | null;
      if (!o || !finite(o.lat) || !finite(o.lng) || !finite(o.t)) return [];
      return [{ lat: o.lat, lng: o.lng, t: o.t, accuracy: finite(o.accuracy) ? o.accuracy : null, altitude: finite(o.altitude) ? o.altitude : null }];
    }).slice(-MAX_JUMP_CANDIDATES) : [],
    routePlan: parseSnapshot(r.routePlan),
  };
}

/**
 * Neue Fixes in den Lauf übernehmen (rein). Während der Pause wird nur die Genauigkeit aktualisiert.
 *
 * Ein Punkt, der vom letzten angenommenen Punkt aus unmöglich schnell wäre, wird als Sprung
 * verworfen. Früher wurde danach jeder weitere Punkt gegen denselben alten Bezugspunkt geprüft:
 * war man einmal über dem Tempolimit, blieb die Aufnahme für immer stehen (Distanz eingefroren,
 * Uhr läuft weiter). Jetzt werden verworfene Sprünge gesammelt; passen mindestens
 * REANCHOR_MIN_FIXES davon über REANCHOR_MIN_SPAN_MS untereinander zusammen, wird an der
 * neuen Position weiter aufgezeichnet. Ein einzelner Ausreisser bleibt verworfen.
 */
export function ingestFixes(run: ActiveRun, fixes: readonly Fix[]): { run: ActiveRun; accepted: number } {
  let points = run.points;
  let accepted = 0;
  let lastAccuracy = run.lastAccuracy;
  const startCandidates = run.jumpCandidates ?? [];
  let candidates = startCandidates;
  const take = (f: Fix) => {
    if (points === run.points) points = [...points];
    if (points.length >= MAX_ACTIVE_POINTS) return;
    points.push(f);
    accepted++;
  };
  for (const f of [...fixes].sort((a, b) => a.t - b.t)) {
    if (f.accuracy != null) lastAccuracy = Math.round(f.accuracy);
    if (run.pausedAt != null || f.t < run.startedAt - 5000 || points.length >= MAX_ACTIVE_POINTS) continue;
    const decision = judgeFix(points[points.length - 1] ?? null, f);
    if (decision === 'accept') {
      take(f);
      if (candidates.length) candidates = [];
      continue;
    }
    if (decision !== 'jump') continue;
    const lastCandidate = candidates[candidates.length - 1];
    const chain = lastCandidate ? judgeFix(lastCandidate, f) : 'jump';
    if (chain === 'duplicate') continue;
    candidates = chain === 'accept' ? [...candidates, f].slice(-MAX_JUMP_CANDIDATES) : [f];
    if (candidates.length >= REANCHOR_MIN_FIXES && candidates[candidates.length - 1].t - candidates[0].t >= REANCHOR_MIN_SPAN_MS) {
      for (const c of candidates) take(c);
      candidates = [];
    }
  }
  const changed = accepted > 0 || lastAccuracy !== run.lastAccuracy || candidates !== startCandidates;
  return { run: changed ? { ...run, points, lastAccuracy, jumpCandidates: candidates } : run, accepted };
}

/** Pausen-Zeit inkl. laufender Pause. */
export function pausedMsAt(run: Pick<ActiveRun, 'pausedAt' | 'pausedMs'>, now: number): number {
  return run.pausedMs + (run.pausedAt != null ? Math.max(0, now - run.pausedAt) : 0);
}

export function locationToFix(loc: Location.LocationObject): Fix {
  return {
    lat: loc.coords.latitude, lng: loc.coords.longitude, t: loc.timestamp || Date.now(),
    accuracy: loc.coords.accuracy ?? null, altitude: loc.coords.altitude ?? null,
  };
}

// ── Zustand ──────────────────────────────────────────────────────────────────
let state: ActiveRun | null = null;
let lastPersist = 0;
let dirty = false;
let flushTimer: ReturnType<typeof setTimeout> | null = null;
let chain: Promise<unknown> = Promise.resolve();
const listeners = new Set<() => void>();
let foreground: { remove: () => void } | null = null;
let backgroundStarted = false;

function serialize<T>(fn: () => Promise<T>): Promise<T> {
  const next = chain.then(fn, fn);
  chain = next.catch(() => undefined);
  return next;
}
function emit() { for (const l of listeners) { try { l(); } catch { /* UI optional */ } } }

export function getActiveRun(): ActiveRun | null { return state; }
export function subscribeActiveRun(cb: () => void): () => void { listeners.add(cb); return () => { listeners.delete(cb); }; }
export function isBackgroundRecording(): boolean { return backgroundStarted; }
/** Läuft gerade eine Standort-Quelle dieses Laufs (Vordergrund oder Hintergrund)? Nur lesend. */
export function isRecording(): boolean { return foreground != null || backgroundStarted; }

async function persistNow(): Promise<void> {
  lastPersist = Date.now();
  dirty = false;
  if (flushTimer) { clearTimeout(flushTimer); flushTimer = null; }
  if (state) await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

// Akku: Die ganze Strecke wird höchstens alle PERSIST_EVERY_MS neu geschrieben, auch wenn
// der Hintergrund jeden Punkt einzeln liefert (iOS: jede Sekunde). Ungesicherte Punkte
// schreibt spätestens der Nachlauf-Timer, und sofort beim Wechsel in den Hintergrund.
function scheduleFlush(): void {
  if (flushTimer || !dirty) return;
  const wait = Math.max(0, PERSIST_EVERY_MS - (Date.now() - lastPersist));
  flushTimer = setTimeout(() => { flushTimer = null; void flushActiveRun(); }, wait);
}

/** Ungesicherte Punkte jetzt schreiben (z. B. beim Wechsel in den Hintergrund). Idempotent. */
export function flushActiveRun(): Promise<void> {
  return serialize(async () => { if (dirty && state) await persistNow().catch(() => {}); });
}

AppState.addEventListener?.('change', next => { if (next !== 'active') void flushActiveRun(); });

/** Gespeicherten (z. B. unterbrochenen) Lauf lesen. */
export async function loadStoredRun(): Promise<ActiveRun | null> {
  try {
    const raw = await AsyncStorage.getItem(STORAGE_KEY);
    return raw ? parseActiveRun(JSON.parse(raw)) : null;
  } catch { return null; }
}

function deliver(fixes: Fix[], forcePersist: boolean): Promise<void> {
  return serialize(async () => {
    if (!state) state = await loadStoredRun();     // Hintergrund nach Neustart des JS-Kontexts
    if (!state) return;
    const { run } = ingestFixes(state, fixes);
    if (run !== state) { state = run; dirty = true; emit(); }
    if (forcePersist || Date.now() - lastPersist >= PERSIST_EVERY_MS) await persistNow().catch(() => {});
    else scheduleFlush();
  });
}

// Global definiert, damit das OS den Task auch im Hintergrund findet.
const define = TaskManager.defineTask as (task: string, executor: (body: any) => void | Promise<void>) => void;
define(ZUGHUND_LOCATION_TASK, async ({ data, error }: { data?: { locations?: Location.LocationObject[] }; error: { message: string } | null }) => {
  if (error) { console.warn('[zughund-bg]', error.message); return; }
  const locations = data?.locations;
  if (!locations?.length) return;
  // Nicht jedes Mal sichern: gedrosselt wie im Vordergrund (siehe scheduleFlush).
  try { await deliver(locations.map(locationToFix), false); } catch (e) { console.warn('[zughund-bg] deliver', e); }
});

// ── Steuerung ────────────────────────────────────────────────────────────────
export async function beginRun(meta: NewRun): Promise<void> {
  await serialize(async () => {
    state = { ...meta, version: 1, points: [], pausedAt: null, pausedMs: 0, lastAccuracy: null };
    emit();
    await persistNow();
  });
}

/** Lauf aus dem Speicher wieder aufnehmen (nach Absturz oder Neustart). */
export async function adoptStoredRun(run: ActiveRun): Promise<void> {
  await serialize(async () => { state = run; emit(); await persistNow(); });
}

export interface WatchOptions { notificationTitle: string; notificationBody: string; allowBackground: boolean }

/** Startet die GPS-Quellen. Liefert, ob der Hintergrund aktiv ist. */
export async function startWatchers(opts: WatchOptions): Promise<{ background: boolean }> {
  if (!foreground) {
    foreground = await watchWalkPosition(
      { accuracy: Location.Accuracy.BestForNavigation, timeInterval: 1000, distanceInterval: 0 },
      loc => { void deliver([locationToFix(loc)], false); },
    );
  }
  if (opts.allowBackground && !backgroundStarted) {
    try {
      const bg = await Location.getBackgroundPermissionsAsync();
      if (bg.status === 'granted') {
        await Location.startLocationUpdatesAsync(ZUGHUND_LOCATION_TASK, {
          accuracy: Location.Accuracy.BestForNavigation,
          timeInterval: 1000,
          distanceInterval: 0,
          deferredUpdatesInterval: Platform.OS === 'android' ? 15_000 : 0,
          pausesUpdatesAutomatically: false,
          activityType: Location.ActivityType.Fitness,
          showsBackgroundLocationIndicator: true,
          foregroundService: { notificationTitle: opts.notificationTitle, notificationBody: opts.notificationBody, killServiceOnDestroy: false },
        });
        backgroundStarted = true;
      }
    } catch (e) { console.warn('[zughund] background start', e); backgroundStarted = false; }
  }
  return { background: backgroundStarted };
}

export async function stopWatchers(): Promise<void> {
  try { foreground?.remove(); } catch { /* bereits beendet */ }
  foreground = null;
  try {
    if (await Location.hasStartedLocationUpdatesAsync(ZUGHUND_LOCATION_TASK)) await Location.stopLocationUpdatesAsync(ZUGHUND_LOCATION_TASK);
  } catch (e) { console.warn('[zughund] background stop', e); }
  backgroundStarted = false;
}

export async function setPaused(paused: boolean): Promise<void> {
  await serialize(async () => {
    if (!state) return;
    const now = Date.now();
    if (paused && state.pausedAt == null) state = { ...state, pausedAt: now, jumpCandidates: [] };
    else if (!paused && state.pausedAt != null) state = { ...state, pausedMs: pausedMsAt(state, now), pausedAt: null };
    else return;
    emit();
    await persistNow().catch(() => {});
  });
}

/** Aufnahme beenden: Quellen stoppen, Pause abschliessen, letzten Stand sichern. Der Lauf bleibt gespeichert, bis clearActiveRun. */
export async function finishRun(): Promise<ActiveRun | null> {
  await stopWatchers();
  return serialize(async () => {
    if (!state) state = await loadStoredRun();
    if (!state) return null;
    if (state.pausedAt != null) state = { ...state, pausedMs: pausedMsAt(state, Date.now()), pausedAt: null };
    await persistNow().catch(() => {});
    emit();
    return state;
  });
}

/** Erst nach dem erfolgreichen lokalen Speichern oder bewusstem Verwerfen aufrufen. */
export async function clearActiveRun(): Promise<void> {
  await stopWatchers();
  await serialize(async () => {
    state = null;
    dirty = false;
    if (flushTimer) { clearTimeout(flushTimer); flushTimer = null; }
    emit();
    await AsyncStorage.removeItem(STORAGE_KEY).catch(() => {});
  });
}
