import { useCallback, useEffect, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { loadPlans, subscribePlans, type PlanState } from './store';

/** Geplante Prüfungen der Person; lädt bei jedem Fokus neu und folgt späteren Änderungen (z. B. «Rückgängig»). */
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
  useEffect(() => subscribePlans((changed, next) => {
    if (changed === uid) setState({ ...next, loading: false });
  }), [uid]);
  return { ...state, reload, setState };
}
