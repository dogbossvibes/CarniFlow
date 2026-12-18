import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Location from 'expo-location';
import * as TaskManager from 'expo-task-manager';
import { AppState, Platform } from 'react-native';
import { parseSnapshot, type RoutePlanSnapshot } from '@/features/route-plans/model';
import { watchWalkPosition } from './androidStart';
import {
  GASSI_LOCATION_TASK, ingestWalkFixes, MAX_DOGS_PER_WALK, MAX_MARKS, parseDogIds, effectiveRouteMode,
  type Fix, type MarkKind, type RouteMode, type WalkMark,
} from './model';

// ──────────────────────────────────────────────────────────────────────────
// Aufnahme eines Spaziergangs. Gleicher Aufbau wie der Zughund-Lauf, aber eigener
// Task, eigener Speicherschlüssel und eigener Gehtempo-Filter (model.ts).
//
// • Vordergrund: watchPositionAsync für die Live-Anzeige.
// • Hintergrund: startLocationUpdatesAsync + TaskManager, nur mit Hintergrund-Freigabe
//   (vorher die bekannte Offenlegung). Android zeigt die Pflicht-Benachrichtigung,
//   iOS die blaue Pille.
// • Akkuschonend: alle 5 m bzw. höchstens jede 3 s ein Punkt (Gehtempo braucht nicht mehr).
// • Absturzschutz: der laufende Spaziergang liegt in AsyncStorage und wird erst nach
//   dem erfolgreichen lokalen Speichern (oder bewusstem Verwerfen) gelöscht.
// ──────────────────────────────────────────────────────────────────────────

const STORAGE_KEY = 'anyvo.gassi.active.v1';
/** ≈ 8 Stunden bei einem Punkt pro 3 s. */
export const MAX_ACTIVE_POINTS = 12_000;
const PERSIST_EVERY_MS = 10_000;

export interface ActiveWalk {
  version: 1;
  walkId: string;
  userId: string;
  dogIds: string[];
  routeMode: RouteMode;
  tempC: number | null;
  startedAt: number;
  points: Fix[];
  marks: WalkMark[];
  pausedAt: number | null;
  pausedMs: number;
  lastAccuracy: number | null;
  jumpCandidates: Fix[];
  /** Freiwillig gewählte geplante Strecke (Kopie, nur Anzeige). Ältere Puffer: fehlt. Nie gespeichert. */
  routePlan?: RoutePlanSnapshot | null;
  /** Gesetzt, sobald «Beenden» getippt wurde, aber noch nicht gespeichert (17.12.). Ältere Puffer: fehlt = läuft noch. */
  endedAt?: number | null;
}

export type NewWalk = Pick<ActiveWalk, 'walkId' | 'userId' | 'dogIds' | 'routeMode' | 'tempC' | 'startedAt' | 'routePlan'>;

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const fixList = (v: unknown, max: number): Fix[] => (Array.isArray(v) ? v.flatMap(p => {
  const o = p as Record<string, unknown> | null;
  if (!o || !finite(o.lat) || !finite(o.lng) || !finite(o.t)) return [];
  return [{ lat: o.lat, lng: o.lng, t: o.t, accuracy: finite(o.accuracy) ? o.accuracy : null }];
}).slice(0, max) : []);

