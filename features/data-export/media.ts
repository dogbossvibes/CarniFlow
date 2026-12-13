// Welche Dateien (Fotos, Videos, Sprachnotizen, Dokumente) in den Export kommen.
// Nur Dateien im eigenen Ordner (erste Pfadebene = eigene User-ID). Chat-Bilder liegen unter
// <gruppe>/<absender>/…; dort zählt die zweite Ebene. Dateien anderer Personen (z. B. Bilder
// anderer im Gruppenchat oder Trainer-Kommentare) kommen nie hinein.
import type { CollectedData, Row } from './collect';

export const OWN_FOLDER_BUCKETS = [
  'dog-avatars', 'dog-documents', 'training-photos', 'training-videos', 'training-audio',
  'media-images', 'media-videos', 'media-audio', 'profile-photos',
] as const;
export const CHAT_IMAGE_BUCKET = 'group-chat-images';
const ALL_BUCKETS = new Set<string>([...OWN_FOLDER_BUCKETS, CHAT_IMAGE_BUCKET]);

export interface MediaRef { bucket: string; path: string }

/** Ordnernamen in der ZIP-Datei (verständlich statt technischer Bucket-Namen). */
const FOLDER: Record<string, string> = {
  'dog-avatars': 'hundefotos', 'dog-documents': 'hunde-dokumente', 'training-photos': 'trainings-fotos',
  'training-videos': 'trainings-videos', 'training-audio': 'sprachnotizen', 'media-images': 'bilder',
  'media-videos': 'videos', 'media-audio': 'audio', 'profile-photos': 'profilbild', [CHAT_IMAGE_BUCKET]: 'chat-bilder',
};

// /storage/v1/object/public/<bucket>/<path>  bzw.  /sign/ oder /authenticated/
const URL_RE = /\/storage\/v1\/object\/(?:public|sign|authenticated)\/([^/?#]+)\/([^?#]+)/;

function ownRef(bucket: string, rawPath: string, userId: string): MediaRef | null {
  if (!ALL_BUCKETS.has(bucket)) return null;
  let path: string;
  try { path = decodeURIComponent(rawPath).replace(/^\/+/, ''); } catch { return null; }
  if (!path || path.includes('..') || path.endsWith('/')) return null;
  const parts = path.split('/');
  const owner = bucket === CHAT_IMAGE_BUCKET ? parts[1] : parts[0];
  if (!owner || owner.toLowerCase() !== userId.toLowerCase() || parts.length < 2) return null;
  return { bucket, path };
}

/** Speicher-URL oder (bei bekannten Spalten) reiner Pfad → eigene Datei. */
export function refFromValue(value: unknown, userId: string, plainBucket?: string): MediaRef | null {
  if (typeof value !== 'string' || !value.trim()) return null;
  const raw = value.trim();
  const m = raw.match(URL_RE);
  if (m) return ownRef(m[1], m[2], userId);
  if (plainBucket && !/^[a-z]+:\/\//i.test(raw)) return ownRef(plainBucket, raw, userId);
  return null;
}

/** Sucht in allen Zeilen nach Datei-Verweisen (auch in Listen und JSON-Feldern). */
export function refsFromData(data: CollectedData, userId: string): MediaRef[] {
  const found = new Map<string, MediaRef>();
  const add = (ref: MediaRef | null) => { if (ref) found.set(`${ref.bucket}/${ref.path}`, ref); };
  const scan = (node: unknown, depth: number) => {
    if (depth > 32 || node == null) return;
    if (typeof node === 'string') { if (node.includes('/storage/v1/object/')) add(refFromValue(node, userId)); return; }
    if (Array.isArray(node)) { for (const item of node) scan(item, depth + 1); return; }
    if (typeof node === 'object') for (const v of Object.values(node as Row)) scan(v, depth + 1);
  };
  for (const section of Object.values(data)) for (const rows of Object.values(section)) for (const row of rows) scan(row, 0);
  // Spalten mit reinen Pfaden (ohne URL).
  for (const row of data.gesundheit.dokumente ?? []) add(refFromValue(row.file_url, userId, 'dog-documents'));
  for (const row of data.konto.profilbild ?? []) add(refFromValue(row.path, userId, 'profile-photos'));
  for (const row of data.nachrichten.gruppenchat ?? []) {
    const images = Array.isArray(row.images) ? row.images : [];
    for (const image of images) {
      const path = image && typeof image === 'object' ? (image as Row).path : image;
      add(refFromValue(path, userId, CHAT_IMAGE_BUCKET));
    }
  }
  return [...found.values()];
}

/** Datei-Name ohne Zeichen, die Windows/macOS in ZIP-Dateien stören. */
export function safeSegment(value: string): string {
  const cleaned = value.normalize('NFC').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').replace(/^\.+/, '_').trim();
  return (cleaned || '_').slice(0, 120);
}

/** Pfad in der ZIP-Datei: dateien/<ordner>/<pfad ohne eigene User-ID>. */
export function zipPathForRef(ref: MediaRef): string {
  const parts = ref.path.split('/');
  const rest = ref.bucket === CHAT_IMAGE_BUCKET ? [parts[0], ...parts.slice(2)] : parts.slice(1);
  return ['dateien', FOLDER[ref.bucket] ?? safeSegment(ref.bucket), ...rest.map(safeSegment)].join('/');
}

export function dedupeRefs(refs: readonly MediaRef[]): MediaRef[] {
  const map = new Map<string, MediaRef>();
  for (const ref of refs) map.set(`${ref.bucket}/${ref.path}`, ref);
  return [...map.values()].sort((a, b) => `${a.bucket}/${a.path}`.localeCompare(`${b.bucket}/${b.path}`));
}
