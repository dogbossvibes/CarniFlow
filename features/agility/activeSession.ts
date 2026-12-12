import { useEffect, useSyncExternalStore } from 'react';
import { clearDocumentDraft, loadDocumentDraft, saveDocumentDraft } from '@/features/training/documentation/draft';
import { MAX_RUNS, parseAgilityData, parseRun, type AgilityData, type AgilityRun, type RunMode } from './model';

// Laufendes Agility-Training (zwischen «Lauf starten» und «Training abschliessen»).
// Liegt nur auf diesem Gerät (AsyncStorage, je Konto ein Schlüssel) und wird nach
// JEDEM gespeicherten Lauf sofort geschrieben: Ein Absturz oder das Schliessen der
// App verliert keinen Lauf. Erst «Training abschliessen» legt die Sitzung in der
// lokalen Datenbank an und merkt sie zum Upload vor (localRepository.ts).

export interface ActiveAgility extends AgilityData {
  /** Zuletzt gewählte Art (für den nächsten Lauf vorausgewählt). */
  mode: RunMode;
  /** Stabile ID der späteren training_sessions-Zeile (idempotent beim Abschliessen). */
  sessionId: string;
}

interface State { owner: string | null; loaded: boolean; active: ActiveAgility | null; error: boolean }
let state: State = { owner: null, loaded: false, active: null, error: false };
const listeners = new Set<() => void>();
const emit = () => { for (const l of listeners) l(); };
const set = (next: Partial<State>) => { state = { ...state, ...next }; emit(); };

const keyFor = (owner: string) => `agility_active_v1:${encodeURIComponent(owner)}`;

export function parseActive(raw: unknown): ActiveAgility | null {
  const data = parseAgilityData(raw);
  const o = raw as Record<string, unknown> | null;
  if (!data || !o || typeof o.sessionId !== 'string' || !o.sessionId) return null;
  const mode = o.mode === 'sequence' || o.mode === 'obstacle' ? o.mode : 'course';
  return { ...data, sessionId: o.sessionId, mode };
}

/** Lädt das laufende Training dieses Kontos (einmal je Konto). Fehler → error = true, nichts wird überschrieben. */
export async function loadActiveAgility(owner: string): Promise<void> {
  if (!owner) return;
  if (state.owner === owner && state.loaded && !state.error) return;
  set({ owner, loaded: false, active: null, error: false });
  try {
    const raw = await loadDocumentDraft<unknown>(keyFor(owner));
    if (state.owner !== owner) return;
    set({ loaded: true, active: raw == null ? null : parseActive(raw), error: false });
  } catch {
    if (state.owner === owner) set({ loaded: true, active: null, error: true });
  }
}

async function persist(owner: string, next: ActiveAgility | null): Promise<void> {
  if (next) await saveDocumentDraft(keyFor(owner), next);
  else await clearDocumentDraft(keyFor(owner));
}

function guard(owner: string): boolean {
  // Solange das gespeicherte Training nicht gelesen werden konnte, nichts schreiben:
  // sonst würde ein neues Training ein unlesbares älteres überschreiben.
  return state.owner === owner && state.loaded && !state.error;
}

/** Neues Training beginnen (falls keines läuft). Gibt das laufende Training zurück. */
export async function beginAgility(owner: string, input: { dogId: string; mode: RunMode; sessionId: string; now?: string }): Promise<ActiveAgility | null> {
  if (!guard(owner)) return null;
  if (state.active) return state.active;
  const next: ActiveAgility = {
    v: 1, dogId: input.dogId, startedAt: input.now ?? new Date().toISOString(), endedAt: null, runs: [],
    mode: input.mode, sessionId: input.sessionId,
  };
  await persist(owner, next);
  set({ active: next });
  return next;
}

/** Lauf anhängen oder (gleiche ID) ersetzen. */
export async function putRun(owner: string, run: AgilityRun): Promise<boolean> {
  if (!guard(owner) || !state.active) return false;
  const clean = parseRun(run);
  if (!clean) return false;
  const runs = state.active.runs.some(r => r.id === clean.id)
    ? state.active.runs.map(r => (r.id === clean.id ? clean : r))
    : [...state.active.runs, clean].slice(-MAX_RUNS);
  const next: ActiveAgility = { ...state.active, runs, mode: clean.mode };
  await persist(owner, next);
  set({ active: next });
  return true;
}

export async function removeRun(owner: string, runId: string): Promise<boolean> {
  if (!guard(owner) || !state.active) return false;
  const next: ActiveAgility = { ...state.active, runs: state.active.runs.filter(r => r.id !== runId) };
  await persist(owner, next);
  set({ active: next });
  return true;
}

export async function setActiveMode(owner: string, mode: RunMode): Promise<void> {
  if (!guard(owner) || !state.active || state.active.mode === mode) return;
  const next = { ...state.active, mode };
  await persist(owner, next);
  set({ active: next });
}

/** Training beenden (nach erfolgreichem Speichern) oder verwerfen. */
export async function clearActiveAgility(owner: string): Promise<void> {
  if (!guard(owner)) return;
  await persist(owner, null);
  set({ active: null });
}

/** Nur für Tests. */
export function __resetAgilityStore() { state = { owner: null, loaded: false, active: null, error: false }; emit(); }

const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
const snapshot = () => state;

export function useActiveAgility(owner: string | null | undefined) {
  const s = useSyncExternalStore(subscribe, snapshot, snapshot);
  useEffect(() => { if (owner) void loadActiveAgility(owner); }, [owner]);
  const mine = !!owner && s.owner === owner;
  return {
    loaded: mine && s.loaded,
    error: mine && s.error,
    active: mine ? s.active : null,
    retry: () => { if (owner) { set({ loaded: false, error: false, owner: null }); void loadActiveAgility(owner); } },
  };
}
