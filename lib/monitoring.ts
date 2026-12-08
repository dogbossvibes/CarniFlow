import * as Sentry from '@sentry/react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import { createRateLimiter, scrubBreadcrumb, scrubEvent, scrubValue } from '@/lib/monitoringScrub';

// Crash-/Error-Reporting. Doppelt abgesichert:
//  1) Ohne EXPO_PUBLIC_SENTRY_DSN ist alles ein No-op (kein Datenversand).
//  2) Der Nutzer kann Absturzberichte im Profil deaktivieren (Opt-out). Die
//     Präferenz wird lokal gespeichert; standardmässig sind Berichte aktiv.
// Jeder Bericht läuft vor dem Senden durch den Datenschutz-Filter
// (lib/monitoringScrub.ts). Update-ID, Kanal und Runtime ergänzt das SDK selbst
// (Expo-Kontext); hier kommt nur der Release-Commit des OTA-Wrappers dazu.
const DSN = process.env.EXPO_PUBLIC_SENTRY_DSN;
const RELEASE_COMMIT = process.env.EXPO_PUBLIC_RELEASE_GIT_COMMIT;
const PREF_KEY = 'crash_reporting_enabled';
let initialized = false;
// Sofort wirksames Opt-out im Speicher: greift auch für bereits erfasste,
// noch nicht gesendete Ereignisse, bevor Sentry.close() fertig ist.
let optedOut = false;

// Behandelte Fehler je Bereich höchstens alle 10 Minuten melden (spart Kontingent,
// verhindert Berichtsfluten z. B. bei wackligem Netz).
const allowHandled = createRateLimiter(10 * 60 * 1000);

// Lokale Nutzer-Präferenz (Default: an). 'false' = ausdrücklich deaktiviert.
export async function isCrashReportingEnabled(): Promise<boolean> {
  try { return (await AsyncStorage.getItem(PREF_KEY)) !== 'false'; }
  catch { return true; }
}

// Initialisiert Sentry, sofern DSN vorhanden UND vom Nutzer nicht deaktiviert.
export async function initMonitoring(): Promise<void> {
  // Browser-Version: keine Fehlerberichte. Dort gibt es keinen Schalter zum Abschalten, und die
  // Datenschutzerklärung beschreibt Sentry nur für die App.
  if (Platform.OS === 'web') return;
  if (initialized || !DSN) return;
  if (!(await isCrashReportingEnabled())) { optedOut = true; return; }
  if (optedOut || initialized) return;   // während des Lesens deaktiviert oder parallel gestartet
  try {
    Sentry.init({
      dsn:                           DSN,
      tracesSampleRate:              0,       // nur Crashes/Errors, kein Performance-Tracing
      enabled:                       true,
      sendDefaultPii:                false,   // keine IP, keine Gerätenamen, keine Nutzerkennung
      attachScreenshot:              false,   // Bildschirminhalt nie mitsenden
      attachViewHierarchy:           false,
      reportAccessibilityIdentifier: false,
      enableLogs:                    false,   // keine Konsolenausgaben als Logs
      maxBreadcrumbs:                50,
      initialScope: RELEASE_COMMIT ? { tags: { 'anyvo.commit': RELEASE_COMMIT.slice(0, 12) } } : undefined,
      beforeBreadcrumb: (crumb) => scrubBreadcrumb(crumb),
      beforeSend: (event) => (optedOut ? null : scrubEvent(event)),
    });
    initialized = true;
  } catch {
    // Monitoring darf den App-Start nie verhindern.
  }
}

// Stoppt das Reporting zur Laufzeit (beim Deaktivieren durch den Nutzer).
async function disableMonitoring(): Promise<void> {
  if (!initialized) return;
  try { await Sentry.close(); } catch { /* best-effort */ }
  initialized = false;
}

// Setzt die Präferenz und schaltet Reporting sofort ein/aus.
export async function setCrashReportingEnabled(enabled: boolean): Promise<void> {
  optedOut = !enabled;   // vor jedem await: ab sofort nichts mehr senden
  try { await AsyncStorage.setItem(PREF_KEY, enabled ? 'true' : 'false'); } catch { /* egal */ }
  if (enabled) await initMonitoring();
  else         await disableMonitoring();
}

export interface CaptureExtra extends Record<string, unknown> {
  /** Bereich, z. B. 'sync' oder 'track-local-save'. Wird als Tag gesetzt und begrenzt Wiederholungen. */
  scope?: string;
}

/**
 * Meldet einen Fehler. Mit `scope` gilt er als behandelter Fehler (App läuft weiter)
 * und wird pro Bereich höchstens alle 10 Minuten gesendet. Wirft nie.
 */
export function captureError(error: unknown, extra?: CaptureExtra) {
  try {
    if (initialized && !optedOut) {
      const scope = typeof extra?.scope === 'string' ? extra.scope : undefined;
      if (scope && !allowHandled(scope)) return;
      Sentry.withScope((s) => {
        if (scope) s.setTag('anyvo.scope', scope);
        if (extra) s.setExtras(scrubValue(extra) as Record<string, unknown>);
        Sentry.captureException(error);
      });
    } else if (__DEV__) {
      // Ohne DSN/deaktiviert: lokal sichtbar machen.
      console.error('[monitoring]', error, extra ?? '');
    }
  } catch {
    // Melden darf nie selbst einen Fehler auslösen.
  }
}
