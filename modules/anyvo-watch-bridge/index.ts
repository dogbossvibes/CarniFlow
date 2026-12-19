// anyvo-watch-bridge: Anzeige-Zustand für die ANYVO-Uhr-App (Apple Watch Paket B).
// iPhone bleibt das Aufnahmegerät; die Uhr zeigt nur an und schickt feste Befehle zurück
// (Rückweg über onWatchAction aus anyvo-session-activity). Ohne natives Modul (ältere
// Builds, Android) sind alle Aufrufe sichere No-ops.
import Native from './src/AnyvoWatchBridgeModule';

export type WatchRecordingKind = 'lauf' | 'legen' | 'suche' | 'gassi';
export type WatchCommand = 'item' | 'pause' | 'resume' | 'pauseToggle' | 'pee' | 'poo';

export interface WatchButton {
  action: WatchCommand;
  /** Übersetzte Beschriftung, z. B. «Gegenstand». */
  label: string;
}

/** Laufende Aufnahme, wie sie die Uhr zeigt. Alle Texte fertig übersetzt. */
export interface WatchRecording {
  kind: WatchRecordingKind;
  title: string;
  value: string;
  unit: string;
  side: string;
  elapsedS: number;
  paused: boolean;
  pausedLabel: string;
  /** Erste Taste = Hauptaktion (Doppeltippen). Nie Beenden. */
  buttons: WatchButton[];
}

/** Laufende Liegezeit (ohne Hunde-ID). */
export interface WatchResting {
  dogName: string;
  label: string;
  sinceLabel: string;
  startedAtMs: number;
}

export interface WatchState {
  v: 1;
  sentAtMs: number;
  recording: WatchRecording | null;
  resting: WatchResting[];
}

const COMMANDS: readonly WatchCommand[] = ['item', 'pause', 'resume', 'pauseToggle', 'pee', 'poo'];
/** Nur für Tests (Vertrag mit Uhr- und iPhone-Swift). */
export const COMMANDS_FOR_TESTS = COMMANDS;
const MAX_TEXT = 40;

const text = (s: unknown) => (typeof s === 'string' ? s.slice(0, MAX_TEXT) : '');

/** Werte begrenzen, damit die Uhr nie mit Unsinn arbeitet. Rein, getestet. */
export function sanitizeWatchState(s: WatchState): WatchState {
  const r = s.recording;
  return {
    v: 1,
    sentAtMs: Math.round(s.sentAtMs),
    recording: r ? {
      kind: r.kind,
      title: text(r.title), value: text(r.value), unit: text(r.unit), side: text(r.side),
      elapsedS: Number.isFinite(r.elapsedS) ? Math.max(0, Math.floor(r.elapsedS)) : 0,
      paused: !!r.paused, pausedLabel: text(r.pausedLabel),
      buttons: r.buttons.filter(b => COMMANDS.includes(b.action) && b.label).slice(0, 3)
        .map(b => ({ action: b.action, label: text(b.label).slice(0, 24) })),
    } : null,
    resting: s.resting.filter(x => x.startedAtMs > 0).slice(0, 4)
      .map(x => ({ dogName: text(x.dogName), label: text(x.label), sinceLabel: text(x.sinceLabel), startedAtMs: Math.round(x.startedAtMs) })),
  };
}

/** Schlüssel ohne laufende Sekunden: nur geänderte Anzeige löst ein Senden aus. */
export function watchStateKey(s: WatchState): string {
  const r = s.recording;
  return JSON.stringify([
    r ? [r.kind, r.title, r.value, r.unit, r.side, r.paused, r.paused ? r.elapsedS : -1, r.buttons] : null,
    s.resting,
  ]);
}

/** Mindestabstand zwischen zwei Sendungen (Akku); Pause/Start/Ende gehen sofort. */
export const WATCH_MIN_INTERVAL_MS = 5_000;

let recording: WatchRecording | null = null;
const resting = new Map<string, WatchResting>();
let lastKey = '';
let lastSentAt = 0;
let lastShape = '';   // Aufnahme ja/nein, Pause, Anzahl Liegezeiten → sofort senden
let trailing: ReturnType<typeof setTimeout> | null = null;

function shapeOf(s: WatchState): string {
  return `${s.recording ? s.recording.kind : '-'}|${s.recording?.paused ? 'p' : 'r'}|${s.resting.length}`;
}

function flush(now = Date.now()): void {
  if (!Native) return;
  const state = sanitizeWatchState({ v: 1, sentAtMs: now, recording, resting: [...resting.values()] });
  const key = watchStateKey(state);
  const shape = shapeOf(state);
  if (key === lastKey) return;
  if (shape === lastShape && now - lastSentAt < WATCH_MIN_INTERVAL_MS) {
    // Letzte Änderung nicht verlieren: nach Ablauf des Abstands nachsenden.
    if (!trailing) {
      trailing = setTimeout(() => { trailing = null; flush(); }, WATCH_MIN_INTERVAL_MS - (now - lastSentAt));
    }
    return;
  }
  if (trailing) { clearTimeout(trailing); trailing = null; }
  lastKey = key; lastShape = shape; lastSentAt = now;
  try { Native.setState(JSON.stringify(state)); } catch { /* nur Anzeige */ }
}

/** Laufende Aufnahme setzen bzw. mit null beenden. */
export function setWatchRecording(next: WatchRecording | null, now = Date.now()): void {
  if (!Native) return;
  if (next === null && recording === null) return;
  recording = next;
  flush(now);
}

/** Nur löschen, wenn gerade diese Art angezeigt wird (z. B. Gassi beendet). */
export function clearWatchRecording(kind: WatchRecordingKind, now = Date.now()): void {
  if (recording?.kind === kind) setWatchRecording(null, now);
}

export function setWatchResting(id: string, value: WatchResting | null, now = Date.now()): void {
  if (!Native) return;
  if (value) resting.set(id, value); else if (!resting.delete(id)) return;
  flush(now);
}

export function isWatchAppInstalled(): boolean {
  if (!Native) return false;
  try { return Native.isWatchAppInstalled(); } catch { return false; }
}

/** Nur für Tests. */
export function _resetWatchBridge(): void {
  recording = null; resting.clear(); lastKey = ''; lastSentAt = 0; lastShape = '';
  if (trailing) { clearTimeout(trailing); trailing = null; }
}
