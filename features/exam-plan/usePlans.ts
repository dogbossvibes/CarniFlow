import { useCallback, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { loadPlans, type PlanState } from './store';

/** Geplante Prüfungen der Person; lädt bei jedem Fokus neu (nach Bearbeiten/Ergebnis). */
export function usePlans(uid: string) {
  const [state, setState] = useState<PlanState & { loading: boolean }>({ plans: [], country: null, loading: true });
  const reload = useCallback(async () => {
    try {
      const next = await loadPlans(uid);
      setState({ ...next, loading: false });
    } catch {
      setState(cur => ({ ...cur, loading: false }));
    }
  }, [uid]);
  useFocusEffect(useCallback(() => { void reload(); }, [reload]));
  return { ...state, reload, setState };
}
