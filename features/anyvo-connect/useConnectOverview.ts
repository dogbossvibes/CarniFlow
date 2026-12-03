import { useCallback, useMemo, useRef, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import { useSession } from '@/hooks/useSession';
import { loadConnectOverview } from '@/services/anyvoConnectService';
import { useCommunityT } from '@/features/community/i18n';
import type { ConnectOverview } from './connectModel';

const REFRESH_MS = 30_000;

/**
 * Übersicht für ANYVO Connect. Lädt beim Fokus und danach alle 30 s, solange
 * der Bildschirm sichtbar ist. Fehler lassen den letzten Stand stehen.
 */
export function useConnectOverview() {
  const { session } = useSession();
  const me = session?.user.id ?? null;
  const t = useCommunityT();
  const [overview, setOverview] = useState<ConnectOverview | null>(null);
  const [failed, setFailed] = useState(false);
  const [loading, setLoading] = useState(false);
  const generation = useRef(0);
  const labels = useMemo(() => ({ voice: t('cxVoice'), image: t('cxImage'), video: t('cxVideo') }), [t]);

  const reload = useCallback(async () => {
    if (!me) return;
    const current = ++generation.current;
    setLoading(true);
    const next = await loadConnectOverview(me, labels).catch(() => null);
    if (current !== generation.current) return;
    setLoading(false);
    if (next) { setOverview(next); setFailed(false); } else setFailed(true);
  }, [me, labels]);

  useFocusEffect(useCallback(() => {
    void reload();
    const timer = setInterval(() => { void reload(); }, REFRESH_MS);
    return () => { clearInterval(timer); generation.current++; };
  }, [reload]));

  return { overview, failed, loading, reload };
}
