// Datenschutz-Filter für Absturz-/Fehlerberichte (Sentry). Rein, ohne SDK-Import,
// damit er ohne Gerät testbar ist. Grundsatz: lieber zu viel entfernen als zu wenig.
// Entfernt werden Personen- und Ortsbezug (E-Mail, Zugangsschlüssel, Kennungen,
// Koordinaten, lange Nummern wie Chip- oder Telefonnummern, URL-Parameter) aus
// Meldungstexten, Zusatzdaten und Brotkrumen. Stacktraces (Dateien, Zeilen,
// Funktionsnamen) bleiben unverändert, weil sie keinen Nutzerinhalt tragen.

type Json = unknown;

const EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
const JWT = /\beyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}/g;
const BEARER = /\b(Bearer|apikey)[\s:=]+[A-Za-z0-9._~+/-]{8,}=*/gi;
const UUID = /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi;
// Koordinaten u. ä.: Dezimalzahl mit mindestens 4 Nachkommastellen.
const PRECISE_DECIMAL = /-?\b\d{1,3}\.\d{4,}\b/g;
// Chip-, Telefon-, Konto- oder ähnliche Nummern (mind. 7 Ziffern, auch mit Leerzeichen/+).
const LONG_NUMBER = /\+?\d(?:[\s-]?\d){6,}/g;
// Query-String und Fragment an URLs (Supabase-Filter enthalten Werte wie ?email=eq.…).
const URL_QUERY = /(\bhttps?:\/\/[^\s?#"']+)[?#][^\s"']*/gi;

export function scrubText(input: string): string {
  return input
    .replace(URL_QUERY, '$1')
    .replace(JWT, '[token]')
    .replace(BEARER, '$1 [token]')
    .replace(EMAIL, '[email]')
    .replace(UUID, '[id]')
    .replace(PRECISE_DECIMAL, '[zahl]')
    .replace(LONG_NUMBER, '[nummer]');
}

/** Wendet scrubText rekursiv auf alle Strings an (Tiefe begrenzt, Zyklen-sicher). */
export function scrubValue(value: Json, depth = 0, seen: WeakSet<object> = new WeakSet()): Json {
  if (typeof value === 'string') return scrubText(value);
  if (value === null || typeof value !== 'object') return value;
  if (depth > 6 || seen.has(value as object)) return '[gekürzt]';
  seen.add(value as object);
  if (Array.isArray(value)) return value.map(v => scrubValue(v, depth + 1, seen));
  const out: Record<string, Json> = {};
  for (const [k, v] of Object.entries(value as Record<string, Json>)) out[k] = scrubValue(v, depth + 1, seen);
  return out;
}

// Brotkrumen-Kategorien, die Nutzerinhalt tragen können und deshalb nie gesendet
// werden: Konsolenausgaben (Logs enthalten teils Daten) und Berührungen (enthalten
// Beschriftungen der angetippten Elemente, z. B. Hundenamen).
const DROPPED_BREADCRUMB_CATEGORIES = new Set(['console', 'touch', 'ui.click', 'ui.input']);

interface BreadcrumbLike { category?: string; message?: string; data?: Record<string, Json>; [k: string]: Json }

export function scrubBreadcrumb<B extends object>(crumb: B): B | null {
  const next: BreadcrumbLike = { ...(crumb as BreadcrumbLike) };
  if (next.category && DROPPED_BREADCRUMB_CATEGORIES.has(next.category)) return null;
  if (typeof next.message === 'string') next.message = scrubText(next.message);
  if (next.data) next.data = scrubValue(next.data) as Record<string, Json>;
  return next as B;
}

interface ExceptionLike { value?: string; [k: string]: Json }
interface EventLike {
  message?: string;
  user?: Json;
  request?: { url?: string; cookies?: Json; headers?: Json; data?: Json; query_string?: Json; [k: string]: Json };
  exception?: { values?: ExceptionLike[] };
  extra?: Record<string, Json>;
  breadcrumbs?: BreadcrumbLike[];
  logentry?: { message?: string; formatted?: string; params?: Json[] };
  [k: string]: Json;
}

/** Bereinigt ein Sentry-Ereignis vor dem Senden. Gibt eine Kopie zurück. */
export function scrubEvent<E extends object>(event: E): E {
  const next: EventLike = { ...(event as EventLike) };
  // Keine Personenzuordnung: weder Konto-ID noch E-Mail noch IP.
  delete next.user;
  if (typeof next.message === 'string') next.message = scrubText(next.message);
  if (next.logentry) {
    next.logentry = {
      ...next.logentry,
      message:   typeof next.logentry.message === 'string' ? scrubText(next.logentry.message) : next.logentry.message,
      formatted: typeof next.logentry.formatted === 'string' ? scrubText(next.logentry.formatted) : next.logentry.formatted,
      params:    next.logentry.params ? (scrubValue(next.logentry.params) as Json[]) : next.logentry.params,
    };
  }
  if (next.request) {
    const { cookies: _c, headers: _h, data: _d, query_string: _q, ...rest } = next.request;
    next.request = { ...rest, url: typeof rest.url === 'string' ? scrubText(rest.url) : rest.url };
  }
  if (next.exception?.values) {
    next.exception = {
      ...next.exception,
      values: next.exception.values.map(v => (typeof v.value === 'string' ? { ...v, value: scrubText(v.value) } : v)),
    };
  }
  if (next.extra) next.extra = scrubValue(next.extra) as Record<string, Json>;
  if (next.breadcrumbs) {
    next.breadcrumbs = next.breadcrumbs
      .map(b => scrubBreadcrumb(b))
      .filter((b): b is BreadcrumbLike => b !== null);
  }
  return next as E;
}

/**
 * Begrenzt behandelte Fehler pro Bereich (z. B. Sync offline), damit ein einzelnes
 * Gerät nicht tausende gleiche Berichte sendet. true = jetzt senden.
 */
export function createRateLimiter(windowMs: number, now: () => number = Date.now) {
  const last = new Map<string, number>();
  return (key: string): boolean => {
    const t = now();
    const prev = last.get(key);
    if (prev !== undefined && t - prev < windowMs) return false;
    last.set(key, t);
    return true;
  };
}
