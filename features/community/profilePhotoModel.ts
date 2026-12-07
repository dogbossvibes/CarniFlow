// Profilbild in Anyvis — reine Logik (ohne Netzwerk), damit testbar.
// Server: supabase/migrations/20261217120000_profile_photos.sql.

export const PROFILE_PHOTO_BUCKET = 'profile-photos';
/** Kantenlänge in Pixeln; das Bild wird quadratisch gespeichert. */
export const PROFILE_PHOTO_SIZE = 512;
/** Gültigkeit der signierten Links in Sekunden (1 h). */
export const PROFILE_PHOTO_URL_TTL = 3600;
/** Höchstens so viele Personen pro Abfrage (wie der Server). */
export const PROFILE_PHOTO_BATCH = 200;

export interface ProfilePhoto {
  uri: string;
  /** Stabiler Schlüssel für den Bild-Cache (der signierte Link ändert sich). */
  cacheKey: string;
}

export type ProfilePhotoMap = ReadonlyMap<string, ProfilePhoto>;

const PATH_RE = /^[0-9a-f-]{36}\/[0-9]{10,16}\.jpg$/;

export function profilePhotoPath(userId: string, now: number = Date.now()): string {
  return `${userId}/${now}.jpg`;
}

export function isOwnPhotoPath(userId: string, path: string | null | undefined): path is string {
  return typeof path === 'string' && PATH_RE.test(path) && path.startsWith(`${userId}/`);
}

/** Eindeutige, sortierte IDs ohne Leerwerte (stabiler Abfrageschlüssel). */
export function normalizeIds(ids: readonly (string | null | undefined)[]): string[] {
  return [...new Set(ids.filter((id): id is string => typeof id === 'string' && id.length > 0))].sort();
}

export function chunk<T>(items: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/** Quadratischer Ausschnitt aus der Mitte (falls die Auswahl nicht schon quadratisch ist). */
export function centerSquare(width: number, height: number): { originX: number; originY: number; width: number; height: number } | null {
  if (!(width > 0) || !(height > 0) || width === height) return null;
  const side = Math.min(width, height);
  return { originX: Math.floor((width - side) / 2), originY: Math.floor((height - side) / 2), width: side, height: side };
}

/** Zeitstempel aus dem Dateinamen (ms) oder NaN. */
export function photoTimestamp(path: string): number {
  const m = /\/([0-9]{10,16})\.jpg$/.exec(path);
  return m ? Number(m[1]) : NaN;
}

/**
 * Alte Dateien im eigenen Ordner, die weg können: alles ausser dem aktuellen
 * Bild und nur, was vor `before` (ms) hochgeladen wurde. So wird ein gerade
 * laufender Upload nie mitgelöscht.
 */
export function staleFiles(userId: string, names: readonly string[], keep: string | null, before: number): string[] {
  return names
    .map(n => `${userId}/${n}`)
    .filter(p => isOwnPhotoPath(userId, p) && p !== keep && photoTimestamp(p) < before);
}

export interface RawPhotoRow { user_id: string; path: string; updated_at?: string | null }
export interface SignedEntry { path: string | null; signedUrl: string | null; error?: string | null }

/** Server-Zeilen + signierte Links → Karte userId → Bild. Fehlende Links fallen weg. */
export function buildPhotoMap(rows: readonly RawPhotoRow[], signed: readonly SignedEntry[]): Map<string, ProfilePhoto> {
  const urlByPath = new Map<string, string>();
  for (const s of signed) if (s.path && s.signedUrl && !s.error) urlByPath.set(s.path, s.signedUrl);
  const out = new Map<string, ProfilePhoto>();
  for (const r of rows) {
    const uri = urlByPath.get(r.path);
    if (uri) out.set(r.user_id, { uri, cacheKey: r.path });
  }
  return out;
}
