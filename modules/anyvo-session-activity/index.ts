// anyvo-session-activity: grosse Live-Anzeige für laufende Aufnahmen.
//  • iOS 16.2+: eigene Live-Aktivität (Sperrbildschirm + Dynamic Island).
//  • Android 16+: «Live Update» (beförderte laufende Benachrichtigung mit Chip in der
//    Statusleiste und Fortschrittsbalken).
// Nur Anzeige. Ohne natives Modul (ältere Builds) oder ohne Unterstützung des Geräts
// sind alle Aufrufe sichere No-ops; die App nutzt dann die bisherige Anzeige.
import Native from './src/AnyvoSessionActivityModule';
import type { SessionActivityContent, SessionActivityStartInput } from './src/AnyvoSessionActivity.types';

export type { SessionActivityContent, SessionActivityKind, SessionActivityStartInput } from './src/AnyvoSessionActivity.types';

export function isSessionActivityModuleAvailable(): boolean {
  return Native != null;
}

/** true, wenn das Gerät die grosse Anzeige jetzt zeigen darf (Einstellungen inklusive). */
export function isSessionActivitySupported(): boolean {
  if (!Native) return false;
  try { return Native.isSupported(); } catch { return false; }
}

/**
 * true, wenn der installierte Build die Kamera-Erlaubnis enthält (iOS: NSCameraUsageDescription,
 * Android: CAMERA im Manifest). Ältere Builds ohne diesen Eintrag würden beim Öffnen der Kamera
 * abstürzen (iOS) bzw. immer ablehnen (Android), deshalb wird «Foto aufnehmen» nur dann gezeigt.
 */
export function hasCameraUsage(): boolean {
  if (!Native) return false;
  try { return Native.hasCameraUsage(); } catch { return false; }
}

export function startSessionActivity(input: SessionActivityStartInput, content: SessionActivityContent): string | null {
  if (!Native) return null;
  try { return Native.start(input, sanitize(content)) ?? null; } catch { return null; }
}

export async function updateSessionActivity(id: string, content: SessionActivityContent): Promise<boolean> {
  if (!Native) return false;
  try { return await Native.update(id, sanitize(content)); } catch { return false; }
}

export async function endSessionActivity(id: string): Promise<boolean> {
  if (!Native) return false;
  try { return await Native.end(id); } catch { return false; }
}

/** Werte begrenzen, damit die native Seite nie mit NaN oder Riesenlisten arbeitet. */
export function sanitize(c: SessionActivityContent): SessionActivityContent {
  const clamp01 = (n: number) => Math.min(1, Math.max(0, n));
  const progress = Number.isFinite(c.progress) && c.progress >= 0 ? clamp01(c.progress) : -1;
  return {
    ...c,
    elapsedS: Number.isFinite(c.elapsedS) ? Math.max(0, Math.floor(c.elapsedS)) : 0,
    progress,
    points: progress < 0 ? [] : c.points.filter(Number.isFinite).map(clamp01).slice(0, 20),
  };
}
