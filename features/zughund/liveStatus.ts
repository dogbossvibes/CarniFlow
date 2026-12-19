import { Platform } from 'react-native';
import { createSessionLive, formatElapsed, type SessionActivityContent } from '@/features/live-session/sessionLive';

// ──────────────────────────────────────────────────────────────────────────
// Lauf-Werte ausserhalb der App: Sperrbildschirm und Benachrichtigung.
//
// • iOS 16.2+: Live-Aktivität über expo-live-activity, dieselbe Vorlage wie die
//   Fährte (Titel + Untertitel). Sperrbildschirm und Dynamic Island.
// • Android: laufende, stille Benachrichtigung im eigenen Kanal, die bei jeder
//   Aktualisierung an Ort und Stelle ersetzt wird (gleiche Kennung).
//
// • Ab dem nächsten nativen Build: grosse Anzeige (iOS eigene Live-Aktivität mit
//   grossen Zahlen, Android 16 Live Update mit Chip). Läuft sie, entfällt die
//   einfache Anzeige oben. Ältere Builds und Geräte bleiben bei der einfachen.
//
// Nur Anzeige und immer best-effort: Fehler oder fehlende Berechtigungen ändern
// nichts an der Aufnahme. Startet nie GPS und fragt keine Berechtigung an.
// ──────────────────────────────────────────────────────────────────────────

export const ZUGHUND_LIVE_CHANNEL_ID = 'zughund-live';
export const ZUGHUND_LIVE_NOTIFICATION_ID = 'zughund-live';
/** Apple drosselt häufige Live-Activity-Updates; Android-Benachrichtigungen ebenso. */
export const LIVE_STATUS_MIN_INTERVAL_MS = Platform.OS === 'android' ? 10_000 : 5_000;

export interface LiveStatusText { title: string; subtitle: string }

type LiveActivityLib = typeof import('expo-live-activity');
type NotificationsLib = typeof import('expo-notifications');

let la: LiveActivityLib | null | undefined;
let notif: NotificationsLib | null | undefined;
function liveActivity(): LiveActivityLib | null {
  if (Platform.OS !== 'ios') return null;
  if (la === undefined) { try { la = require('expo-live-activity') as LiveActivityLib; } catch { la = null; } }
  return la;
}
function notifications(): NotificationsLib | null {
  if (Platform.OS !== 'android') return null;
  if (notif === undefined) { try { notif = require('expo-notifications') as NotificationsLib; } catch { notif = null; } }
  return notif;
}

let activityId: string | null = null;
let channelLabel = '';
const big = createSessionLive('lauf', 'anyvo://zughund/run', () => channelLabel);

/** Daten für die grosse Anzeige (fertig formatiert). */
export interface LiveStatusRich { sessionKey: string; content: SessionActivityContent }
let androidShown = false;
let channelReady = false;
let lastSentAt = 0;
let lastText = '';

async function canNotify(n: NotificationsLib): Promise<boolean> {
  try { const p = await n.getPermissionsAsync(); return !!(p.granted || p.status === 'granted'); } catch { return false; }
}

async function showAndroid(text: LiveStatusText, channelName: string): Promise<void> {
  const n = notifications();
  if (!n || !(await canNotify(n))) return;
  if (!channelReady) {
    await n.setNotificationChannelAsync(ZUGHUND_LIVE_CHANNEL_ID, {
      name: channelName, importance: n.AndroidImportance.LOW, enableVibrate: false, showBadge: false, sound: null,
    });
    channelReady = true;
  }
  await n.scheduleNotificationAsync({
    identifier: ZUGHUND_LIVE_NOTIFICATION_ID,
    content: { title: text.title, body: text.subtitle, sticky: true, autoDismiss: false, sound: false, priority: n.AndroidNotificationPriority.LOW },
    trigger: { channelId: ZUGHUND_LIVE_CHANNEL_ID },
  });
  androidShown = true;
}

