import { useEffect, useSyncExternalStore } from 'react';
import { clearDocumentDraft, loadDocumentDraft, saveDocumentDraft } from '@/features/training/documentation/draft';
import type { RingSport } from './catalog';
import { parseRingData, putResult, removeResult, type ExerciseResult, type RingData } from './model';

// Laufendes Obedience- bzw. Mondioring-Training (zwischen «Training starten» und
// «Training abschliessen»). Liegt nur auf diesem Gerät (AsyncStorage, je Konto und
// Sparte ein Schlüssel) und wird nach JEDER bewerteten Übung sofort geschrieben:
// Ein Absturz oder das Schliessen der App verliert keine Bewertung. Erst «Training
// abschliessen» legt die Sitzung in der lokalen Datenbank an (repository.ts).
// Gleiches Muster wie features/agility/activeSession.ts.

export interface ActiveRing extends RingData {
  /** Stabile ID der späteren training_sessions-Zeile (idempotent beim Abschliessen). */
  sessionId: string;
  /** Mondioring: gewählte Teile (Gehorsam, Sprünge, Schutzdienst). */
  groups: string[];
}

interface Slot { loaded: boolean; active: ActiveRing | null; error: boolean }
const slots = new Map<string, Slot>();
const listeners = new Set<() => void>();
let version = 0;
const emit = () => { version++; for (const l of listeners) l(); };
const slotKey = (owner: string, sport: RingSport) => `${owner}|${sport}`;
const storageKey = (owner: string, sport: RingSport) => `ring_active_v1:${sport}:${encodeURIComponent(owner)}`;
const get = (owner: string, sport: RingSport): Slot => slots.get(slotKey(owner, sport)) ?? { loaded: false, active: null, error: false };
const set = (owner: string, sport: RingSport, next: Partial<Slot>) => { slots.set(slotKey(owner, sport), { ...get(owner, sport), ...next }); emit(); };

export function parseActive(raw: unknown, sport: RingSport): ActiveRing | null {
  const data = parseRingData(raw);
  const o = raw as Record<string, unknown> | null;
  if (!data || data.sport !== sport || !o || typeof o.sessionId !== 'string' || !o.sessionId) return null;
  const groups = Array.isArray(o.groups) ? o.groups.filter((g): g is string => g === 'obedience' || g === 'jumps' || g === 'protection') : [];
  return { ...data, sessionId: o.sessionId, groups };
}

const loading = new Map<string, Promise<void>>();

export async function loadActiveRing(owner: string, sport: RingSport): Promise<void> {
  if (!owner) return;
  const s = get(owner, sport);
  if (s.loaded && !s.error) return;
  const k = slotKey(owner, sport);
  const running = loading.get(k);
  if (running) return running;
  const p = (async () => {
    try {
      const raw = await loadDocumentDraft<unknown>(storageKey(owner, sport));
      set(owner, sport, { loaded: true, active: raw == null ? null : parseActive(raw, sport), error: false });
    } catch {
      set(owner, sport, { loaded: true, active: null, error: true });
    } finally { loading.delete(k); }
  })();
  loading.set(k, p);
  return p;
}

// Solange das gespeicherte Training nicht gelesen werden konnte, nichts schreiben:
// sonst würde ein neues Training ein unlesbares älteres überschreiben.
const ready = (owner: string, sport: RingSport) => { const s = get(owner, sport); return s.loaded && !s.error; };

async function persist(owner: string, sport: RingSport, next: ActiveRing | null) {
  if (next) await saveDocumentDraft(storageKey(owner, sport), next);
  else await clearDocumentDraft(storageKey(owner, sport));
  set(owner, sport, { active: next });
}

export async function beginRing(owner: string, input: Omit<ActiveRing, 'v' | 'results' | 'endedAt' | 'startedAt'> & { now?: string }): Promise<ActiveRing | null> {
  if (!ready(owner, input.sport)) return null;
  const current = get(owner, input.sport).active;
  if (current) return current;
  const next: ActiveRing = {
    v: 1, sport: input.sport, rulebook: input.rulebook, classId: input.classId, mode: input.mode, dogId: input.dogId,
    startedAt: input.now ?? new Date().toISOString(), endedAt: null, results: [], sessionId: input.sessionId, groups: input.groups,
  };
  await persist(owner, input.sport, next);
  return next;
}

export async function saveResult(owner: string, sport: RingSport, result: ExerciseResult): Promise<boolean> {
  const current = get(owner, sport).active;
  if (!ready(owner, sport) || !current) return false;
  await persist(owner, sport, { ...current, ...putResult(current, result) });
  return true;
}

export async function clearResult(owner: string, sport: RingSport, exerciseId: string): Promise<boolean> {
  const current = get(owner, sport).active;
  if (!ready(owner, sport) || !current) return false;
  await persist(owner, sport, { ...current, ...removeResult(current, exerciseId) });
  return true;
}

/** Training beenden (nach erfolgreichem Speichern) oder verwerfen. */
export async function clearActiveRing(owner: string, sport: RingSport): Promise<void> {
  if (!ready(owner, sport)) return;
  await persist(owner, sport, null);
}

/** Nur für Tests. */
export function __resetRingStore() { slots.clear(); loading.clear(); emit(); }

const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
const snapshot = () => version;

export function useActiveRing(owner: string | null | undefined, sport: RingSport) {
  useSyncExternalStore(subscribe, snapshot, snapshot);
  useEffect(() => { if (owner) void loadActiveRing(owner, sport); }, [owner, sport]);
  const s = owner ? get(owner, sport) : { loaded: false, active: null, error: false };
  return {
    loaded: s.loaded, error: s.error, active: s.active,
    retry: () => { if (owner) { set(owner, sport, { loaded: false, error: false }); void loadActiveRing(owner, sport); } },
  };
}
