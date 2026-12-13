import { useEffect, useState } from 'react';
import { listZughundRuns } from '@/features/zughund/history';
import { averagePace } from './model';

/** Eigenes Durchschnittstempo aus den letzten Zughund-Läufen (nur lesend); null = keins. */
export function useOwnPace(userId: string | null, enabled = true): { paceSecPerKm: number; runs: number } | null {
  const [pace, setPace] = useState<{ paceSecPerKm: number; runs: number } | null>(null);
  useEffect(() => {
    if (!userId || !enabled) return;
    let alive = true;
    void listZughundRuns(userId).then(list => { if (alive) setPace(averagePace(list)); }).catch(() => {});
    return () => { alive = false; };
  }, [userId, enabled]);
  return pace;
}
