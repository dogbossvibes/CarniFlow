import { useEffect, useState } from 'react';
import * as FileSystem from 'expo-file-system/legacy';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { signMediaUrl } from '@/lib/mediaUrl';

// Foto für das Teilen-Bild als data:-URI (max. 1080 px breit, JPEG).
// Hundefotos liegen im Storage und brauchen eine signierte URL; eine rohe
// Storage-URL zeigt das SVG-Bild nicht an (Feldbefund 10.12.: Ring leer).
// Als data:-URI erscheint das Foto in der Vorschau und sicher auch im
// exportierten PNG. Fehler → null, das Bild zeigt dann die Initiale wie bisher.
// Liest nur; das Original wird nie verändert.

export const SHARE_PHOTO_MAX_W = 1080;

async function toDataUri(source: string): Promise<string | null> {
  if (source.startsWith('data:')) return source;
  let local = source;
  if (/^https?:\/\//i.test(source)) {
    const signed = await signMediaUrl(source);
    if (!FileSystem.cacheDirectory) return null;
    const dir = `${FileSystem.cacheDirectory}zughund-share/`;
    await FileSystem.makeDirectoryAsync(dir, { intermediates: true }).catch(() => {});
    const res = await FileSystem.downloadAsync(signed, `${dir}photo-${Date.now()}.img`);
    if (res.status < 200 || res.status >= 300) return null;
    local = res.uri;
  }
  try {
    // Verkleinern spart Speicher beim Export; ohne das Modul das Original einlesen.
    const ctx = ImageManipulator.manipulate(local);
    ctx.resize({ width: SHARE_PHOTO_MAX_W });
    const ref = await ctx.renderAsync();
    const out = await ref.saveAsync({ base64: true, compress: 0.85, format: SaveFormat.JPEG });
    if (out.base64) return `data:image/jpeg;base64,${out.base64}`;
  } catch { /* weiter ohne Verkleinern */ }
  const b64 = await FileSystem.readAsStringAsync(local, { encoding: FileSystem.EncodingType.Base64 });
  return b64 ? `data:image/jpeg;base64,${b64}` : null;
}

/** Foto (Storage-URL oder lokale Datei) als data:-URI; null solange es lädt oder bei Fehler. */
export function usePhotoData(source: string | null): string | null {
  const [state, setState] = useState<{ source: string; uri: string | null } | null>(null);
  useEffect(() => {
    if (!source) return;
    let alive = true;
    toDataUri(source).then(uri => { if (alive) setState({ source, uri }); }).catch(() => { if (alive) setState({ source, uri: null }); });
    return () => { alive = false; };
  }, [source]);
  return source && state?.source === source ? state.uri : null;
}
