import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';

// Darf dieses Konto die Seite «Zahlen» sehen? Der Server entscheidet (app_admins).
// Bei jedem Fehler (z. B. Funktion noch nicht auf dem Server): nein.
export function useUsageStatsAccess(userId: string | null | undefined): boolean {
  const [result, setResult] = useState<{ userId: string; allowed: boolean } | null>(null);
  useEffect(() => {
    if (!userId) return;
    let active = true;
    Promise.resolve(supabase.rpc('usage_stats_access'))
      .then(({ data, error }) => { if (active) setResult({ userId, allowed: !error && data === true }); })
      .catch(() => { /* bleibt nein */ });
    return () => { active = false; };
  }, [userId]);
  // Antwort gilt nur für das Konto, für das sie geholt wurde.
  return !!userId && result?.userId === userId && result.allowed;
}
