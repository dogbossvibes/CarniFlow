import { useCallback, useEffect, useState } from 'react';
import type { TrainingSession } from '@/types';
import { getTrainingSessions } from '@/services/training';
import { useSession } from '@/hooks/useSession';
import { isSpartePageSessionType } from '@/features/sparte-page/sessionTypes';
// Spaziergänge (Gassi-Modus) sind kein Training: nicht im Trainingsverlauf.
import { isGassiSessionType } from '@/features/gassi/model';

export function useTrainingSessions(dogId?: string) {
  const { session } = useSession();
  const [sessions, setSessions] = useState<TrainingSession[]>([]);
  const [loading,  setLoading]  = useState(true);
  const [error,    setError]    = useState<string | null>(null);

  const refresh = useCallback(async () => {
    const uid = session?.user.id;
    if (!uid) { setLoading(false); return; }

    setLoading(true);
    setError(null);
    const { data, error: err } = await getTrainingSessions(uid, dogId);
    if (err) setError(err.message);
    // Messwerte der Sparten-Seiten (Agility, Obedience, Mondioring) sind kein eigenes Training.
    else     setSessions(((data as (TrainingSession & { type?: string | null })[]) ?? []).filter(x => !isSpartePageSessionType(x.type) && !isGassiSessionType(x.type)));
    setLoading(false);
  }, [session?.user.id, dogId]);

  // Laden nach dem ersten Render starten (nicht synchron im Effekt: react-hooks/set-state-in-effect).
  useEffect(() => {
    let alive = true;
    void Promise.resolve().then(() => { if (alive) return refresh(); });
    return () => { alive = false; };
  }, [refresh]);

  return { sessions, loading, error, refresh };
}
