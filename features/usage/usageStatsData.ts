// Auswertung der Seite «Zahlen»: Antwort von usage_stats() prüfen und für die Anzeige
// aufbereiten. Rein, ohne Netz (testbar).

export interface UsageFunnel {
  base: number;
  dog_1d: number | null;
  dog_7d: number | null;
  training_7d: number | null;
  subscription: number | null;
  median_days_to_training: number | null;
}
export interface UsageCohort { week: string; size: number; w1: number | null; w4: number | null; w12: number | null }
export interface UsageEventCount { event: string; detail: string | null; count: number }
export interface UsageStats {
  weeks: number;
  since: string;
  minGroup: number;
  newAccounts: number;
  activeLastWeek: number;
  accountsTotal: number;
  withSubscription: number;
  funnel: UsageFunnel | null;
  cohorts: UsageCohort[];
  events: UsageEventCount[];
}

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v)) ? Number(v) : null);
const int = (v: unknown): number => num(v) ?? 0;

export function parseUsageStats(data: unknown): UsageStats {
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('USAGE_STATS_INVALID');
  const r = data as Record<string, unknown>;
  const f = r.funnel && typeof r.funnel === 'object' ? r.funnel as Record<string, unknown> : null;
  return {
    weeks: int(r.weeks),
    since: String(r.since ?? ''),
    minGroup: int(r.min_group) || 5,
    newAccounts: int(r.new_accounts),
    activeLastWeek: int(r.active_last_week),
    accountsTotal: int(r.accounts_total),
    withSubscription: int(r.with_subscription),
    funnel: f ? {
      base: int(f.base),
      dog_1d: num(f.dog_1d),
      dog_7d: num(f.dog_7d),
      training_7d: num(f.training_7d),
      subscription: num(f.subscription),
      median_days_to_training: num(f.median_days_to_training),
    } : null,
    cohorts: Array.isArray(r.cohorts) ? r.cohorts.map(c => {
      const o = (c ?? {}) as Record<string, unknown>;
      return { week: String(o.week ?? ''), size: int(o.size), w1: num(o.w1), w4: num(o.w4), w12: num(o.w12) };
    }) : [],
    events: Array.isArray(r.events) ? r.events.map(e => {
      const o = (e ?? {}) as Record<string, unknown>;
      return { event: String(o.event ?? ''), detail: typeof o.detail === 'string' ? o.detail : null, count: int(o.count) };
    }) : [],
  };
}

/** Anteil der Konten mit Abo, gerundet; null ohne Konten. */
export function subscriptionShare(s: UsageStats): number | null {
  return s.accountsTotal > 0 ? Math.round((100 * s.withSubscription) / s.accountsTotal) : null;
}

/** Ereignisse eines Typs nach Kennwort, grösste zuerst. */
export function eventsBy(s: UsageStats, event: string): { detail: string; count: number }[] {
  return s.events
    .filter(e => e.event === event)
    .map(e => ({ detail: e.detail ?? '', count: e.count }))
    .sort((a, b) => b.count - a.count);
}

export function eventTotal(s: UsageStats, event: string): number {
  return s.events.filter(e => e.event === event).reduce((n, e) => n + e.count, 0);
}

/** Kalenderwoche (ISO 8601) eines Datums JJJJ-MM-TT. */
export function isoWeek(day: string): number {
  const d = new Date(`${day}T12:00:00Z`);
  if (Number.isNaN(d.getTime())) return 0;
  const t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const dow = t.getUTCDay() || 7;
  t.setUTCDate(t.getUTCDate() + 4 - dow);
  const yearStart = new Date(Date.UTC(t.getUTCFullYear(), 0, 1));
  return Math.ceil(((t.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
}
