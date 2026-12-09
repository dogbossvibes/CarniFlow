import { Platform } from 'react-native';
import { createSessionLive, type SessionActivityContent } from '@/features/live-session/sessionLive';
import { trackLiveText } from './i18n';

// ──────────────────────────────────────────────────────────────────────────
// Live-Aktivität für die Absuche (iOS 16.2+): Sperrbildschirm und Dynamic
// Island, gleiche Vorlage wie beim Legen (expo-live-activity, Titel + Zeile).
//
// • Nur Anzeige und immer best-effort: Fehler ändern nichts an der Absuche.
// • Startet nie GPS, fragt keine Berechtigung an, speichert nichts.
// • Android und ältere iOS-Versionen: alles no-op. (Android hat während der
//   Absuche weiterhin die bestehende Benachrichtigung des Ortungsdienstes.)
// • Gedrosselt: Apple drosselt häufige Live-Activity-Updates.
// ──────────────────────────────────────────────────────────────────────────

// Ab dem nächsten nativen Build zuerst die grosse Anzeige (iOS eigene Live-Aktivität,
// Android 16 Live Update mit Chip); läuft sie, entfällt die einfache Vorlage.
const big = createSessionLive('suche', '', () => trackLiveText('bigChannel'));

export const SEARCH_ACTIVITY_MIN_INTERVAL_MS = 5_000;

export interface SearchActivityText { title: string; subtitle: string }

type LiveActivityLib = typeof import('expo-live-activity');
let lib: LiveActivityLib | null | undefined;
function getLib(): LiveActivityLib | null {
  if (Platform.OS !== 'ios') return null;
  if (lib === undefined) {
    // eslint-disable-next-line @typescript-eslint/no-require-imports -- natives Modul nur auf iOS und erst bei Bedarf laden
    try { lib = require('expo-live-activity') as LiveActivityLib; } catch { lib = null; }
  }
  return lib;
}

let activityId: string | null = null;
let lastSentAt = 0;
let lastKey = '';

/** Beim Start der Absuche (nach dem Ansatz). Idempotent. */
export function startSearchActivity(text: SearchActivityText, rich?: SessionActivityContent): void {
  if (big.isActive()) return;
  if (rich && big.start(`suche-${Date.now()}`, rich)) return;
  const la = getLib();
  if (!la || activityId) return;
  try {
    const id = la.startActivity(text, {
      backgroundColor: '#0F1115', titleColor: '#FFFFFF', subtitleColor: '#00FFCC',
      progressViewTint: '#00FFCC', progressViewLabelColor: '#FFFFFF', timerType: 'digital',
    });
    activityId = id ?? null;
    lastSentAt = Date.now();
    lastKey = `${text.title}|${text.subtitle}`;
  } catch (e) { console.warn('[searchActivity] start', e); }
}

/** Werte aktualisieren; gedrosselt, unveränderter Text wird nicht erneut gesendet. */
export function updateSearchActivity(text: SearchActivityText, now = Date.now(), rich?: SessionActivityContent): void {
  if (big.isActive()) { if (rich) big.update(rich, false, now); return; }
  const la = getLib();
  if (!la || !activityId) return;
  const key = `${text.title}|${text.subtitle}`;
  if (key === lastKey || now - lastSentAt < SEARCH_ACTIVITY_MIN_INTERVAL_MS) return;
  lastSentAt = now;
  lastKey = key;
  try { la.updateActivity(activityId, text); } catch (e) { console.warn('[searchActivity] update', e); }
}

/** Beim Beenden oder Verlassen der Absuche. Idempotent, wirft nie. */
export function stopSearchActivity(finalText?: SearchActivityText): void {
  big.stop();
  const la = getLib();
  if (la && activityId) {
    try { la.stopActivity(activityId, finalText ?? { title: lastKey.split('|')[0] ?? '' }); } catch (e) { console.warn('[searchActivity] stop', e); }
  }
  activityId = null;
  lastSentAt = 0;
  lastKey = '';
}
