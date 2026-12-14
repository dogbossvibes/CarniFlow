import { useCallback, useSyncExternalStore } from 'react';
import { useFocusEffect } from 'expo-router';
import type { GassiT } from './i18n';
import { formatAmount, resolveGoal, weekProgress, type WalkGoal } from './model';
import { listWalks, type WalkSummary } from './repository';
import { reminderBody, syncGoalReminder } from './reminder';
import { loadGoalsResult, readCachedGoals, type GoalMap } from './settings';
import { autoGoal, pullItemsFromRuns, type ActivityItem, type GoalDog } from './activity';
import { listZughundRuns } from '@/features/zughund/history';

// Gemeinsamer, nur lesender Stand für Startseite, Übersicht, Ziel-Seite und Abzeichen:
// Spaziergänge (lokal + Server) und Wochenziele. Ein Stand für alle Bildschirme, damit
// beim Wechseln nicht jedes Mal neu geladen wird (höchstens alle 20 s, ausser erzwungen).

export interface GassiWeekState { userId: string | null; walks: WalkSummary[]; goals: GoalMap; /** Zughund-Läufe als km je Hund (für den Zughund-Ring). */ pulls: ActivityItem[]; loaded: boolean; /** Ziele wurden in dieser Sitzung aus dem Konto gelesen (nicht nur Kopie auf dem Gerät). */ goalsSynced: boolean; /** Zeitpunkt des Stands (für Wochenrechnungen ohne Date.now im Rendern). */ at: number }

const EMPTY: GassiWeekState = { userId: null, walks: [], goals: {}, pulls: [], loaded: false, goalsSynced: false, at: 0 };
const MIN_GAP_MS = 20_000;
let state: GassiWeekState = EMPTY;
let lastLoad = 0;
let inflight: Promise<GassiWeekState> | null = null;
const listeners = new Set<() => void>();

function set(next: GassiWeekState) { state = next; for (const l of listeners) l(); }
function subscribe(cb: () => void) { listeners.add(cb); return () => { listeners.delete(cb); }; }
const snapshot = () => state;

/** Lädt Spaziergänge und Ziele neu. Ohne `force` höchstens alle 20 s. */
export async function refreshGassiWeek(userId: string | null, force = false): Promise<GassiWeekState> {
  if (!userId) { if (state.userId) set(EMPTY); return EMPTY; }
  if (state.userId !== userId) {
    // Anderes Konto: sofort leeren und die Ziel-Kopie vom Gerät zeigen, dann laden.
    set({ userId, walks: [], goals: await readCachedGoals(userId).catch(() => ({})), pulls: [], loaded: false, goalsSynced: false, at: Date.now() });
    lastLoad = 0;
  }
  if (!force && Date.now() - lastLoad < MIN_GAP_MS) return state;
  if (inflight) return inflight;
  inflight = (async () => {
    try {
      const [walks, goals, runs] = await Promise.all([
        listWalks(userId).catch(() => null), loadGoalsResult(userId).catch(() => null), listZughundRuns(userId).catch(() => null),
      ]);
      if (state.userId !== userId) return state;
      lastLoad = Date.now();
      set({ userId, walks: walks ?? state.walks, goals: goals?.goals ?? state.goals, pulls: runs ? pullItemsFromRuns(runs) : state.pulls, loaded: true, goalsSynced: state.goalsSynced || !!goals?.fromServer, at: Date.now() });
      return state;
    } finally { inflight = null; }
  })();
  return inflight;
}

/** Ziel sofort im gemeinsamen Stand übernehmen (nach dem Speichern auf der Ziel-Seite). */
export function setGoalInWeek(dogId: string, goal: WalkGoal) {
  if (!state.userId) return;
  set({ ...state, goals: { ...state.goals, [dogId]: goal }, at: Date.now() });
}

/** Spaziergang sofort aus dem gemeinsamen Stand nehmen (nach dem Löschen). */
export function dropWalkFromWeek(walkId: string) {
  set({ ...state, walks: state.walks.filter(w => w.id !== walkId), at: Date.now() });
}

/** Für Bildschirme: Stand lesen und beim Öffnen auffrischen. */
export function useGassiWeek(userId: string | null): GassiWeekState & { refresh: (force?: boolean) => Promise<GassiWeekState> } {
  const s = useSyncExternalStore(subscribe, snapshot, snapshot);
  useFocusEffect(useCallback(() => { void refreshGassiWeek(userId); }, [userId]));
  const refresh = useCallback((force = true) => refreshGassiWeek(userId, force), [userId]);
  return { ...(s.userId === userId ? s : { ...EMPTY, userId }), refresh };
}

type DogLite = { id: string; name: string } & GoalDog;

/** Sonntags-Erinnerung neu planen (nur wenn eingeschaltet). Lädt vorher frisch. */
export async function refreshGoalReminder(userId: string, dogs: readonly DogLite[], t: GassiT, comma = true): Promise<void> {
  const s = await refreshGassiWeek(userId, true);
  const now = Date.now();
  const rows = dogs.map(d => {
    const goal = resolveGoal(s.goals, d.id, d.birth_date ?? null, now, autoGoal(d, now));
    const p = weekProgress(s.walks, d.id, goal, now);
    return { name: d.name, ratio: p.ratio, hasGoal: goal.unit !== 'none', leftText: formatAmount(Math.max(0, p.target - p.done), goal.unit, comma) };
  });
  const body = reminderBody(rows, r => t('reminderLine', { name: r.name, left: r.leftText }));
  await syncGoalReminder(userId, t('reminderTitle'), body, t('reminderGeneric'), now);
}
