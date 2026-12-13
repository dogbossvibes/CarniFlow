import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from '@/lib/supabase';
import { clampGoal, DEFAULT_ROUTE_MODE, parseGoal, ROUTE_MODES, type RouteMode, type WalkGoal } from './model';

// Einstellungen des Gassi-Modus.
//
// • Wochenziel je Hund: im Konto (Tabelle dog_walk_goals, nur Besitzer:in), damit es
//   einen Handywechsel übersteht. Dazu eine Kopie auf dem Gerät, damit Startseite und
//   Ziel-Seite auch offline sofort etwas zeigen. Server gewinnt, sobald er antwortet.
// • Route speichern (ganz / ohne Heimzone / nur Zeit + km) und die zuletzt gewählten
//   Hunde: nur auf diesem Gerät (die Heimzone liegt ebenfalls nur hier).

const goalsKey = (userId: string) => `anyvo.gassi.goals.v1.${userId}`;
const routeKey = (userId: string) => `anyvo.gassi.routeMode.v1.${userId}`;
const dogsKey = (userId: string) => `anyvo.gassi.lastDogs.v1.${userId}`;

export type GoalMap = Record<string, WalkGoal>;
/** Kopie auf dem Gerät; `pending` = noch nicht im Konto angekommen (z. B. offline gesetzt). */
interface GoalCache { goals: GoalMap; pending: string[] }

function parseGoalMap(raw: unknown): GoalMap {
  const out: GoalMap = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const [dogId, v] of Object.entries(raw as Record<string, unknown>)) {
    const g = parseGoal(v);
    if (g && dogId) out[dogId] = g;
  }
  return out;
}

export function parseGoalCache(raw: unknown): GoalCache {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { goals: {}, pending: [] };
  const r = raw as Record<string, unknown>;
  const goals = parseGoalMap(r.goals);
  const pending = Array.isArray(r.pending) ? r.pending.filter((x): x is string => typeof x === 'string' && x in goals) : [];
  return { goals, pending };
}

async function readCache(userId: string): Promise<GoalCache> {
  try { const raw = await AsyncStorage.getItem(goalsKey(userId)); return parseGoalCache(raw ? JSON.parse(raw) : null); } catch { return { goals: {}, pending: [] }; }
}

async function writeCache(userId: string, cache: GoalCache): Promise<void> {
  try { await AsyncStorage.setItem(goalsKey(userId), JSON.stringify(cache)); } catch { /* Kopie ist nur Komfort */ }
}

export async function readCachedGoals(userId: string): Promise<GoalMap> {
  return (await readCache(userId)).goals;
}

async function upsertGoal(userId: string, dogId: string, goal: WalkGoal): Promise<boolean> {
  try {
    const { error } = await supabase.from('dog_walk_goals').upsert(
      { dog_id: dogId, owner_id: userId, unit: goal.unit, target: goal.target, updated_at: new Date().toISOString() },
      { onConflict: 'dog_id' },
    );
    return !error;
  } catch { return false; }
}

/**
 * Ziele vom Server (nur eigene Hunde). Offline gesetzte Ziele werden zuerst nachgereicht
 * und gewinnen, bis der Server sie hat. Ohne Netz: die Kopie auf dem Gerät.
 */
export async function loadGoals(userId: string): Promise<GoalMap> {
  if (!userId) return {};
  const cache = await readCache(userId);
  const stillPending: string[] = [];
  for (const dogId of cache.pending) {
    if (!(await upsertGoal(userId, dogId, cache.goals[dogId]))) stillPending.push(dogId);
  }
  try {
    const { data, error } = await supabase.from('dog_walk_goals').select('dog_id, unit, target').eq('owner_id', userId);
    if (error || !Array.isArray(data)) { await writeCache(userId, { ...cache, pending: stillPending }); return cache.goals; }
    const fresh: GoalMap = {};
    for (const row of data as { dog_id: unknown; unit: unknown; target: unknown }[]) {
      const g = parseGoal({ unit: row.unit, target: row.target });
      if (g && typeof row.dog_id === 'string') fresh[row.dog_id] = g;
    }
    for (const dogId of stillPending) fresh[dogId] = cache.goals[dogId];
    await writeCache(userId, { goals: fresh, pending: stillPending });
    return fresh;
  } catch { return cache.goals; }
}

/** Ziel speichern: zuerst auf dem Gerät, dann im Konto. Liefert, ob das Konto es schon hat. */
export async function saveGoal(userId: string, dogId: string, goal: WalkGoal): Promise<boolean> {
  const clean = clampGoal(goal);
  const cache = await readCache(userId);
  const pending = [...new Set([...cache.pending, dogId])];
  await writeCache(userId, { goals: { ...cache.goals, [dogId]: clean }, pending });
  const ok = await upsertGoal(userId, dogId, clean);
  if (ok) {
    const after = await readCache(userId);
    await writeCache(userId, { ...after, pending: after.pending.filter(id => id !== dogId) });
  }
  return ok;
}

export async function getRouteMode(userId: string): Promise<RouteMode> {
  try {
    const v = await AsyncStorage.getItem(routeKey(userId));
    return ROUTE_MODES.includes(v as RouteMode) ? v as RouteMode : DEFAULT_ROUTE_MODE;
  } catch { return DEFAULT_ROUTE_MODE; }
}

export async function setRouteMode(userId: string, mode: RouteMode): Promise<void> {
  try { await AsyncStorage.setItem(routeKey(userId), mode); } catch { /* bleibt beim Standard */ }
}

export async function getLastDogs(userId: string): Promise<string[]> {
  try {
    const raw = await AsyncStorage.getItem(dogsKey(userId));
    const v: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').slice(0, 4) : [];
  } catch { return []; }
}

export async function setLastDogs(userId: string, dogIds: readonly string[]): Promise<void> {
  try { await AsyncStorage.setItem(dogsKey(userId), JSON.stringify(dogIds.slice(0, 4))); } catch { /* Komfort */ }
}

/** Gespeicherte Hundewahl, bereinigt um nicht mehr vorhandene Hunde; beim ersten Mal alle (höchstens 4). */
export function pickStartDogs(saved: readonly string[], dogIds: readonly string[]): string[] {
  const valid = saved.filter(id => dogIds.includes(id));
  if (valid.length) return valid;
  return dogIds.slice(0, 4);
}
