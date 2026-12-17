import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Application from 'expo-application';
import { AppState, Platform } from 'react-native';
import { getLocale } from '@/i18n';

// Nutzungsstatistik (Stufe 2): wenige anonyme Ereignisse, nur mit Einwilligung.
//
//  - Gesendet wird erst, wenn die Person «Ja» gesagt hat (Einführung, Karte auf
//    «Start» oder Schalter im Profil). Ohne Antwort und bei «Nein» verlässt nichts
//    das Gerät.
//  - Ein Ereignis enthält nur: Name aus fester Liste, optional ein Kennwort aus
//    fester Liste, iOS/Android, App-Version, Sprache und den Tag. Kein Konto, keine
//    Geräte-ID, keine Uhrzeit, keine Inhalte, kein Standort.
//  - Gesendet wird ohne Anmeldung (nur der öffentliche App-Schlüssel), damit ein
//    Ereignis auch in Server-Protokollen nie mit einem Konto verknüpft ist.
//  - Browser-Version: nichts (dort gibt es keinen Schalter).

export type UsageEvent =
  | 'app_opened' | 'onboarding_step' | 'onboarding_done' | 'area_opened'
  | 'paywall_viewed' | 'purchase_cancelled' | 'feature_used';

/** Tabs, die als Bereich gezählt werden (Routenname = Kennwort). */
export const USAGE_AREAS = ['home', 'dogs', 'training', 'analytics', 'connect', 'profile', 'clients', 'activity'] as const;
/** Funktionen, deren Nutzung gezählt wird. Neue Werte hier und in der Datenschutzerklärung ergänzen. */
export const USAGE_FEATURES = ['track_lay', 'track_search', 'partner_copy', 'partner_shop', 'partner_product', 'offer_code'] as const;

export type UsageConsent = 'yes' | 'no' | null;

const CONSENT_KEY = 'usage_stats_consent';
const QUEUE_KEY   = 'usage_stats_queue';
const SEEN_KEY    = 'usage_stats_seen';
const MAX_QUEUE   = 200;
const BATCH       = 50;
const DETAIL_RE   = /^[a-z0-9_]{1,32}$/;
const VERSION_RE  = /^[0-9]{1,3}(\.[0-9]{1,3}){0,3}$/;

export interface UsageItem {
  event: UsageEvent;
  detail?: string;
  platform: 'ios' | 'android';
  app_version?: string;
  locale?: string;
  day: string;
}

const enabledPlatform = () => Platform.OS === 'ios' || Platform.OS === 'android';

let consentCache: UsageConsent | undefined;
// Ereignisse der Einführung vor der Antwort: nur im Arbeitsspeicher, werden bei
// «Nein», ohne Antwort oder beim Schliessen der App verworfen.
let pendingBeforeConsent: UsageItem[] = [];
let flushTimer: ReturnType<typeof setTimeout> | null = null;
let flushing = false;
const listeners = new Set<(c: UsageConsent) => void>();

