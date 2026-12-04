import { useEffect, useState } from 'react';
import { sharesEnabled } from '@/services/communityShareService';

/**
 * Notbremse (community_switches): «Teilen …» nur zeigen, wenn die Funktion
 * auf dem Server an ist. Geprüft beim Öffnen des Bildschirms.
 * Unbekannt, offline oder Fehler = aus.
 */
export function useSharesEnabled(): boolean {
  const [on, setOn] = useState(false);
  useEffect(() => {
    let alive = true;
    void sharesEnabled().catch(() => false).then(v => { if (alive) setOn(v); });
    return () => { alive = false; };
  }, []);
  return on;
}
