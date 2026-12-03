import { readFileSync } from 'fs';

// Statischer Vertrag: Speicherdauer für Meldungen (1 Monat Inhalt, 6 Monate Eintrag, Ausnahme «aufbewahren»).
const strip = (s: string) => s.replace(/--.*$/gm, '');
const sql = strip(readFileSync('supabase/migrations/20261206130000_community_report_retention.sql', 'utf8'));
const fn = (name: string) => {
  const i = sql.indexOf(`create or replace function public.${name}()`);
  return sql.slice(i, sql.indexOf('$function$;', sql.indexOf('as $function$', i) + 13));
};
const norm = (s: string) => s.replace(/\s+/g, ' ');

describe('Migration community_report_retention', () => {
  it('schreibt und löscht nur in community_reports', () => {
    expect([...sql.matchAll(/(?:update|delete\s+from|insert\s+into)\s+public\.(\w+)/gi)].map(m => m[1]))
      .toEqual(['community_reports', 'community_reports', 'community_reports']);
    expect(sql).not.toMatch(/\b(truncate|drop\s+table|drop\s+function|drop\s+column)\b/i);
  });

  it('Ausnahme «aufbewahren» ist standardmässig aus und schützt vor beiden Stufen', () => {
    expect(sql).toContain('add column if not exists keep boolean not null default false');
    const purge = fn('community_reports_purge');
    expect(purge.match(/where not keep/g)).toHaveLength(2);
  });

  it('offene Meldungen bleiben, Fristen zählen ab Abschluss', () => {
    const purge = norm(fn('community_reports_purge'));
    expect(purge.match(/status in \('resolved','dismissed'\)/g)).toHaveLength(2);
    expect(purge).toContain("resolved_at < now() - interval '1 month'");
    expect(purge).toContain("resolved_at < now() - interval '6 months'");
    expect(purge).not.toContain('created_at');
  });

  it('nach 1 Monat nur Inhalt leeren, Grund und Status bleiben', () => {
    const purge = norm(fn('community_reports_purge'));
    expect(purge).toContain("set context = '[]'::jsonb, note = null, chat_id = null, message_id = null");
    expect(purge).not.toMatch(/set[^;]*\b(reason|status|created_at)\s*=/);
  });

  it('bestehende abgeschlossene Meldungen bekommen die volle Frist', () => {
    expect(norm(sql)).toContain("update public.community_reports set resolved_at = now() where status in ('resolved','dismissed') and resolved_at is null;");
  });

  it('Abschlusszeit folgt dem Status', () => {
    const t = norm(fn('community_reports_set_resolved_at'));
    expect(t).toContain('new.resolved_at := coalesce(new.resolved_at, now());');
    expect(t).toContain('new.resolved_at := null;');
  });

  it('Funktionen nur für service_role, täglicher Job nur mit pg_cron', () => {
    expect(sql).toContain('revoke all on function public.community_reports_purge() from public, anon, authenticated;');
    expect(sql).toContain('revoke all on function public.community_reports_set_resolved_at() from public, anon, authenticated;');
    expect(sql).not.toMatch(/grant [^;]* to (anon|authenticated)/i);
    expect(sql).toContain("cron.schedule('anyvo-community-reports-purge-v1', '23 3 * * *'");
  });
});