export function localDay(d: Date = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function appVersion(): string | undefined {
  const v = Application.nativeApplicationVersion ?? undefined;
  return v && VERSION_RE.test(v) ? v : undefined;
}

/** Baut ein Ereignis; gibt null zurück, wenn das Kennwort nicht erlaubt ist. */
export function buildUsageItem(event: UsageEvent, detail?: string, now: Date = new Date()): UsageItem | null {
  if (!enabledPlatform()) return null;
  if (detail !== undefined && !DETAIL_RE.test(detail)) return null;
  if (event === 'area_opened' && !(USAGE_AREAS as readonly string[]).includes(detail ?? '')) return null;
  if (event === 'feature_used' && !(USAGE_FEATURES as readonly string[]).includes(detail ?? '')) return null;
  return {
    event,
    ...(detail ? { detail } : {}),
    platform: Platform.OS as 'ios' | 'android',
    app_version: appVersion(),
    locale: getLocale(),
    day: localDay(now),
  };
}

export async function getUsageConsent(): Promise<UsageConsent> {
  if (consentCache !== undefined) return consentCache;
  try {
    const v = await AsyncStorage.getItem(CONSENT_KEY);
    consentCache = v === 'yes' || v === 'no' ? v : null;
  } catch {
    consentCache = null;
  }
  return consentCache;
}

export function onUsageConsentChange(fn: (c: UsageConsent) => void): () => void {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}

async function readQueue(): Promise<UsageItem[]> {
  try {
    const raw = await AsyncStorage.getItem(QUEUE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

async function writeQueue(items: UsageItem[]): Promise<void> {
  try {
    if (items.length === 0) await AsyncStorage.removeItem(QUEUE_KEY);
    else await AsyncStorage.setItem(QUEUE_KEY, JSON.stringify(items.slice(-MAX_QUEUE)));
  } catch { /* Statistik darf nie stören */ }
}

/** Ja/Nein speichern. Bei «Nein» wird alles Gesammelte sofort verworfen. */
export async function setUsageConsent(yes: boolean): Promise<void> {
  consentCache = yes ? 'yes' : 'no';
  const early = pendingBeforeConsent;
  pendingBeforeConsent = [];
  try { await AsyncStorage.setItem(CONSENT_KEY, consentCache); } catch { /* egal */ }
  if (yes) {
    if (early.length) await writeQueue([...(await readQueue()), ...early]);
    scheduleFlush(0);
  } else {
    if (flushTimer) { clearTimeout(flushTimer); flushTimer = null; }
    await writeQueue([]);
    try { await AsyncStorage.removeItem(SEEN_KEY); } catch { /* egal */ }
  }
  listeners.forEach(fn => fn(consentCache ?? null));
}

/** Höchstens einmal pro Tag (z. B. App geöffnet, Bereich geöffnet). */
async function firstToday(key: string, day: string): Promise<boolean> {
  try {
    const raw = await AsyncStorage.getItem(SEEN_KEY);
    const seen = raw ? JSON.parse(raw) as { day?: string; keys?: string[] } : {};
    const keys = seen.day === day && Array.isArray(seen.keys) ? seen.keys : [];
    if (keys.includes(key)) return false;
    await AsyncStorage.setItem(SEEN_KEY, JSON.stringify({ day, keys: [...keys, key] }));
    return true;
  } catch {
    return false;
  }
}

/**
 * Zählt ein Ereignis. Ohne Einwilligung passiert nichts; einzig Ereignisse der
 * Einführung warten im Arbeitsspeicher auf die Antwort in Schritt 3.
 */
export async function trackUsage(event: UsageEvent, detail?: string, opts: { oncePerDay?: boolean } = {}): Promise<void> {
  try {
    const item = buildUsageItem(event, detail);
    if (!item) return;
    const consent = await getUsageConsent();
    if (consent === 'no') return;
    if (consent === null) {
      if ((event === 'onboarding_step' || event === 'onboarding_done') && pendingBeforeConsent.length < 10) {
        pendingBeforeConsent.push(item);
      }
      return;
    }
    if (opts.oncePerDay && !(await firstToday(`${event}:${detail ?? ''}`, item.day))) return;
    if (consentCache !== 'yes') return;   // während des Wartens abgeschaltet
    await writeQueue([...(await readQueue()), item]);
    scheduleFlush(5000);
  } catch { /* Statistik darf nie stören */ }
}

/** Nur für die Einführung: Antwort ausgelassen → wie «Nein», Gesammeltes verwerfen. */
export function discardPendingUsage(): void {
  pendingBeforeConsent = [];
}

function scheduleFlush(ms: number) {
  if (flushTimer) clearTimeout(flushTimer);
  flushTimer = setTimeout(() => { flushTimer = null; void flushUsage(); }, ms);
}

/** Sendet gesammelte Ereignisse (je 50). Bei Fehlern bleiben sie für später liegen. */
export async function flushUsage(fetchImpl: typeof fetch = fetch): Promise<void> {
  if (flushing || !enabledPlatform()) return;
  // Dieselben Werte, die lib/supabase.ts prüft; hier direkt gelesen, damit dieses Modul den
  // Supabase-Client nicht lädt (es wird auch aus Kauf- und Fährtenbildschirmen importiert).
  const url = process.env.EXPO_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey) return;
  if ((await getUsageConsent()) !== 'yes') return;
  flushing = true;
  try {
    let queue = await readQueue();
    while (queue.length > 0) {
      const batch = queue.slice(0, BATCH);
      const res = await fetchImpl(`${url}/rest/v1/rpc/log_usage_events`, {
        method: 'POST',
        headers: {
          apikey: anonKey,
          Authorization: `Bearer ${anonKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ p_events: batch }),
      });
      if (!res.ok) break;
      if (consentCache !== 'yes') { await writeQueue([]); break; }
      queue = (await readQueue()).slice(batch.length);
      await writeQueue(queue);
    }
  } catch {
    /* offline: später erneut */
  } finally {
    flushing = false;
  }
}

let started = false;
/** Einmal beim App-Start: «App geöffnet» (1× pro Tag) und Senden beim Wechsel in den Hintergrund. */
export function startUsageStats(): void {
  if (started || !enabledPlatform()) return;
  started = true;
  void trackUsage('app_opened', undefined, { oncePerDay: true });
  AppState.addEventListener('change', state => {
    if (state === 'active') void trackUsage('app_opened', undefined, { oncePerDay: true });
    else if (state === 'background') void flushUsage();
  });
}

/** Nur für Tests. */
export function __resetUsageStatsForTests(): void {
  consentCache = undefined;
  pendingBeforeConsent = [];
  if (flushTimer) clearTimeout(flushTimer);
  flushTimer = null;
  flushing = false;
  started = false;
  listeners.clear();
}
