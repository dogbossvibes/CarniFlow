import { useQuery } from '@tanstack/react-query';
import type { TrainingUnit } from '@/types/trainingUnit';
import type { TrainingSession } from '@/types';
import { getTrainingUnits } from '@/services/trainingUnitService';
import { getTrainingSessions } from '@/services/training';
import { getUserTrackSessions } from '@/features/tracking/services/trackService';
import { buildFeed, type FeedItem } from '@/services/trainingFeed';
import { useSession } from '@/hooks/useSession';
import { readPendingLocalTracks } from '@/features/training/journal/localPendingTracks';

// Vereinheitlichte Trainings-Zeitleiste (alt + neu) für Verlauf, Stats, Dashboard.
// Über React Query gecacht + dedupliziert (gleicher queryKey → ein Fetch für
// alle Consumer). `includeLocalPending` (nur Journal): zusätzlich abgeschlossene
// Fährten, die nur auf diesem Gerät liegen (Upload ausstehend/fehlgeschlagen).
export function useTrainingFeed(dogId?: string, opts: { includeLocalPending?: boolean } = {}) {
  const includeLocal = opts.includeLocalPending === true;
  const { session } = useSession();
  const uid = session?.user.id;

  const query = useQuery({
    queryKey: includeLocal ? ['trainingFeed', uid, dogId ?? null, 'withLocal'] : ['trainingFeed', uid, dogId ?? null],
    enabled:  !!uid,
    queryFn:  async (): Promise<FeedItem[]> => {
      const [u, s, t] = await Promise.all([
        getTrainingUnits(uid!, dogId),
        getTrainingSessions(uid!, dogId),
        getUserTrackSessions(uid!),
      ]);
      const failure = u.error || s.error || t.error;
      if (failure) throw (failure instanceof Error ? failure : new Error(String(failure)));
      const units    = (u.data as TrainingUnit[])    ?? [];
      const sessions = (s.data as TrainingSession[]) ?? [];
      // Aktive Fährten aus training_sessions(type='track'), abgeschlossen + ggf. nach Hund.
      const serverTracks = (t.data ?? []) as any[];
      const localTracks = includeLocal
        ? (await readPendingLocalTracks(uid!, new Set(serverTracks.map(r => r.id)))).map(r => ({ ...r, localOnly: true }))
        : [];
      const tracks   = [...serverTracks, ...localTracks].filter(r => r.status === 'completed' && (!dogId || r.dog_id === dogId));
      return buildFeed(units, sessions, tracks);
    },
  });

  return {
    ownerId: uid,
    feed:    query.data ?? [],
    error: query.error,
    loading: uid ? query.isPending : false,
    refresh: query.refetch,
  };
}
