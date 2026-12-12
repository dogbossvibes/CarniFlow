// Listet die eigenen Ordner (erste Ebene = eigene User-ID) in den Speicherbereichen.
// Findet auch Dateien, auf die keine Zeile mehr zeigt. Best-effort: Ein Bereich ohne
// Leserecht oder ein Fehler überspringt nur diesen Bereich.
import { OWN_FOLDER_BUCKETS, type MediaRef } from './media';

export interface StorageLike {
  from(bucket: string): { list(prefix: string, opts: { limit: number; offset: number; sortBy?: { column: string; order: string } }): Promise<{ data: any[] | null; error: unknown }> };
}

const PAGE = 100;
const MAX_FILES = 20_000;

async function listFolder(storage: StorageLike, bucket: string, prefix: string, out: MediaRef[], depth: number): Promise<void> {
  if (depth > 8) return;
  for (let offset = 0; out.length < MAX_FILES; offset += PAGE) {
    const { data, error } = await storage.from(bucket).list(prefix, { limit: PAGE, offset, sortBy: { column: 'name', order: 'asc' } });
    if (error) throw error;
    const entries = data ?? [];
    for (const entry of entries) {
      const name = typeof entry?.name === 'string' ? entry.name : '';
      if (!name || name === '.emptyFolderPlaceholder') continue;
      const path = `${prefix}/${name}`;
      if (entry.id === null || entry.id === undefined) await listFolder(storage, bucket, path, out, depth + 1);
      else out.push({ bucket, path });
    }
    if (entries.length < PAGE) return;
  }
}

export async function listOwnStorageFiles(storage: StorageLike, userId: string): Promise<MediaRef[]> {
  const out: MediaRef[] = [];
  for (const bucket of OWN_FOLDER_BUCKETS) {
    const before = out.length;
    try { await listFolder(storage, bucket, userId, out, 0); } catch { out.length = before; }
  }
  return out;
}
