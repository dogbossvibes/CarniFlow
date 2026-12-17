import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from '@/lib/supabase';
import { clampGoal, DEFAULT_ROUTE_MODE, effectiveRouteMode, parseGoal, type RouteMode, type WalkGoal } from './model';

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
/** Zusatzangaben eines Ziels (eigene Spalten in dog_walk_goals). */
export type GoalExtra = 'energy' | 'training' | 'pullKm';
const GOAL_EXTRAS: readonly GoalExtra[] = ['energy', 'training', 'pullKm'];
const EXTRA_COLUMN: Record<GoalExtra, string> = { energy: 'energy', training: 'training_target', pullKm: 'pull_km_target' };
/** Was beim Speichern im Konto unverändert bleiben kann: die Zusatzangaben und `goal` = das Spazier-Ziel selbst (Einheit + Wert). */
export type GoalKeep = GoalExtra | 'goal';
const GOAL_KEEPS: readonly GoalKeep[] = [...GOAL_EXTRAS, 'goal'];
/**
 * Kopie auf dem Gerät; `pending` = noch nicht im Konto angekommen (z. B. offline gesetzt).
 * `keep` = Angaben, die beim Nachreichen NICHT mitgeschickt werden: Das Gerät kannte
 * den Stand im Konto nicht und die Nutzerin hat sie nicht angefasst. So bleibt im Konto
 * stehen, was ein anderes Gerät dort gesetzt hat.
 */
interface GoalCache { goals: GoalMap; pending: string[]; keep?: Record<string, GoalKeep[]> }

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
  const keep: Record<string, GoalKeep[]> = {};
  if (r.keep && typeof r.keep === 'object' && !Array.isArray(r.keep)) {
    for (const [dogId, v] of Object.entries(r.keep as Record<string, unknown>)) {
      const list = Array.isArray(v) ? GOAL_KEEPS.filter(f => v.includes(f)) : [];
      if (list.length && pending.includes(dogId)) keep[dogId] = list;
    }
  }
  return Object.keys(keep).length ? { goals, pending, keep } : { goals, pending };
}

