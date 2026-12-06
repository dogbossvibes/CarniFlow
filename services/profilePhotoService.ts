import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { supabase } from '@/lib/supabase';
import { uploadFileToStorage } from '@/services/storageUpload';
import { isReportResult, type ReportResult } from '@/features/community/model';
import {
  buildPhotoMap, centerSquare, chunk, normalizeIds, photoTimestamp, profilePhotoPath, staleFiles,
  PROFILE_PHOTO_BATCH, PROFILE_PHOTO_BUCKET, PROFILE_PHOTO_SIZE, PROFILE_PHOTO_URL_TTL,
  type ProfilePhoto, type RawPhotoRow,
} from '@/features/community/profilePhotoModel';

// Profilbild in Anyvis. Server: supabase/migrations/20261217120000_profile_photos.sql.
// Der Bucket ist privat: andere bekommen das Bild nur über profile_photo_paths()
// (bestätigte Verbindung oder gemeinsame Gruppe, nie bei Blockierung) und
// kurzlebige signierte Links.

/**
 * Quadratisch zuschneiden, auf 512 px verkleinern und als JPEG neu speichern.
 * Das neue Speichern übernimmt keine EXIF-Daten (Standort, Kamera).
 */
async function prepare(uri: string, width?: number, height?: number): Promise<string> {
  const ctx = ImageManipulator.manipulate(uri);
  const crop = centerSquare(width ?? 0, height ?? 0);
  if (crop) ctx.crop(crop);
  ctx.resize({ width: PROFILE_PHOTO_SIZE, height: PROFILE_PHOTO_SIZE });
  const ref = await ctx.renderAsync();
  const out = await ref.saveAsync({ compress: 0.8, format: SaveFormat.JPEG });
  return out.uri;
}

/**
 * Alte eigene Dateien entfernen. Gemeldete Bilder schützt der Server (bleiben).
 * Ohne `keep` wird das aktuelle Bild zuerst beim Server nachgelesen; klappt das
 * nicht, wird nichts gelöscht.
 */
export async function cleanupOwnPhotoFiles(userId: string, keep?: string | null, before: number = Date.now() - 10 * 60_000): Promise<void> {
  try {
    if (keep === undefined) {
      const { data: row, error } = await supabase.from('profile_photos').select('path').eq('user_id', userId).maybeSingle();
      if (error) return;
      keep = (row as { path?: string } | null)?.path ?? null;
    }
    const { data } = await supabase.storage.from(PROFILE_PHOTO_BUCKET).list(userId, { limit: 100 });
    const stale = staleFiles(userId, (data ?? []).map(f => f.name), keep, before);
    if (stale.length) await supabase.storage.from(PROFILE_PHOTO_BUCKET).remove(stale);
  } catch { /* best-effort */ }
}

export async function setOwnProfilePhoto(userId: string, input: { uri: string; width?: number; height?: number }): Promise<void> {
  const prepared = await prepare(input.uri, input.width, input.height);
  const path = profilePhotoPath(userId);
  await uploadFileToStorage(PROFILE_PHOTO_BUCKET, path, prepared, 'image/jpeg', { upsert: false });
  const { error } = await supabase.rpc('profile_photo_set', { p_path: path });
  if (error) {
    try { await supabase.storage.from(PROFILE_PHOTO_BUCKET).remove([path]); } catch { /* best-effort */ }
    throw new Error('profile_photo_set failed');
  }
  await cleanupOwnPhotoFiles(userId, path, photoTimestamp(path));
}

export async function clearOwnProfilePhoto(userId: string): Promise<void> {
  const { error } = await supabase.rpc('profile_photo_clear');
  if (error) throw new Error('profile_photo_clear failed');
  await cleanupOwnPhotoFiles(userId, null, Number.POSITIVE_INFINITY);
}

/**
 * Sichtbare Profilbilder für diese Personen. Fehler (z. B. Server noch ohne
 * Migration) ergeben eine leere Karte: dann bleiben die Initialen wie bisher.
 */
export async function fetchProfilePhotos(ids: readonly (string | null | undefined)[]): Promise<Map<string, ProfilePhoto>> {
  const users = normalizeIds(ids);
  const out = new Map<string, ProfilePhoto>();
  for (const part of chunk(users, PROFILE_PHOTO_BATCH)) {
    const { data, error } = await supabase.rpc('profile_photo_paths', { p_users: part });
    if (error || !Array.isArray(data) || data.length === 0) continue;
    const rows = data as RawPhotoRow[];
    const { data: signed } = await supabase.storage.from(PROFILE_PHOTO_BUCKET)
      .createSignedUrls(rows.map(r => r.path), PROFILE_PHOTO_URL_TTL);
    for (const [k, v] of buildPhotoMap(rows, signed ?? [])) out.set(k, v);
  }
  return out;
}

export async function reportProfilePhoto(input: { userId: string; note?: string | null; alsoBlock?: boolean }): Promise<ReportResult> {
  const { data, error } = await supabase.rpc('profile_photo_report', {
    p_user: input.userId,
    p_note: input.note?.trim() ? input.note.trim() : null,
    p_also_block: input.alsoBlock === true,
  });
  if (error) return 'failed';
  return isReportResult(data) ? data : 'failed';
}
