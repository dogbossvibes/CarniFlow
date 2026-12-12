import { eventTotal, eventsBy, isoWeek, parseUsageStats, subscriptionShare } from '../usageStatsData';

const raw = {
  weeks: 12, since: '2026-09-19', min_group: 5, new_accounts: 8, active_last_week: 3,
  accounts_total: 40, with_subscription: 6,
  funnel: { base: 8, dog_1d: 75, dog_7d: 75, training_7d: 50, subscription: 25, median_days_to_training: 2.0 },
  cohorts: [{ week: '2026-11-23', size: 8, w1: null, w4: null, w12: null }],
  events: [
    { event: 'app_opened', detail: null, count: 51 },
    { event: 'area_opened', detail: 'dogs', count: 7 },
    { event: 'area_opened', detail: 'training', count: 12 },
  ],
};

describe('Zahlen: Auswertung der Server-Antwort', () => {
  it('liest alle Werte', () => {
    const s = parseUsageStats(raw);
    expect(s.newAccounts).toBe(8);
    expect(s.funnel?.training_7d).toBe(50);
    expect(s.cohorts[0]).toEqual({ week: '2026-11-23', size: 8, w1: null, w4: null, w12: null });
    expect(subscriptionShare(s)).toBe(15);
    expect(eventTotal(s, 'app_opened')).toBe(51);
    expect(eventsBy(s, 'area_opened').map(e => e.detail)).toEqual(['training', 'dogs']);
  });

  it('kleine Gruppe: Funnel fehlt, kein Absturz', () => {
    const s = parseUsageStats({ ...raw, funnel: null, cohorts: [], events: [] });
    expect(s.funnel).toBeNull();
    expect(subscriptionShare({ ...s, accountsTotal: 0 })).toBeNull();
  });

  it('lehnt ungültige Antworten ab', () => {
    expect(() => parseUsageStats(null)).toThrow('USAGE_STATS_INVALID');
    expect(() => parseUsageStats([])).toThrow('USAGE_STATS_INVALID');
  });

  it('Kalenderwoche nach ISO', () => {
    expect(isoWeek('2026-12-07')).toBe(50);
    expect(isoWeek('2026-01-01')).toBe(1);
    expect(isoWeek('2027-01-01')).toBe(53);
  });
});
