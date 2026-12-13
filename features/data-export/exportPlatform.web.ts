// Browser-Planer: ZIP-Datei im Speicher des Browsers sammeln und als Download anbieten.
// Nicht synchronisierte Einträge gibt es im Browser nicht (die liegen nur auf dem Telefon).
import { supabase } from '@/lib/supabase';
import type { FileSource, LocalExport } from './build';
import type { MediaRef } from './media';
import { listOwnStorageFiles } from './storageList';
import type { ZipSink } from './zip';

export interface ExportTarget { sink: ZipSink; finish(): Promise<string>; abort(): void }

const CHUNK = 1024 * 1024;
const urls = new Map<string, string>();

export function pruneOldExports(): void { /* Browser: nichts zu tun */ }

export function createTarget(rootName: string): ExportTarget {
  let parts: BlobPart[] = [];
  return {
    sink: { write: chunk => { parts.push(chunk.slice()); } },
    finish: async () => {
      const blob = new Blob(parts, { type: 'application/zip' });
      parts = [];
      for (const url of urls.values()) URL.revokeObjectURL(url);
      urls.clear();
      const url = URL.createObjectURL(blob);
      urls.set(url, `${rootName}.zip`);
      return url;
    },
    abort: () => { parts = []; },
  };
}

export async function openStorageFile(ref: MediaRef): Promise<FileSource | null> {
  const { data, error } = await supabase.storage.from(ref.bucket).download(ref.path);
  if (error || !data) return null;
  const bytes = new Uint8Array(await data.arrayBuffer());
  async function* chunks(): AsyncIterable<Uint8Array> {
    for (let i = 0; i < bytes.length; i += CHUNK) yield bytes.subarray(i, i + CHUNK);
  }
  return { size: bytes.length, chunks: chunks() };
}

export const listOwnFiles = (userId: string) => listOwnStorageFiles(supabase.storage as never, userId);
export const readLocal = async (_userId: string): Promise<LocalExport> => ({ rows: {}, files: [] });

/** Startet den Download der fertigen Datei (auch erneut). */
export async function shareExport(url: string, _dialogTitle?: string): Promise<void> {
  const name = urls.get(url) ?? 'ANYVO-Daten.zip';
  const a = document.createElement('a');
  a.href = url; a.download = name; a.rel = 'noopener';
  document.body.appendChild(a); a.click(); a.remove();
}

export const SHARE_KIND: 'share' | 'download' = 'download';