export function parseActiveWalk(raw: unknown): ActiveWalk | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (r.version !== 1 || typeof r.walkId !== 'string' || typeof r.userId !== 'string' || !finite(r.startedAt)) return null;
  const marks: WalkMark[] = Array.isArray(r.marks) ? r.marks.flatMap(m => {
    const o = m as Record<string, unknown> | null;
    if (!o || (o.kind !== 'pee' && o.kind !== 'poo') || !finite(o.t)) return [];
    return [{ kind: o.kind as MarkKind, t: o.t, lat: finite(o.lat) ? o.lat : null, lng: finite(o.lng) ? o.lng : null }];
  }).slice(0, MAX_MARKS) : [];
  return {
    version: 1, walkId: r.walkId, userId: r.userId,
    dogIds: parseDogIds(r.dogIds).slice(0, MAX_DOGS_PER_WALK),
    // Auch eine vor dem Update mit «Ohne Heimzone» gestartete Aufnahme speichert die ganze Route.
    routeMode: effectiveRouteMode(r.routeMode),
    tempC: finite(r.tempC) ? r.tempC : null,
    startedAt: r.startedAt,
    points: fixList(r.points, MAX_ACTIVE_POINTS),
    marks,
    pausedAt: finite(r.pausedAt) ? r.pausedAt : null,
    pausedMs: finite(r.pausedMs) && r.pausedMs >= 0 ? r.pausedMs : 0,
    lastAccuracy: finite(r.lastAccuracy) ? r.lastAccuracy : null,
    jumpCandidates: fixList(r.jumpCandidates, 20),
    routePlan: parseSnapshot(r.routePlan),
    endedAt: finite(r.endedAt) && r.endedAt >= r.startedAt ? r.endedAt : null,
  };
}

/** Neue Punkte übernehmen (rein). In der Pause wird nur die Genauigkeit aktualisiert. */
export function applyFixes(walk: ActiveWalk, fixes: readonly Fix[]): ActiveWalk {
  let lastAccuracy = walk.lastAccuracy;
  for (const f of fixes) if (f.accuracy != null) lastAccuracy = Math.round(f.accuracy);
  const usable = walk.pausedAt != null || walk.endedAt != null ? [] : fixes.filter(f => f.t >= walk.startedAt - 5000);
  if (!usable.length) return lastAccuracy === walk.lastAccuracy ? walk : { ...walk, lastAccuracy };
  const r = ingestWalkFixes(walk.points, walk.jumpCandidates, usable, MAX_ACTIVE_POINTS);
  if (!r.accepted && r.candidates.length === walk.jumpCandidates.length && lastAccuracy === walk.lastAccuracy) return walk;
  return { ...walk, points: r.points, jumpCandidates: r.candidates, lastAccuracy };
}

/** Pausen-Zeit inkl. laufender Pause. */
export function pausedMsAt(walk: Pick<ActiveWalk, 'pausedAt' | 'pausedMs'>, now: number): number {
  return walk.pausedMs + (walk.pausedAt != null ? Math.max(0, now - walk.pausedAt) : 0);
}

/** Nach so langer Funkstille gilt ein liegengebliebener Spaziergang als beim letzten Punkt beendet. */
export const STALE_END_MS = 10 * 60_000;

/**
 * Endzeit: normalerweise jetzt (auch nach langem Stehen, z. B. Pause auf einer Bank, kommen
 * keine neuen Punkte). Nur wenn ein UNTERBROCHENER Spaziergang (Absturz, Akku leer) erst viel
 * später beendet wird, zählt die Zeit bis zum letzten Punkt, nicht bis jetzt.
 */
export function walkEndMs(walk: Pick<ActiveWalk, 'startedAt' | 'points' | 'pausedAt'>, now: number, interrupted: boolean): number {
  const lastT = walk.points[walk.points.length - 1]?.t ?? walk.startedAt;
  if (interrupted && walk.pausedAt == null && now - lastT > STALE_END_MS) return Math.max(lastT, walk.startedAt);
  return Math.max(now, walk.startedAt);
}

export function locationToFix(loc: Location.LocationObject): Fix {
  return { lat: loc.coords.latitude, lng: loc.coords.longitude, t: loc.timestamp || Date.now(), accuracy: loc.coords.accuracy ?? null };
}

// ── Zustand ──────────────────────────────────────────────────────────────────
let state: ActiveWalk | null = null;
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