/** Beim Laufstart (oder Fortsetzen) aufrufen. Idempotent. */
export async function startLiveStatus(text: LiveStatusText, channelName: string, rich?: LiveStatusRich): Promise<void> {
  lastSentAt = Date.now();
  lastText = `${text.title}|${text.subtitle}`;
  channelLabel = channelName;
  if (rich && big.start(rich.sessionKey, rich.content)) return;
  try {
    const lib = liveActivity();
    if (lib) {
      if (activityId) return;
      const id = lib.startActivity(text, {
        backgroundColor: '#0F1115', titleColor: '#FFFFFF', subtitleColor: '#00FFCC',
        progressViewTint: '#00FFCC', progressViewLabelColor: '#FFFFFF', timerType: 'digital',
      });
      activityId = id ?? null;
      return;
    }
    await showAndroid(text, channelName);
  } catch (e) { console.warn('[zughund-live] start', e); }
}

/** Werte aktualisieren; gedrosselt, unveränderter Text wird nicht erneut gesendet. */
export async function updateLiveStatus(text: LiveStatusText, channelName: string, force = false, rich?: LiveStatusRich): Promise<void> {
  if (big.isActive()) { if (rich) big.update(rich.content, force); return; }
  const key = `${text.title}|${text.subtitle}`;
  const now = Date.now();
  if (!force && (key === lastText || now - lastSentAt < LIVE_STATUS_MIN_INTERVAL_MS)) return;
  lastSentAt = now;
  lastText = key;
  try {
    const lib = liveActivity();
    if (lib) { if (activityId) lib.updateActivity(activityId, text); return; }
    if (androidShown) await showAndroid(text, channelName);
  } catch (e) { console.warn('[zughund-live] update', e); }
}

/** Beim Beenden oder Verwerfen. Idempotent, wirft nie. */
export async function stopLiveStatus(finalText?: LiveStatusText): Promise<void> {
  big.stop();
  try {
    const lib = liveActivity();
    if (lib && activityId) lib.stopActivity(activityId, finalText ?? { title: lastText.split('|')[0] ?? '' });
  } catch (e) { console.warn('[zughund-live] stop', e); }
  activityId = null;
  try {
    const n = notifications();
    if (n && androidShown) await n.dismissNotificationAsync(ZUGHUND_LIVE_NOTIFICATION_ID);
  } catch { /* best-effort */ }
  androidShown = false;
  lastText = '';
  lastSentAt = 0;
}

/** Inhalt der grossen Anzeige (rein, getestet). Balken = Fortschritt im laufenden Kilometer. */
export function zughundLiveContent(v: {
  title: string; distanceM: number; elapsedS: number; paused: boolean; comma: boolean; side: string;
  pausedLabel: string; kmRunningLabel: (n: number) => string;
  /** Apple Watch: Beschriftung der Uhr-Taste (Doppeltippen = Pause bzw. Weiter). Ohne → keine Taste. */
  watchLabels?: { pause: string; resume: string };
}): SessionActivityContent {
  const m = Math.max(0, Number.isFinite(v.distanceM) ? v.distanceM : 0);
  const km = (m / 1000).toFixed(2);
  const value = v.comma ? km.replace('.', ',') : km;
  const current = Math.floor(m / 1000) + 1;
  return {
    title: v.title, value, unit: 'km', side: v.side, detail: v.kmRunningLabel(current), chip: `${value} km`,
    elapsedS: v.elapsedS, elapsedText: formatElapsed(v.elapsedS), paused: v.paused, pausedLabel: v.pausedLabel,
    progress: (m % 1000) / 1000, progressStart: v.kmRunningLabel(current), progressEnd: `${current} km`, points: [],
    ...(v.watchLabels
      ? { watchAction: v.paused ? 'resume' as const : 'pause' as const, watchActionLabel: v.paused ? v.watchLabels.resume : v.watchLabels.pause }
      : {}),
  };
}
