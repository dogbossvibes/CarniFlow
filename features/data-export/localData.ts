// Noch nicht synchronisierte Einträge auf diesem Telefon (Offline-Erfassung). Nur lesen,
// nie ändern: Der Export darf die Warteschlange und lokale Entwürfe nicht anfassen.
// Nur Einträge des angemeldeten Kontos (falls mehrere Konten dasselbe Gerät nutzen).
import { Platform } from 'react-native';
import { File, FileMode } from 'expo-file-system';
import { getLocalDb, SQLITE_AVAILABLE } from '@/lib/localDb/client';
import type { Row } from './collect';
import type { FileSource, LocalExport } from './build';
import { safeSegment } from './media';
import { listRoutePlans } from '@/features/route-plans/storage';

const CHUNK = 1024 * 1024;

/** Liest eine lokale Datei in Stücken von 1 MB. */
export async function* readFileChunks(file: File): AsyncIterable<Uint8Array> {
  // Nur lesend öffnen: der Export darf lokale Dateien nie verändern.
  const handle = file.open(FileMode.ReadOnly);
  try {
    for (;;) {
      const bytes = handle.readBytesSync(CHUNK);
      if (!bytes.length) return;
      yield bytes;
    }
  } finally { handle.close(); }
}

function openLocal(uri: string): Promise<FileSource | null> {
  try {
    const file = new File(uri);
    if (!file.exists) return Promise.resolve(null);
    return Promise.resolve({ size: file.size ?? null, chunks: readFileChunks(file) });
  } catch { return Promise.resolve(null); }
}

const placeholders = (n: number) => Array.from({ length: n }, () => '?').join(',');

export async function readLocalExport(userId: string): Promise<LocalExport> {
  if (Platform.OS === 'web' || !SQLITE_AVAILABLE || !userId) return { rows: {}, files: [] };
  const db = await getLocalDb();
  const rows: Record<string, Row[]> = {};
  const all = async (table: string, sql: string, ...args: (string | number)[]) => {
    try { const r = await db.getAllAsync<Row>(sql, ...args); if (r.length) rows[table] = r; return r; } catch { return []; }
  };
  const sessions = await all('local_training_sessions',
    `select * from local_training_sessions where user_id = ? and coalesce(sync_status,'') not in ('synced','deleted_pending') and deleted_at is null`, userId);
  const ids = sessions.map(s => String(s.local_id));
  const media: Row[] = [];
  for (let i = 0; i < ids.length; i += 200) {
    const part = ids.slice(i, i + 200), q = placeholders(part.length);
    await all(`local_track_points#${i}`, `select * from local_track_points where session_local_id in (${q})`, ...part);
    await all(`local_track_markers#${i}`, `select * from local_track_markers where session_local_id in (${q})`, ...part);
    media.push(...await all(`local_media_files#${i}`, `select * from local_media_files where session_local_id in (${q}) and coalesce(sync_status,'') <> 'synced'`, ...part));
    await all(`sync_queue#${i}`, `select * from sync_queue where status in ('pending','processing','failed','conflict') and entity_local_id in (${q})`, ...part);
  }
  await all('local_exam_results', `select * from local_exam_results where owner_id = ? and state <> 'synced'`, userId);
  await all('local_training_unit_tracks', `select * from local_training_unit_tracks where owner_id = ? and state <> 'synced'`, userId);
  // Geplante Strecken (nur auf dem Gerät, AsyncStorage). Heimzone wird beim Export wie überall ausgeschnitten.
  const routePlans = await listRoutePlans(userId).catch(() => []);
  if (routePlans.length) rows.geplante_strecken = routePlans as unknown as Row[];
  // Teil-Tabellen (#0, #200 …) zu einer Liste je Tabelle zusammenführen.
  const merged: Record<string, Row[]> = {};
  for (const [key, list] of Object.entries(rows)) { const name = key.split('#')[0]; merged[name] = [...(merged[name] ?? []), ...list]; }
  const files = media
    .filter(m => typeof m.local_uri === 'string' && m.local_uri)
    .map(m => {
      const uri = String(m.local_uri);
      const ext = uri.match(/\.([a-z0-9]{1,5})$/i)?.[1] ?? 'bin';
      return { zipPath: `dateien/nicht-synchronisiert/${safeSegment(String(m.local_id))}.${ext}`, open: () => openLocal(uri) };
    });
  return { rows: merged, files };
}