export function getActiveWalk(): ActiveWalk | null { return state; }
export function subscribeActiveWalk(cb: () => void): () => void { listeners.add(cb); return () => { listeners.delete(cb); }; }
/** Läuft gerade eine Standort-Quelle dieses Spaziergangs? Nur lesend. */
export function isWalkRecording(): boolean { return foreground != null || backgroundStarted; }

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
  flushTimer = setTimeout(() => { flushTimer = null; void flushActiveWalk(); }, wait);
}

/** Ungesicherte Punkte jetzt schreiben (z. B. beim Wechsel in den Hintergrund). Idempotent. */
export function flushActiveWalk(): Promise<void> {
  return serialize(async () => { if (dirty && state) await persistNow().catch(() => {}); });
}

AppState.addEventListener?.('change', next => { if (next !== 'active') void flushActiveWalk(); });

/** Gespeicherten (z. B. unterbrochenen) Spaziergang lesen. */
export async function loadStoredWalk(): Promise<ActiveWalk | null> {
  try {
    const raw = await AsyncStorage.getItem(STORAGE_KEY);
    return raw ? parseActiveWalk(JSON.parse(raw)) : null;
  } catch { return null; }
}

function deliver(fixes: Fix[], forcePersist: boolean): Promise<void> {
  return serialize(async () => {
    if (!state) state = await loadStoredWalk();     // Hintergrund nach Neustart des JS-Kontexts
    if (!state) return;
    const next = applyFixes(state, fixes);
    if (next !== state) { state = next; dirty = true; emit(); }
    if (forcePersist || Date.now() - lastPersist >= PERSIST_EVERY_MS) await persistNow().catch(() => {});
    else scheduleFlush();
  });
}

// Global definiert, damit das OS den Task auch im Hintergrund findet.
const define = TaskManager.defineTask as (task: string, executor: (body: any) => void | Promise<void>) => void;
define(GASSI_LOCATION_TASK, async ({ data, error }: { data?: { locations?: Location.LocationObject[] }; error: { message: string } | null }) => {
  if (error) { console.warn('[gassi-bg]', error.message); return; }
  const locations = data?.locations;
  if (!locations?.length) return;
  // Nicht jedes Mal sichern: gedrosselt wie im Vordergrund (siehe scheduleFlush).
  try { await deliver(locations.map(locationToFix), false); } catch (e) { console.warn('[gassi-bg] deliver', e); }
});

// ── Steuerung ────────────────────────────────────────────────────────────────
export async function beginWalk(meta: NewWalk): Promise<void> {
  await serialize(async () => {
    state = { ...meta, version: 1, points: [], marks: [], pausedAt: null, pausedMs: 0, lastAccuracy: null, jumpCandidates: [] };
    emit();
    await persistNow();
  });
}

/** Spaziergang aus dem Speicher wieder aufnehmen (nach Absturz oder Neustart). */
export async function adoptStoredWalk(walk: ActiveWalk): Promise<void> {
  await serialize(async () => { state = walk; emit(); await persistNow(); });
}

export interface WatchOptions { notificationTitle: string; notificationBody: string; allowBackground: boolean }

/** Startet die GPS-Quellen. Liefert, ob der Hintergrund aktiv ist. */
export async function startWalkWatchers(opts: WatchOptions): Promise<{ background: boolean }> {
  if (!foreground) {
    foreground = await watchWalkPosition(
      { accuracy: Location.Accuracy.High, timeInterval: 3000, distanceInterval: 5 },
      loc => { void deliver([locationToFix(loc)], false); },
    );
  }
  if (opts.allowBackground && !backgroundStarted) {
    try {
      const bg = await Location.getBackgroundPermissionsAsync();
      if (bg.status === 'granted') {
        await Location.startLocationUpdatesAsync(GASSI_LOCATION_TASK, {
          accuracy: Location.Accuracy.High,
          timeInterval: 3000,
          distanceInterval: 5,
          deferredUpdatesInterval: Platform.OS === 'android' ? 15_000 : 0,
          pausesUpdatesAutomatically: false,
          activityType: Location.ActivityType.Fitness,
          showsBackgroundLocationIndicator: true,
          foregroundService: { notificationTitle: opts.notificationTitle, notificationBody: opts.notificationBody, killServiceOnDestroy: false },
        });
        backgroundStarted = true;
      }
    } catch (e) { console.warn('[gassi] background start', e); backgroundStarted = false; }
  }
  return { background: backgroundStarted };
}

