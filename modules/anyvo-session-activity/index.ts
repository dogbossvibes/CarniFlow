// anyvo-session-activity: grosse Live-Anzeige für laufende Aufnahmen.
//  • iOS 16.2+: eigene Live-Aktivität (Sperrbildschirm + Dynamic Island).
//  • Android 16+: «Live Update» (beförderte laufende Benachrichtigung mit Chip in der
//    Statusleiste und Fortschrittsbalken).
// Nur Anzeige. Ohne natives Modul (ältere Builds) oder ohne Unterstützung des Geräts
// sind alle Aufrufe sichere No-ops; die App nutzt dann die bisherige Anzeige.
import Native from './src/AnyvoSessionActivityModule';
import type { SessionActivityContent, SessionActivityStartInput, WatchAction, WatchActionEvent } from './src/AnyvoSessionActivity.types';

export type { SessionActivityContent, SessionActivityKind, SessionActivityStartInput, WatchAction, WatchActionEvent } from './src/AnyvoSessionActivity.types';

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

const WATCH_ACTIONS: readonly WatchAction[] = ['item', 'pause', 'resume', 'pauseToggle', 'pee', 'poo'];

/** Prüft ein Roh-Ereignis von der nativen Seite; alles Unbekannte → null. Rein, getestet. */
export function parseWatchActionEvent(raw: unknown): WatchActionEvent | null {
  if (!raw || typeof raw !== 'object') return null;
  const { action, sessionKey } = raw as { action?: unknown; sessionKey?: unknown };
  if (typeof action !== 'string' || !(WATCH_ACTIONS as readonly string[]).includes(action)) return null;
  return { action: action as WatchAction, sessionKey: typeof sessionKey === 'string' ? sessionKey : '' };
}

/**
 * Taste/Doppeltippen auf der Apple Watch (iOS 18+, nächster nativer Build). Ohne Modul
 * (ältere Builds, Android) ein sicheres No-op. Gibt eine Abmelde-Funktion zurück.
 */
export function addWatchActionListener(listener: (event: WatchActionEvent) => void): () => void {
  if (!Native || typeof Native.addListener !== 'function') return () => undefined;
  try {
    const sub = Native.addListener('onWatchAction', raw => {
      const event = parseWatchActionEvent(raw);
      if (event) listener(event);
    });
    return () => { try { sub.remove(); } catch { /* bereits entfernt */ } };
  } catch { return () => undefined; }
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
    // Ohne Befehl UND Beschriftung keine Uhr-Taste (native Seite nimmt dann "").
    watchAction: c.watchAction && c.watchActionLabel ? c.watchAction : undefined,
    watchActionLabel: c.watchAction && c.watchActionLabel ? c.watchActionLabel.slice(0, 24) : undefined,
  };
}