/** `keep` auf die noch wartenden Hunde beschränken (leer = Feld weglassen). */
function keepFor(keep: Record<string, GoalKeep[]> | undefined, pending: readonly string[]): { keep?: Record<string, GoalKeep[]> } {
  const out: Record<string, GoalKeep[]> = {};
  for (const id of pending) if (keep?.[id]?.length) out[id] = keep[id];
  return Object.keys(out).length ? { keep: out } : {};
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

/**
 * Zeile für dog_walk_goals. Zusatzspalten (Bewegungstyp, Training, Zughund) nur mit
 * `withExtras`, und ohne die in `keep` genannten: Eine Spalte, die nicht in der Zeile steht,
 * lässt der Server beim Aktualisieren unverändert.
 */
export function goalRow(userId: string, dogId: string, goal: WalkGoal, withExtras: boolean, keep: readonly GoalKeep[] = []): Record<string, unknown> {
  const row: Record<string, unknown> = { dog_id: dogId, owner_id: userId, updated_at: new Date().toISOString() };
  if (!keep.includes('goal')) {
    // «automatisch»: kein eigenes Spazier-Ziel, darum unit leer (Richtwert gilt in der App).
    if (goal.auto) { row.unit = null; row.target = 0; } else { row.unit = goal.unit; row.target = goal.target; }
  }
  if (withExtras) for (const f of GOAL_EXTRAS) if (!keep.includes(f)) row[EXTRA_COLUMN[f]] = goal[f] ?? null;
  return row;
}

/** Fehler «Spalte unbekannt» (Migration 20261227120000 noch nicht auf dem Server). */
const missingColumn = (error: { code?: string; message?: string } | null) =>
  !!error && error.code !== '23502' && (error.code === 'PGRST204' || error.code === '42703' || /column/i.test(error.message ?? ''));

async function upsertGoal(userId: string, dogId: string, goal: WalkGoal, keep: readonly GoalKeep[] = []): Promise<boolean> {
  try {
    if (keep.includes('goal')) {
      // Spazier-Ziel soll im Konto bleiben: Das geht nur als Änderung einer bestehenden Zeile
      // (eine neue Zeile braucht Einheit und Wert). Gibt es im Konto noch keine Zeile, kann
      // dort auch nichts überschrieben werden: dann unten normal mit dem Ziel anlegen.
      const done = await updateExistingGoal(userId, dogId, goal, keep);
      if (done !== 'absent') return done === 'ok';
      // Keine Zeile im Konto und Ziel nicht gewählt: als «automatisch» anlegen, nicht den
      // Richtwert als eigenes Ziel festschreiben (Review Charge 67 S1).
      keep = keep.filter(f => f !== 'goal');
      goal = { ...goal, auto: true };
    }
    const first = await supabase.from('dog_walk_goals').upsert(goalRow(userId, dogId, goal, true, keep), { onConflict: 'dog_id' });
    // Datenbank ohne Migration 20261231120000 (unit noch Pflicht): Die Änderung bleibt auf dem
    // Gerät wartend und wird beim nächsten Laden erneut gesendet. Nichts geht verloren.
    if (!first.error) return true;
    if (!missingColumn(first.error)) return false;
    // Ältere Datenbank ohne Zusatzspalten: Gassi-Ziel trotzdem sichern, Rest bleibt auf dem Gerät.
    const { error } = await supabase.from('dog_walk_goals').upsert(goalRow(userId, dogId, goal, false), { onConflict: 'dog_id' });
    return !error;
  } catch { return false; }
}

/** Bestehende Zeile im Konto ändern, ohne das Spazier-Ziel (Einheit + Wert) anzufassen. */
async function updateExistingGoal(userId: string, dogId: string, goal: WalkGoal, keep: readonly GoalKeep[]): Promise<'ok' | 'absent' | 'failed'> {
  const patch = (withExtras: boolean) => {
    const { dog_id: _d, owner_id: _o, ...rest } = goalRow(userId, dogId, goal, withExtras, keep);
    return rest;
  };
  const run = (withExtras: boolean) => supabase.from('dog_walk_goals').update(patch(withExtras)).eq('dog_id', dogId).eq('owner_id', userId).select('dog_id');
  let res = await run(true);
  if (res.error && missingColumn(res.error)) res = await run(false);
  if (res.error || !Array.isArray(res.data)) return 'failed';
  return res.data.length ? 'ok' : 'absent';
}

/**
 * Ziele vom Server (nur eigene Hunde). Offline gesetzte Ziele werden zuerst nachgereicht
 * und gewinnen, bis der Server sie hat. Ohne Netz: die Kopie auf dem Gerät.
 */
export async function loadGoals(userId: string): Promise<GoalMap> {
  return (await loadGoalsResult(userId)).goals;
}

/** Wie `loadGoals`, sagt aber dazu, ob der Stand wirklich aus dem Konto gelesen wurde. */
export async function loadGoalsResult(userId: string): Promise<{ goals: GoalMap; fromServer: boolean }> {
  if (!userId) return { goals: {}, fromServer: false };
  const cache = await readCache(userId);
  const stillPending: string[] = [];
  for (const dogId of cache.pending) {
    if (!(await upsertGoal(userId, dogId, cache.goals[dogId], cache.keep?.[dogId]))) stillPending.push(dogId);
  }
  const kept = keepFor(cache.keep, stillPending);
  // Während dieses Lesens kann ein Speichern dazugekommen sein (eigene Kopie, eigener Upload).
  // Vor dem Zurückschreiben darum die Kopie neu lesen und alles übernehmen, was seit dem Start
  // neu wartet oder geändert wurde. Sonst fiele ein wartendes Speichern aus der Kopie.
  const withLaterSaves = async (goals: GoalMap, server?: GoalMap): Promise<GoalCache> => {
    const latest = await readCache(userId);
    const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
    // Nur saveGoal schreibt sonst in die Kopie: Jede Abweichung seit dem Start ist ein Speichern.
    const ids = new Set([...Object.keys(latest.goals), ...latest.pending]);
    const later = [...ids].filter(id => !same(latest.goals[id], cache.goals[id])
      || latest.pending.includes(id) !== cache.pending.includes(id) && latest.pending.includes(id)
      || !same(latest.keep?.[id], cache.keep?.[id]));
    if (!later.length) return { goals, pending: stillPending, ...kept };
    const out: GoalMap = { ...goals };
    const keep: Record<string, GoalKeep[]> = { ...kept.keep };
    const waiting = later.filter(id => latest.pending.includes(id));
    for (const id of later) {
      if (!latest.goals[id]) continue;
      const k = waiting.includes(id) ? latest.keep?.[id] ?? [] : [];
      out[id] = server ? mergePending(latest.goals[id], server[id], k) : latest.goals[id];
      if (waiting.includes(id)) keep[id] = k;
    }
    const pending = [...new Set([...stillPending, ...waiting])];
    return { goals: out, pending, ...keepFor(keep, pending) };
  };
  try {
    // select('*'): funktioniert mit und ohne die Zusatzspalten der neueren Migration.
    const { data, error } = await supabase.from('dog_walk_goals').select('*').eq('owner_id', userId);
    if (error || !Array.isArray(data)) { const next = await withLaterSaves(cache.goals); await writeCache(userId, next); return { goals: next.goals, fromServer: false }; }
    const fresh: GoalMap = {};
    for (const row of data as Record<string, unknown>[]) {
      const hasExtras = 'training_target' in row || 'pull_km_target' in row || 'energy' in row;
      const g = parseGoal({ unit: row.unit, target: row.target, energy: row.energy, training: row.training_target, pullKm: row.pull_km_target });
      if (!g || typeof row.dog_id !== 'string') continue;
      // Server ohne Zusatzspalten: Zusatzangaben aus der Kopie auf dem Gerät behalten.
      const local = cache.goals[row.dog_id];
      fresh[row.dog_id] = hasExtras || !local ? g : { ...g, energy: local.energy, training: local.training, pullKm: local.pullKm };
    }
    const server: GoalMap = { ...fresh };
    // Noch nicht nachgereicht: Die Änderung vom Gerät gewinnt. Was dabei bewusst nicht
    // mitgeschickt wird (`keep`, also nie angefasst), kommt aber aus dem Konto. Sonst gälte
    // ein blosser Vorschlag als gelesener Stand und würde beim nächsten Speichern das
    // Ziel im Konto überschreiben.
    for (const dogId of stillPending) fresh[dogId] = mergePending(cache.goals[dogId], fresh[dogId], cache.keep?.[dogId] ?? []);
    const next = await withLaterSaves(fresh, server);
    await writeCache(userId, next);
    return { goals: next.goals, fromServer: true };
  } catch { return { goals: cache.goals, fromServer: false }; }
}

/** Wartende Änderung vom Gerät über den Stand im Konto legen; nicht angefasste Angaben (`keep`) bleiben wie im Konto. */
export function mergePending(local: WalkGoal, server: WalkGoal | undefined, keep: readonly GoalKeep[]): WalkGoal {
  if (!server || !keep.length) return local;
  const out: WalkGoal = { ...local };
  if (keep.includes('goal')) {
    out.unit = server.unit; out.target = server.target;
    if (server.auto) out.auto = true; else delete out.auto;
  }
  if (keep.includes('energy')) out.energy = server.energy;
  if (keep.includes('training')) out.training = server.training;
  if (keep.includes('pullKm')) out.pullKm = server.pullKm;
  return out;
}

/**
 * Ziel speichern: zuerst auf dem Gerät, dann im Konto. Liefert, ob das Konto es schon hat.
 * `keep`: Zusatzangaben, die im Konto unverändert bleiben sollen (siehe GoalCache.keep).
 */
export async function saveGoal(userId: string, dogId: string, goal: WalkGoal, keep: readonly GoalKeep[] = []): Promise<boolean> {
  const clean = clampGoal(goal);
  const cache = await readCache(userId);
  const pending = [...new Set([...cache.pending, dogId])];
  // Wartet für diesen Hund schon ein Speichern (z. B. zweimal ohne Netz gespeichert), darf ein
  // Feld nur weggelassen werden, wenn es in BEIDEN Malen nicht angefasst wurde. Sonst ginge
  // eine Änderung aus dem ersten Speichern beim Nachreichen verloren: Der Vergleichsstand
  // enthält sie beim zweiten Mal bereits und sie sähe «nicht angefasst» aus.
  const earlier = cache.pending.includes(dogId) ? cache.keep?.[dogId] ?? [] : null;
  const keepList = GOAL_KEEPS.filter(f => keep.includes(f) && (earlier === null || earlier.includes(f)));
  await writeCache(userId, { goals: { ...cache.goals, [dogId]: clean }, pending, ...keepFor({ ...cache.keep, [dogId]: keepList }, pending) });
  const ok = await upsertGoal(userId, dogId, clean, keepList);
  if (ok) {
    const after = await readCache(userId);
    const left = after.pending.filter(id => id !== dogId);
    await writeCache(userId, { goals: after.goals, pending: left, ...keepFor(after.keep, left) });
  }
  return ok;
}

/** Zusatzangaben, die im Entwurf gleich sind wie im bekannten Stand (also nicht angefasst). */
export function untouchedExtras(draft: WalkGoal, known: WalkGoal | undefined): GoalExtra[] {
  return GOAL_EXTRAS.filter(f => (draft[f] ?? null) === (known?.[f] ?? null));
}

/**
 * Was beim Speichern im Konto unverändert bleiben soll: alles, was auf der Seite nicht
 * bewusst angefasst wurde (`touched`). Bewusst über die Handlung und nicht über einen
 * Wertvergleich: Der Entwurf kann auf einem Stand beruhen, der das Konto nicht kennt
 * (ohne Netz begonnen), und ein bewusst gesetzter Wert kann gleich sein wie der gezeigte.
 */
export function keepUntouched(touched: readonly GoalKeep[]): GoalKeep[] {
  return GOAL_KEEPS.filter(f => !touched.includes(f));
}

export async function getRouteMode(userId: string): Promise<RouteMode> {
  try {
    const v = await AsyncStorage.getItem(routeKey(userId));
    // Früher gewähltes «Ohne Heimzone» gilt ab jetzt als «Ganz»; nur «Nur Zeit + km» bleibt.
    return v == null ? DEFAULT_ROUTE_MODE : effectiveRouteMode(v);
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
