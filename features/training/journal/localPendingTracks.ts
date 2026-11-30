import { getLocalDb } from '@/lib/localDb/client';
import { localDayKey } from '@/features/dogs/dateInput';
import { isTransferTrainingSession } from '@/features/tracking-transfer/syncGuard';
import type { LocalTrainingSession } from '@/features/sync/types/sync';

// Journal: abgeschlossene Fährten, die nur auf diesem Gerät liegen (Upload ausstehend
// oder fehlgeschlagen), zusätzlich anzeigen. Nur LESEN – nichts wird geändert,
// gelöscht oder neu in die Warteschlange gelegt. Hochladen bleibt Sache des Sync.

/** Lokale Session in die Form einer Server-Zeile (training_sessions, type='track') bringen. */
export function localTrackToServerRow(local: LocalTrainingSession): Record<string, unknown> {
  const summary = ((): Record<string, any> => {
    try {
      const p = local.payload_json ? JSON.parse(local.payload_json) : null;
      return p && typeof p === 'object' && !Array.isArray(p) ? p : {};
    } catch { return {}; }
  })();
  const surface = ((): string[] | null => {
    try { const v = local.surface_types ? JSON.parse(local.surface_types) : null; return Array.isArray(v) ? v : null; } catch { return null; }
  })();
  const when = local.started_at ?? local.created_at ?? null;
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  return {
    id: local.local_id,   // = spätere training_sessions.id (clientseitige UUID)
    owner_id: local.user_id,
    dog_id: local.dog_id,
    type: 'track',
    status: 'completed',
    session_date: localDayKey(when) ?? (when ?? '').slice(0, 10),
    started_at: local.started_at ?? null,
    ended_at: local.ended_at ?? null,
    duration_seconds: local.duration_seconds ?? null,
    search_duration_seconds: num(summary.run?.duration_seconds),
    notes: local.notes ?? null,
    rating: null,
    created_at: local.created_at ?? when ?? '',
    surface_types: surface,
    distance_meters: num(summary.distanceMeters),
    latitude: local.latitude ?? null,
    longitude: local.longitude ?? null,
    location_name: local.location_name ?? null,
  };
}

/** Lokale Fährten, die (noch) nicht auf dem Server sind. Doppelte (schon hochgeladen) fallen weg. */
export function pendingLocalTrackRows(locals: LocalTrainingSession[], ownerId: string, serverIds: Set<string>): Record<string, unknown>[] {
  return locals
    .filter(l => l.user_id === ownerId && !l.deleted_at && l.type === 'track' && l.status === 'completed')
    .filter(l => l.sync_status !== 'synced' && !String(l.sync_status ?? '').startsWith('deleted'))
    .filter(l => !serverIds.has(l.local_id) && !(l.remote_id && serverIds.has(l.remote_id)))
    .filter(l => !isTransferTrainingSession(l))
    .map(localTrackToServerRow);
}

/** Aus der lokalen DB lesen; bei jedem Fehler leer (das Journal zeigt dann wie bisher nur Server-Fährten). */
export async function readPendingLocalTracks(ownerId: string, serverIds: Set<string>): Promise<Record<string, unknown>[]> {
  try {
    const db = await getLocalDb();
    const rows = await db.getAllAsync<LocalTrainingSession>(
      `select * from local_training_sessions where user_id=? and deleted_at is null and type='track' and status='completed'`, ownerId);
    return pendingLocalTrackRows(rows ?? [], ownerId, serverIds);
  } catch {
    return [];
  }
}
