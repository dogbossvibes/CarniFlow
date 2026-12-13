// App (iOS/Android): ZIP-Datei im Cache schreiben, Dateien aus dem Speicher laden,
// anschliessend über das Teilen-Menü speichern oder teilen. Browser: exportPlatform.web.ts.
import { Directory, File, FileMode, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { supabase } from '@/lib/supabase';
import type { FileSource, LocalExport } from './build';
import { readFileChunks, readLocalExport } from './localData';
import type { MediaRef } from './media';
import { listOwnStorageFiles } from './storageList';
import type { ZipSink } from './zip';

const DIR_NAME = 'data-export';
const KEEP_MS = 24 * 60 * 60 * 1000;
const SIGNED_URL_TTL = 600;

export interface ExportTarget { sink: ZipSink; finish(): Promise<string>; abort(): void }

function exportDir(): Directory {
  const dir = new Directory(Paths.cache, DIR_NAME);
  if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
  return dir;
}

/** Eigene ältere Exporte (über 24 h) und liegengebliebene Zwischendateien entfernen. */
export function pruneOldExports(now = Date.now()): void {
  try {
    for (const entry of exportDir().list()) {
      if (!(entry instanceof File)) continue;
      const isTemp = entry.name.startsWith('tmp-');
      const old = (entry.modificationTime ?? 0) < now - KEEP_MS;
      if ((isTemp || old) && /^(tmp-|ANYVO-Daten-)/.test(entry.name)) entry.delete();
    }
  } catch { /* best-effort */ }
}

export function createTarget(rootName: string): ExportTarget {
  const dir = exportDir();
  const file = new File(dir, `${rootName}.zip`);
  if (file.exists) file.delete();
  file.create();
  const handle = file.open(FileMode.Truncate);
  let closed = false;
  const close = () => { if (!closed) { closed = true; handle.close(); } };
  return {
    sink: { write: chunk => { handle.writeBytesSync(chunk); } },
    finish: async () => { close(); return file.uri; },
    abort: () => { try { close(); } catch { /* ignore */ } try { if (file.exists) file.delete(); } catch { /* ignore */ } },
  };
}

let tempCounter = 0;

/** Lädt eine eigene Datei über eine kurzlebige, signierte Adresse in den Cache und liest sie in Stücken. */
export async function openStorageFile(ref: MediaRef): Promise<FileSource | null> {
  const { data, error } = await supabase.storage.from(ref.bucket).createSignedUrl(ref.path, SIGNED_URL_TTL);
  if (error || !data?.signedUrl) return null;
  const temp = new File(exportDir(), `tmp-${Date.now()}-${++tempCounter}`);
  let downloaded: File;
  try { downloaded = await File.downloadFileAsync(data.signedUrl, temp, { idempotent: true }); }
  catch { try { if (temp.exists) temp.delete(); } catch { /* ignore */ } return null; }
  async function* chunks(): AsyncIterable<Uint8Array> {
    try { yield* readFileChunks(downloaded); }
    finally { try { downloaded.delete(); } catch { /* ignore */ } }
  }
  return { size: downloaded.size ?? null, chunks: chunks() };
}

export const listOwnFiles = (userId: string) => listOwnStorageFiles(supabase.storage as never, userId);
export const readLocal = (userId: string): Promise<LocalExport> => readLocalExport(userId);

export async function shareExport(uri: string, dialogTitle: string): Promise<void> {
  if (!await Sharing.isAvailableAsync()) throw new Error('sharing-unavailable');
  await Sharing.shareAsync(uri, { mimeType: 'application/zip', UTI: 'public.zip-archive', dialogTitle });
}

export const SHARE_KIND: 'share' | 'download' = 'share';
