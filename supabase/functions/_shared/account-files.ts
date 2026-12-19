/** Dateien eines gelöschten Kontos aus dem Speicher entfernen (delete-account). */

// Erste Pfadebene = eigene User-ID. Gleiche Liste wie im Daten-Export
// (features/data-export/media.ts); ein Test hält beide zusammen.
export const OWN_FOLDER_BUCKETS = [
  'dog-avatars', 'dog-documents', 'training-photos', 'training-videos', 'training-audio',
  'media-images', 'media-videos', 'media-audio', 'profile-photos',
] as const;
/** Chat-Bilder liegen unter <gruppe>/<absender>/<datei>. */
export const CHAT_IMAGE_BUCKET = 'group-chat-images';

const PAGE = 1000;
const REMOVE_CHUNK = 100;
const ATTEMPTS = 3;

type StorageError = { message?: string } | null;
type Entry = { name: string; id: string | null };
export interface StorageLike {
  from(bucket: string): {
    list(prefix: string, options: { limit: number; offset: number; sortBy: { column: string; order: string } }):
      Promise<{ data: Entry[] | null; error: StorageError }>;
    remove(paths: string[]): Promise<{ data: unknown; error: StorageError }>;
  };
}

// supabase-js wirft nicht, sondern liefert { error }. Hier wird daraus ein echter Fehler, mit Wiederholung.
async function retry<T>(run: () => Promise<{ data: T; error: StorageError }>): Promise<T> {
  let last: StorageError = null;
  for (let i = 0; i < ATTEMPTS; i++) {
    try {
      const { data, error } = await run();
      if (!error) return data;
      last = error;
    } catch (e) { last = e as StorageError; }
  }
  throw new Error(last?.message ?? 'STORAGE_ERROR');
}

async function listFolder(storage: StorageLike, bucket: string, prefix: string): Promise<Entry[]> {
  const all: Entry[] = [];
  for (let offset = 0; ; offset += PAGE) {
    const page = await retry(() => storage.from(bucket).list(prefix, { limit: PAGE, offset, sortBy: { column: 'name', order: 'asc' } }));
    all.push(...(page ?? []));
    if ((page?.length ?? 0) < PAGE) return all;
  }
}

/** Alle Dateien unter einem Ordner, auch über 1000 hinaus und in Unterordnern. */
export async function listFiles(storage: StorageLike, bucket: string, prefix: string): Promise<string[]> {
  const files: string[] = [];
  for (const item of await listFolder(storage, bucket, prefix)) {
    const path = `${prefix}/${item.name}`;
    if (item.id === null) files.push(...await listFiles(storage, bucket, path));
    else files.push(path);
  }
  return files;
}

async function removeFiles(storage: StorageLike, bucket: string, paths: string[]): Promise<void> {
  for (let i = 0; i < paths.length; i += REMOVE_CHUNK) {
    const chunk = paths.slice(i, i + REMOVE_CHUNK);
    await retry(() => storage.from(bucket).remove(chunk));
  }
}

/**
 * Entfernt alle eigenen Dateien. `keep`: Chat-Bilder aus offenen Meldungen, die die Moderation
 * noch braucht. Ein Fehler in einem Bucket hält die übrigen nicht auf; zurück kommen die Namen
 * der Buckets, in denen etwas liegen blieb (keine Pfade, keine IDs).
 */
export async function purgeAccountFiles(storage: StorageLike, userId: string, keep: ReadonlySet<string> = new Set()): Promise<string[]> {
  if (!userId) throw new Error('USER_REQUIRED');
  const failed: string[] = [];
  for (const bucket of OWN_FOLDER_BUCKETS) {
    try { await removeFiles(storage, bucket, await listFiles(storage, bucket, userId)); }
    catch { failed.push(bucket); }
  }
  try {
    const groups = (await listFolder(storage, CHAT_IMAGE_BUCKET, '')).filter(g => g.id === null);
    for (const group of groups) {
      const files = await listFiles(storage, CHAT_IMAGE_BUCKET, `${group.name}/${userId}`);
      await removeFiles(storage, CHAT_IMAGE_BUCKET, files.filter(f => !keep.has(f)));
    }
  } catch { failed.push(CHAT_IMAGE_BUCKET); }
  return failed;
}
