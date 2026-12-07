import { supabase } from '@/lib/supabase';
import { syncNow } from '@/features/sync/services/syncEngine';
import { deleteLocalZughundRun } from './localRepository';
import { ZUGHUND_SESSION_TYPE } from './model';

// Einen Zughund-Lauf auf ausdrücklichen Wunsch löschen (mit Rückfrage im Screen).
// Lokal vorhandene Läufe: weich löschen + Löschung zum Server vormerken (geht auch
// offline). Läufe nur vom Server (anderes Gerät): direkt beim Server löschen,
// eingeschränkt auf eigene Zeilen mit type = 'zughund'. Nie Fährten oder Mantrails.

export async function deleteZughundRun(userId: string, run: { id: string; source: 'local' | 'remote' }): Promise<boolean> {
  if (!userId || !run.id) return false;
  if (run.source === 'local') {
    const ok = await deleteLocalZughundRun(run.id, userId).catch(() => false);
    if (ok) void syncNow().catch(() => {});
    return ok;
  }
  try {
    const { error } = await supabase.from('training_sessions').delete()
      .eq('id', run.id).eq('owner_id', userId).eq('type', ZUGHUND_SESSION_TYPE);
    return !error;
  } catch {
    return false;
  }
}
