import { readFileSync } from 'fs';

const sql = readFileSync('supabase/migrations/20261226120000_usage_stats.sql', 'utf8');
const tableBody = sql.match(/create table if not exists public\.usage_events \(([\s\S]*?)\n\);/)?.[1] ?? '';

describe('Nutzungsmessung: anonyme Ereignisse und Zahlen nur für das Team', () => {
  it('ist rein additiv: nur neue Tabellen und Funktionen', () => {
    expect(sql).not.toMatch(/\b(drop table|truncate|alter table public\.(profiles|dogs|subscriptions|training_sessions|training_units))\b/i);
    expect(sql).not.toMatch(/\bupdate public\./i);
    // Einzige Löschung: alte Rohereignisse nach 13 Monaten.
    expect(sql.match(/delete from public\.[a-z_]+/gi)).toEqual(['delete from public.usage_events']);
  });

  it('speichert kein Konto, kein Gerät, keine Uhrzeit', () => {
    expect(tableBody).toContain("platform");
    expect(tableBody).not.toMatch(/\b(user_id|owner_id|device\w*|session\w*|created_at|timestamptz|ip|lat|lng|location)\b/i);
    expect(sql).not.toMatch(/insert into public\.usage_events[^;]*auth\.uid/i);
  });

  it('nimmt nur feste Ereignisse und kurze Kennwörter an', () => {
    expect(sql).toMatch(/event in \(\s*'app_opened', 'onboarding_step', 'onboarding_done', 'area_opened',\s*'paywall_viewed', 'purchase_cancelled', 'feature_used'\)/);
    expect(sql).toContain("detail ~ '^[a-z0-9_]{1,32}$'");
    expect(sql).toMatch(/where n <= 50/);
  });

  it('Tabellen sind gesperrt, Zahlen nur für app_admins', () => {
    for (const t of ['app_admins', 'usage_events']) {
      expect(sql).toContain(`alter table public.${t} enable row level security`);
      expect(sql).toContain(`revoke all on public.${t} from anon, authenticated`);
    }
    expect(sql).toMatch(/if not public\.usage_stats_access\(\) then\s+raise exception 'NOT_ALLOWED'/);
    expect(sql).toContain('revoke all on function public.usage_stats(integer) from public, anon');
  });

  it('blendet Gruppen unter 5 aus', () => {
    expect(sql).toMatch(/v_min\s+constant integer := 5/);
    expect(sql).toMatch(/where n >= v_min/);
  });
});
