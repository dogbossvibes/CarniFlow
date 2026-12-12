import * as Crypto from 'expo-crypto';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { supabase } from '@/lib/supabase';
import { uploadFileToStorage } from '@/services/storageUpload';
import {
  GROUP_CHAT_IMAGES_MAX, isSendError, parseGroupChatMessage,
  type GroupChatImage, type GroupChatMessage, type GroupChatSendError,
} from './groupChatModel';

// Bilder im Gruppen- und Vereinschat (Server: 20261222120000_group_chat_images.sql).
// Ablauf: verkleinern (ohne Standort-/Kameradaten) → in den privaten Bucket hochladen
// → Nachricht mit den Pfaden senden. Angezeigt wird über kurzlebige signierte Links;
// der Server gibt sie nur Gruppenmitgliedern und nur für sichtbare Nachrichten.

export const GROUP_CHAT_IMAGE_BUCKET = 'group-chat-images';
/** Längste Seite nach dem Verkleinern (wie Chat-Bilder im 1:1-Chat). */
export const GROUP_CHAT_IMAGE_MAX_SIDE = 1600;
const JPEG_QUALITY = 0.75;

export interface PickedImage { uri: string; width?: number | null; height?: number | null }
export interface PreparedImage { uri: string; w: number; h: number }

/** Zielgrösse: längste Seite höchstens 1600 px, nie vergrössern. */
export function targetSize(width: number, height: number, maxSide = GROUP_CHAT_IMAGE_MAX_SIDE): { width: number; height: number } {
  if (!(width > 0) || !(height > 0)) return { width: maxSide, height: maxSide };
  const scale = Math.min(1, maxSide / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/**
 * Neu als JPEG speichern: verkleinert und ohne die Metadaten des Originals
 * (Standort, Kamera, Aufnahmezeit). Die Ausrichtung wird dabei ins Bild übernommen.
 */
export async function prepareGroupChatImage(img: PickedImage): Promise<PreparedImage> {
  const ctx = ImageManipulator.manipulate(img.uri);
  if (img.width && img.height) {
    const size = targetSize(img.width, img.height);
    if (size.width < img.width || size.height < img.height) ctx.resize(size);
  } else {
    ctx.resize({ width: GROUP_CHAT_IMAGE_MAX_SIDE });
  }
  const ref = await ctx.renderAsync();
  const saved = await ref.saveAsync({ compress: JPEG_QUALITY, format: SaveFormat.JPEG });
  return { uri: saved.uri, w: saved.width, h: saved.height };
}

/** Pfad <gruppe>/<absender>/<uuid>.jpg (so prüft es der Server). */
export function groupChatImagePath(groupId: string, userId: string, id: string = Crypto.randomUUID()): string {
  return `${groupId.toLowerCase()}/${userId.toLowerCase()}/${id.toLowerCase()}.jpg`;
}

/** Bilder vorbereiten und hochladen. onProgress: Anteil 0..1 über alle Bilder. */
export async function uploadGroupChatImages(
  groupId: string, images: readonly PickedImage[], onProgress?: (fraction: number) => void,
): Promise<GroupChatImage[]> {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error('not-signed-in');
  const list = images.slice(0, GROUP_CHAT_IMAGES_MAX);
  const out: GroupChatImage[] = [];
  for (let i = 0; i < list.length; i++) {
    const prepared = await prepareGroupChatImage(list[i]);
    const path = groupChatImagePath(groupId, user.id);
    await uploadFileToStorage(GROUP_CHAT_IMAGE_BUCKET, path, prepared.uri, 'image/jpeg', { upsert: false });
    out.push({ path, w: prepared.w, h: prepared.h });
    onProgress?.((i + 1) / list.length);
  }
  return out;
}

export async function sendGroupChatImages(
  groupId: string, body: string, images: readonly GroupChatImage[],
): Promise<{ message: GroupChatMessage | null; error: GroupChatSendError | null }> {
  const { data, error } = await supabase.rpc('group_chat_send_images', { p_group: groupId, p_body: body, p_images: images });
  if (error || !data || typeof data !== 'object') return { message: null, error: 'failed' };
  const r = data as { message?: unknown; error?: unknown };
  if (r.error) return { message: null, error: isSendError(r.error) ? r.error : 'failed' };
  const message = parseGroupChatMessage(r.message);
  return message ? { message, error: null } : { message: null, error: 'failed' };
}

export interface GroupChatImageSettings { enabled: boolean; canChange: boolean }

/**
 * Bilder in der Gruppe erlaubt? Ohne Wert lesen, mit Wert setzen (nur Leitung).
 * null = kein Zugang oder Fehler (z. B. Server ohne diese Funktion: dann kein Bild-Knopf).
 */
export async function groupChatImageSettings(groupId: string, enabled?: boolean): Promise<GroupChatImageSettings | null> {
  const { data, error } = await supabase.rpc('group_chat_image_settings', { p_group: groupId, p_enabled: enabled ?? null });
  if (error || !data || typeof data !== 'object') return null;
  const r = data as { enabled?: unknown; can_change?: unknown };
  return { enabled: r.enabled !== false, canChange: r.can_change === true };
}

// Signierte Links: 1 Stunde gültig, 2 Minuten vorher neu holen.
const TTL_SECONDS = 3600;
const cache = new Map<string, { url: string; exp: number }>();

/** Signierte Links für Pfade. Fehlende (z. B. ausgeblendet, kein Netz) fehlen in der Map. */
export async function signGroupChatImages(paths: readonly string[], now: number = Date.now()): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const missing: string[] = [];
  for (const p of new Set(paths)) {
    const hit = cache.get(p);
    if (hit && hit.exp > now) out.set(p, hit.url); else missing.push(p);
  }
  if (missing.length === 0) return out;
  try {
    const { data, error } = await supabase.storage.from(GROUP_CHAT_IMAGE_BUCKET).createSignedUrls(missing, TTL_SECONDS);
    if (error || !Array.isArray(data)) return out;
    for (const item of data) {
      if (item && !item.error && item.path && item.signedUrl) {
        cache.set(item.path, { url: item.signedUrl, exp: now + (TTL_SECONDS - 120) * 1000 });
        out.set(item.path, item.signedUrl);
      }
    }
  } catch { /* kein Netz: Bilder zeigen einen Platzhalter */ }
  return out;
}

/** Nur für Tests. */
export function clearGroupChatImageCache(): void { cache.clear(); }
