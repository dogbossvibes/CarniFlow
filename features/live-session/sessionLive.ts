import { Platform } from 'react-native';
import { setWatchRecording, type WatchRecording } from '@/modules/anyvo-watch-bridge';
import {
  endSessionActivity, isSessionActivitySupported, startSessionActivity, updateSessionActivity,
  type SessionActivityContent, type SessionActivityKind,
} from '@/modules/anyvo-session-activity';

// ──────────────────────────────────────────────────────────────────────────
// Grosse Live-Anzeige für eine laufende Aufnahme (ab dem nächsten nativen Build):
//   iOS 16.2+  eigene Live-Aktivität (Sperrbildschirm + Dynamic Island)
//   Android 16 Live Update mit Chip in der Statusleiste
// Liefert start() false (älterer Build, Gerät/Einstellung ohne Unterstützung),
// nutzt der Aufrufer die bisherige Anzeige. Nur Anzeige, wirft nie.
// ──────────────────────────────────────────────────────────────────────────

/** Apple und Android drosseln häufige Updates; die Uhr läuft nativ weiter. */
export const SESSION_LIVE_MIN_INTERVAL_MS = Platform.OS === 'android' ? 10_000 : 5_000;

export type { SessionActivityContent, SessionActivityKind };

export interface SessionLive {
  /** true = grosse Anzeige läuft (dann keine alte Anzeige zusätzlich starten). */
  start(sessionKey: string, content: SessionActivityContent): boolean;
  update(content: SessionActivityContent, force?: boolean, now?: number): void;
  stop(): void;
  isActive(): boolean;
}

/** Inhalt ohne laufende Sekunden: nur ein geänderter Wert löst ein Update aus. */
export function contentKey(c: SessionActivityContent): string {
  return [c.title, c.value, c.unit, c.side, c.detail, c.chip, c.paused ? 'p' : 'r', c.paused ? c.elapsedText : '',
    c.progress < 0 ? '-' : Math.round(c.progress * 100), c.progressStart, c.progressEnd, c.points.map(p => Math.round(p * 100)).join(','),
    c.watchAction ?? '', c.watchActionLabel ?? ''].join('|');
}

/** Inhalt der Live-Anzeige → Anzeige in der ANYVO-Uhr-App (Paket B). Rein, getestet. */
export function watchRecordingFrom(kind: SessionActivityKind, c: SessionActivityContent): WatchRecording {
  return {
    kind, title: c.title, value: c.value, unit: c.unit, side: c.side,
    elapsedS: c.elapsedS, paused: c.paused, pausedLabel: c.pausedLabel,
    buttons: c.watchAction && c.watchActionLabel ? [{ action: c.watchAction, label: c.watchActionLabel }] : [],
  };
}

export function createSessionLive(kind: SessionActivityKind, deepLinkUrl: string, channelName: () => string): SessionLive {
  let id: string | null = null;
  // Uhr-App bekommt den Zustand unabhängig davon, ob die Live-Aktivität erlaubt ist.
  let watchActive = false;
  let lastSentAt = 0;
  let lastKey = '';
  return {
    start(sessionKey, content) {
      watchActive = true;
      setWatchRecording(watchRecordingFrom(kind, content));
      if (id) return true;
      try {
        if (!isSessionActivitySupported()) return false;
        id = startSessionActivity({ kind, sessionKey, deepLinkUrl, channelName: channelName() }, content);
      } catch { id = null; }
      if (id) { lastSentAt = Date.now(); lastKey = contentKey(content); }
      return id != null;
    },
    update(content, force = false, now = Date.now()) {
      if (watchActive) setWatchRecording(watchRecordingFrom(kind, content), now);
      if (!id) return;
      const key = contentKey(content);
      const pauseChanged = key.split('|')[6] !== lastKey.split('|')[6];
      if (!force && !pauseChanged && (key === lastKey || now - lastSentAt < SESSION_LIVE_MIN_INTERVAL_MS)) return;
      lastSentAt = now;
      lastKey = key;
      void updateSessionActivity(id, content);
    },
    stop() {
      if (watchActive) { watchActive = false; setWatchRecording(null); }
      const current = id;
      id = null;
      lastSentAt = 0;
      lastKey = '';
      if (current) void endSessionActivity(current);
    },
    isActive() { return id != null; },
  };
}

/** mm:ss bzw. h:mm:ss für die Anzeige bei Pause. */
export function formatElapsed(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(Number.isFinite(totalSeconds) ? totalSeconds : 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${String(m).padStart(2, '0')}:${ss}`;
}
