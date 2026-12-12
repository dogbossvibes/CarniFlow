// Grenzen und Dateitypen für Uploads (Chat-Videos, Hunde-Dokumente).
// Reine Funktionen ohne Netz, damit die App VOR dem Hochladen eine klare
// Meldung zeigen kann, statt erst nach einem langen Upload «fehlgeschlagen».

/** Chat-Videos: Supabase lehnt grössere Dateien ab (Standard-Grenze 50 MB). */
export const CHAT_VIDEO_MAX_BYTES = 50 * 1024 * 1024;

/** Hunde-Dokumente: Grenze des Buckets `dog-documents` (DOG_DOCUMENTS_STORAGE.sql). */
export const DOG_DOCUMENT_MAX_BYTES = 10 * 1024 * 1024;

/** Dateitypen, die der Bucket `dog-documents` annimmt (DOG_DOCUMENTS_STORAGE.sql). */
export const DOG_DOCUMENT_MIME_TYPES = ['application/pdf', 'image/jpeg', 'image/png', 'image/heic', 'image/webp'] as const;

const EXT_MIME: Record<string, string> = {
  pdf: 'application/pdf', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', heic: 'image/heic', webp: 'image/webp',
};

/** Ganze Megabyte für Meldungen («höchstens 10 MB»). */
export const megabytes = (bytes: number) => Math.round(bytes / (1024 * 1024));

/**
 * Richtiger Inhaltstyp für ein Video nach Dateiendung. «video/mov» gibt es nicht;
 * iPhone-Videos sind «video/quicktime». Ein falscher Typ kann das Abspielen stören.
 */
export function videoMimeType(ext: string | null | undefined): string {
  switch ((ext ?? '').toLowerCase()) {
    case 'mov': case 'qt': return 'video/quicktime';
    case 'm4v': return 'video/x-m4v';
    case '3gp': return 'video/3gpp';
    case 'webm': return 'video/webm';
    case 'mkv': return 'video/x-matroska';
    default: return 'video/mp4';
  }
}

/**
 * Dateityp eines gewählten Dokuments vereinheitlichen. Fehlt der Typ oder ist er
 * allgemein («application/octet-stream»), zählt die Dateiendung.
 */
export function dogDocumentMime(mime: string | null | undefined, name: string | null | undefined): string {
  const m = (mime ?? '').toLowerCase().trim();
  if (m === 'image/jpg' || m === 'image/pjpeg') return 'image/jpeg';
  if (m && m !== 'application/octet-stream') return m;
  const ext = (name ?? '').split('.').pop()?.toLowerCase() ?? '';
  return EXT_MIME[ext] ?? (m || 'application/octet-stream');
}

export type DogDocumentProblem = 'too_large' | 'unsupported_type' | null;

/** Prüft ein gewähltes Dokument gegen die Bucket-Regeln. null = passt. */
export function dogDocumentProblem(file: { mime: string; size?: number | null }): DogDocumentProblem {
  if (!(DOG_DOCUMENT_MIME_TYPES as readonly string[]).includes(file.mime)) return 'unsupported_type';
  if (typeof file.size === 'number' && file.size > DOG_DOCUMENT_MAX_BYTES) return 'too_large';
  return null;
}
