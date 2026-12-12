// Ablaufanzeige im Bereich «Geteilt» (Variante A, 12.12.2026).
// Farbig wird nur, was heute oder morgen endet; alles andere bleibt neutral.

export type ExpiryBadge =
  | { kind: 'today' }
  | { kind: 'tomorrow' }
  | { kind: 'days'; count: number }
  | { kind: 'date'; date: Date };

/** Ganze Kalendertage zwischen heute und dem Datum (Ortszeit des Geräts). */
export function calendarDaysUntil(iso: string, now = new Date()): number {
  const end = new Date(iso);
  const a = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const b = new Date(end.getFullYear(), end.getMonth(), end.getDate()).getTime();
  return Math.round((b - a) / 86_400_000);
}

/** Bis 30 Tage «noch n Tage», danach das Datum; ohne Enddatum nichts. */
export function expiryBadge(expiresAt: string | null | undefined, now = new Date()): ExpiryBadge | null {
  if (!expiresAt || Number.isNaN(Date.parse(expiresAt))) return null;
  const days = calendarDaysUntil(expiresAt, now);
  if (days <= 0) return { kind: 'today' };
  if (days === 1) return { kind: 'tomorrow' };
  if (days <= 30) return { kind: 'days', count: days };
  return { kind: 'date', date: new Date(expiresAt) };
}

export function isUrgent(badge: ExpiryBadge | null): boolean {
  return badge?.kind === 'today' || badge?.kind === 'tomorrow';
}

/** Frühestes Enddatum aus mehreren Freigaben (ohne Enddatum zählt nicht). */
export function earliestExpiry(values: (string | null | undefined)[]): string | null {
  let best: string | null = null;
  for (const value of values) {
    if (!value || Number.isNaN(Date.parse(value))) continue;
    if (!best || Date.parse(value) < Date.parse(best)) best = value;
  }
  return best;
}
