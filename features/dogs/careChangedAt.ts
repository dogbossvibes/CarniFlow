import type { AppLocale, TranslationKey } from '@/i18n';
import { formatDate, formatTime } from '@/i18n/format';

type Translate = (key: TranslationKey, params?: Record<string, string | number>) => string;

/**
 * Zeitangabe für «auf einem anderen Gerät … geändert» aus updated_at der anderen
 * Fassung, in Ortszeit: am selben Tag nur die Uhrzeit, sonst mit Datum, in
 * einem anderen Jahr mit Jahr. Ohne gültigen Zeitstempel null (dann gilt der
 * bisherige Text ohne Zeit).
 */
export function formatCareChangedAt(iso: string | null | undefined, t: Translate, locale: AppLocale, now: Date = new Date()): string | null {
  if (typeof iso !== 'string') return null;
  const changed = new Date(iso);
  if (!Number.isFinite(changed.getTime())) return null;
  const time = formatTime(changed, { hour: '2-digit', minute: '2-digit' }, locale);
  const sameYear = changed.getFullYear() === now.getFullYear();
  if (sameYear && changed.getMonth() === now.getMonth() && changed.getDate() === now.getDate()) {
    return t('care.changedAtTime', { time });
  }
  const date = formatDate(changed, sameYear ? { day: '2-digit', month: '2-digit' } : { day: '2-digit', month: '2-digit', year: 'numeric' }, locale);
  return t('care.changedAtDate', { date, time });
}
