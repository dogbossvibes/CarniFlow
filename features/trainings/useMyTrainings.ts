import { useCallback, useRef, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { getMyTrainings } from '@/services/trainingsService';
import type { MyPlan, MyTrainings } from './model';

/** «Meine Trainings» laden; bei jedem Fokus neu. Ältere Server: error, keine Daten. */
export function useMyTrainings() {
  const [data, setData] = useState<MyTrainings | null>(null);
  const [error, setError] = useState(false);
  const [loading, setLoading] = useState(true);
  const gen = useRef(0);

  const load = useCallback(async () => {
    const my = ++gen.current;
    setLoading(true);
    const res = await getMyTrainings();
    if (my !== gen.current) return;
    setError(res.error);
    if (res.data) setData(res.data);
    setLoading(false);
  }, []);

  useFocusEffect(useCallback(() => {
    void load();
    return () => { gen.current++; };
  }, [load]));

  /** Einen Termin lokal ersetzen (nach An-/Abmelden), bis neu geladen ist. */
  const replacePlan = useCallback((plan: MyPlan) => {
    setData(d => (d ? { ...d, items: d.items.map(i => (i.kind === 'plan' && i.planId === plan.planId ? plan : i)) } : d));
  }, []);

  return { data, error, loading, reload: load, replacePlan };
}
