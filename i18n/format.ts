import type { AppLocale } from './config';
import { getLocale } from './index';

// ── Zentrale Intl-Formatter (Datum, Zeit, Zahl, Distanz) ──
// Locale-Mapping auf BCP-47: de → de-CH, gsw → de-CH, fr → fr-CH, it → it-CH, en → en-GB.
// Noch NICHT flächendeckend eingesetzt — nur bereitgestellt (Phase 1).

const INTL_LOCALE: Record<AppLocale, string> = {
  de:  'de-CH',
  gsw: 'de-CH',
  fr:  'fr-CH',
  it:  'it-CH',
  en:  'en-GB',
};

function intl(locale?: AppLocale): string {
  return INTL_LOCALE[locale ?? getLocale()];
}

export function formatDate(
  d: Date,
  opts: Intl.DateTimeFormatOptions = { day: '2-digit', month: '2-digit', year: 'numeric' },
  locale?: AppLocale,
): string {
  return new Intl.DateTimeFormat(intl(locale), opts).format(d);
}

// Kalendertag aus der DB (`YYYY-MM-DD`, z. B. session_date) lokal anzeigen.
// Bewusst ohne `new Date(iso)`: das wäre UTC-Mitternacht und könnte je nach
// Zeitzone auf den Vortag rutschen. Unbekannte Formate bleiben unverändert.
export function formatIsoDay(iso: string | null | undefined, locale?: AppLocale): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso ?? '');
  if (!m) return iso ?? '';
  return formatDate(new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])), undefined, locale);
}

export function formatTime(
  d: Date,
  opts: Intl.DateTimeFormatOptions = { hour: '2-digit', minute: '2-digit' },
  locale?: AppLocale,
): string {
  return new Intl.DateTimeFormat(intl(locale), opts).format(d);
}

export function formatNumber(
  n: number,
  opts: Intl.NumberFormatOptions = {},
  locale?: AppLocale,
): string {
  return new Intl.NumberFormat(intl(locale), opts).format(n);
}

// Distanz: < 1000 m → „x m", sonst „x.x km" (locale-korrektes Dezimaltrennzeichen).
export function formatDistance(meters: number, locale?: AppLocale): string {
  if (!isFinite(meters)) meters = 0;
  if (meters < 1000) {
    return `${formatNumber(Math.round(meters), {}, locale)} m`;
  }
  return `${formatNumber(meters / 1000, { minimumFractionDigits: 1, maximumFractionDigits: 1 }, locale)} km`;
}

export function formatWeightKg(kg: number, locale?: AppLocale): string {
  return `${formatNumber(kg, { maximumFractionDigits: 1 }, locale)} kg`;
}