export async function stopWalkWatchers(): Promise<void> {
  try { foreground?.remove(); } catch { /* bereits beendet */ }
  foreground = null;
  try {
    if (await Location.hasStartedLocationUpdatesAsync(GASSI_LOCATION_TASK)) await Location.stopLocationUpdatesAsync(GASSI_LOCATION_TASK);
  } catch (e) { console.warn('[gassi] background stop', e); }
  backgroundStarted = false;
}

export async function setWalkPaused(paused: boolean): Promise<void> {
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

/** Temperatur beim Start nachtragen (Wetter wird erst nach dem Start geladen, der Start wartet nie darauf). */
export async function setWalkTemp(walkId: string, tempC: number): Promise<void> {
  await serialize(async () => {
    if (!state || state.walkId !== walkId || !Number.isFinite(tempC)) return;
    state = { ...state, tempC: Math.round(tempC * 10) / 10 };
    emit();
    await persistNow().catch(() => {});
  });
}

/** Pipi oder Kot an der letzten bekannten Position markieren. */
export async function addWalkMark(kind: MarkKind): Promise<void> {
  await serialize(async () => {
    if (!state || state.marks.length >= MAX_MARKS) return;
    const now = Date.now();
    const last = state.points[state.points.length - 1] ?? null;
    const near = last && now - last.t < 60_000 ? last : null;
    const mark: WalkMark = {
      kind, t: Math.max(0, Math.round((now - state.startedAt) / 1000)), lat: near ? near.lat : null, lng: near ? near.lng : null,
    };
    state = { ...state, marks: [...state.marks, mark] };
    emit();
    await persistNow().catch(() => {});
  });
}

/** Letzte Markierung dieser Art zurücknehmen (Vertipper). */
export async function undoWalkMark(kind: MarkKind): Promise<void> {
  await serialize(async () => {
    if (!state) return;
    const idx = state.marks.map(m => m.kind).lastIndexOf(kind);
    if (idx < 0) return;
    state = { ...state, marks: state.marks.filter((_, i) => i !== idx) };
    emit();
    await persistNow().catch(() => {});
  });
}

/** Aufnahme beenden: Quellen stoppen, Pause abschliessen, letzten Stand sichern. Bleibt gespeichert bis clearActiveWalk. */
export async function finishWalk(interrupted = false): Promise<{ walk: ActiveWalk; endedAt: number } | null> {
  await stopWalkWatchers();
  return serialize(async () => {
    if (!state) state = await loadStoredWalk();
    if (!state) return null;
    // Schon beendet (z. B. App dazwischen geschlossen): dieselbe Endzeit behalten.
    const endedAt = state.endedAt ?? walkEndMs(state, Date.now(), interrupted);
    if (state.pausedAt != null) state = { ...state, pausedMs: pausedMsAt(state, Math.max(endedAt, state.pausedAt)), pausedAt: null };
    // Endzeit mitsichern: Öffnet man die Aufnahme wieder, erscheint der Abschluss statt einer laufenden Aufnahme.
    state = { ...state, endedAt };
    await persistNow().catch(() => {});
    emit();
    return { walk: state, endedAt };
  });
}

/** Erst nach dem erfolgreichen lokalen Speichern oder bewusstem Verwerfen aufrufen. */
export async function clearActiveWalk(): Promise<void> {
  await stopWalkWatchers();
  await serialize(async () => {
    state = null;
    dirty = false;
    if (flushTimer) { clearTimeout(flushTimer); flushTimer = null; }
    emit();
    await AsyncStorage.removeItem(STORAGE_KEY).catch(() => {});
  });
}
