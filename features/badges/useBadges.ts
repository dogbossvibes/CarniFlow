import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useFocusEffect } from 'expo-router';
import { useSession } from '@/hooks/useSession';
import type { FeedItem } from '@/services/trainingFeed';
import { listExamsForDog } from '@/features/exam-book/store';
import { walkBadgeStats } from '@/features/gassi/model';
import { autoGoal, type GoalDog } from '@/features/gassi/activity';
import { useGassiWeek } from '@/features/gassi/useGassiWeek';
import {
  activityFromFeedItem, computeBadges, examFromResult, mergeSeen, newlyEarned, sanitizeSeen,
  type BadgeActivity, type BadgeExam, type BadgeSummary, type SeenTiers,
} from './model';

// Liest nur vorhandene Daten: den gecachten Trainings-Feed und das lokale
// Prüfungsbuch. Schreibt einzig die lokale Anzeigehilfe «schon gesehen»
// (AsyncStorage, pro Person), nie Kundendaten.

const NO_DOGS: readonly { id: string; birth_date?: string | null }[] = [];
const seenKey = (userId: string) => `anyvo.badges.seen.v1.${userId}`;

export async function readSeenTiers(userId: string): Promise<SeenTiers | null> {
  try {
    const raw = await AsyncStorage.getItem(seenKey(userId));
    return sanitizeSeen(raw ? JSON.parse(raw) : null);
  } catch { return null; }
}

async function writeSeenTiers(userId: string, seen: SeenTiers): Promise<void> {
  try { await AsyncStorage.setItem(seenKey(userId), JSON.stringify(seen)); } catch { /* best-effort */ }
}

/**
 * Feed und Hunde kommen vom aufrufenden Bildschirm (dort ohnehin geladen),
 * damit keine zusätzlichen Abfragen entstehen.
 */
export function useBadges({ feed, dogIds: dogIdList, dogId = null, dogs = NO_DOGS }: {
  feed: readonly FeedItem[]; dogIds: readonly string[]; dogId?: string | null;
  /** Für das Gassi-Ziel nach Alter (Geburtsdatum); ohne Angabe gilt der Standardwert. */
  dogs?: readonly ({ id: string } & GoalDog)[];
}) {
  const { user } = useSession();
  const userId = user?.id ?? null;
  const [exams, setExams] = useState<BadgeExam[]>([]);
  const [seen, setSeen] = useState<SeenTiers | null | undefined>(undefined);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  const dogIds = useMemo(() => [...dogIdList].sort().join(','), [dogIdList]);

  const loadExams = useCallback(async () => {
    if (!userId) { setExams([]); return; }
    const ids = dogIds ? dogIds.split(',') : [];
    const lists = await Promise.all(ids.map(id => listExamsForDog(userId, id).catch(() => [])));
    if (alive.current) setExams(lists.flat().map(examFromResult));
  }, [userId, dogIds]);

  const loadSeen = useCallback(async () => {
    if (!userId) { setSeen(null); return; }
    const s = await readSeenTiers(userId);
    if (alive.current) setSeen(s);
  }, [userId]);

  useFocusEffect(useCallback(() => {
    void loadExams();
    void loadSeen();
  }, [loadExams, loadSeen]));

  const activities = useMemo<BadgeActivity[]>(
    () => feed.map(activityFromFeedItem).filter((a): a is BadgeActivity => !!a),
    [feed],
  );
  // Spaziergänge (Gassi-Modus): eigener, gemeinsamer Stand, nicht Teil des Trainings-Feeds.
  const week = useGassiWeek(userId);
  const walkDogs = useMemo(
    () => dogIdList.map(id => { const d = dogs.find(x => x.id === id); return { id, birth_date: d?.birth_date ?? null, breed: d?.breed ?? null, gender: d?.gender ?? null }; }), [dogIdList, dogs]);
  const walksAll = useMemo(() => walkBadgeStats(week.walks, week.goals, walkDogs, null, week.at, d => autoGoal(d, week.at)), [week.walks, week.goals, walkDogs, week.at]);
  const walksDog = useMemo(
    () => (dogId ? walkBadgeStats(week.walks, week.goals, walkDogs, dogId, week.at, d => autoGoal(d, week.at)) : walksAll), [week.walks, week.goals, walkDogs, dogId, walksAll, week.at]);
  const summary = useMemo<BadgeSummary>(() => computeBadges(activities, exams, { dogId }, walksDog), [activities, exams, dogId, walksDog]);
  // «Neu» immer über alle Hunde, damit ein Hundefilter nichts als gesehen markiert.
  const overall = useMemo<BadgeSummary>(
    () => (dogId ? computeBadges(activities, exams, {}, walksAll) : summary), [activities, exams, dogId, summary, walksAll]);
  const fresh = useMemo(
    () => (seen === undefined ? [] : newlyEarned(overall.badges, seen)), [overall, seen]);

  const markSeen = useCallback(() => {
    if (!userId || seen === undefined) return;
    const next = mergeSeen(seen, overall.badges);
    setSeen(next);
    void writeSeenTiers(userId, next);
  }, [userId, seen, overall]);

  return {
    summary,
    fresh,
    hasActivity: activities.length > 0 || exams.length > 0 || week.walks.length > 0,
    markSeen,
    reloadExams: loadExams,
  };
}
