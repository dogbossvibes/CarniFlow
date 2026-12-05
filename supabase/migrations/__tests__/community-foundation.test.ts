import { readFileSync } from 'fs';

// Statischer Vertrag: Community-Grundlage (Spec 7, PR G1).
const strip = (s: string) => s.replace(/--.*$/gm, '');
const sql = strip(readFileSync('supabase/migrations/20261210120000_community_foundation.sql', 'utf8'));
const norm = (s: string) => s.replace(/\s+/g, ' ');
const fn = (name: string) => {
  const i = sql.indexOf(`create or replace function public.${name}(`);
  expect(i).toBeGreaterThanOrEqual(0);
  return sql.slice(i, sql.indexOf('$function$;', sql.indexOf('$function$', i) + 10));
};

describe('Migration community_foundation (G1)', () => {
  it('ist rein additiv: kein Löschen von Tabellen, Spalten, Funktionen oder Kundendaten', () => {
    expect(sql).not.toMatch(/\b(truncate|drop\s+table|drop\s+function|drop\s+column|alter\s+column)\b/i);
    expect([...sql.matchAll(/delete\s+from\s+public\.(\w+)/gi)].map(m => m[1]))
      .toEqual(['community_moderation_actions']);
    expect([...sql.matchAll(/\bupdate\s+public\.(\w+)/gi)].map(m => m[1])).toEqual([]);
  });

  it('Notbremse: unbekannt oder fehlend = aus, public startet aus', () => {
    expect(norm(fn('community_switch_enabled'))).toContain(
      'coalesce((select s.enabled from public.community_switches s where s.feature = p_feature), false)');
    expect(norm(sql)).toContain("('shares', true), ('board', true), ('public', false) on conflict (feature) do nothing");
    expect(norm(sql)).toContain('enabled boolean not null default false');
  });

  it('Tabellen ohne Rechte für App-Rollen, App liest Schalter nur über Funktion', () => {
    expect(sql).toContain('revoke all on table public.community_switches from public, anon, authenticated;');
    expect(sql).toContain('revoke all on table public.community_moderation_actions from public, anon, authenticated;');
    const grants = [...sql.matchAll(/grant ([^;]*) to (anon|authenticated)\s*;/gi)].map(m => norm(m[1]));
    expect(grants).toEqual(['execute on function public.community_switches_get()']);
    expect(sql).toContain('revoke all on function public.community_switch_enabled(text) from public, anon, authenticated;');
  });

  it('Security-definer-Funktionen haben einen festen search_path', () => {
    const defs = [...sql.matchAll(/create or replace function public\.(\w+)\([\s\S]*?as \$function\$/g)];
    expect(defs.length).toBe(5);
    for (const d of defs) expect(d[0]).toMatch(/set search_path to ''/);
  });

  it('Meldungen: alle bisherigen Quellen und Gründe bleiben erlaubt, neue kommen dazu', () => {
    const n = norm(sql);
    expect(n).toContain("array['chat_message','contact','profile','group_message', 'share','board_post','public_post','public_answer']");
    expect(n).toContain("array['harassment','spam','inappropriate','animal_welfare','other','illegal']");
    expect(n).toContain('union select distinct source from public.community_reports');
    expect(n).toContain('union select distinct reason from public.community_reports');
    // Die Längenprüfung der Notiz wird nicht angefasst.
    expect(n).toContain("not ilike '%length(note)%'");
    expect(sql).toContain('add column if not exists content_id uuid');
  });

  it('Team-Mitteilung: nur der neue Grund kommt dazu, Versand unverändert', () => {
    const t = norm(fn('community_report_notify'));
    expect(t).toContain("when 'illegal' then 'Rechtswidrig'");
    expect(t).toContain("else 'Sonstiges' end");
    expect(t).toContain('exception when others then return null;');
    const old = norm(strip(readFileSync('supabase/migrations/20261206120000_community_report_notify.sql', 'utf8')));
    const oldFn = old.slice(old.indexOf('create or replace function public.community_report_notify()'),
      old.indexOf('$function$;', old.indexOf('create or replace function public.community_report_notify()')));
    expect(t.replace(" when 'illegal' then 'Rechtswidrig'", '')).toBe(oldFn);
  });

  it('Entscheide: 6 Monate, Ausnahme keep, nur service_role, Job nur mit pg_cron', () => {
    const p = norm(fn('community_purge'));
    expect(p).toContain("where not keep and created_at < now() - interval '6 months'");
    expect(sql).toContain('keep           boolean not null default false');
    expect(sql).toContain('grant execute on function public.community_purge() to service_role;');
    expect(sql).toContain("if to_regclass('cron.job') is null then");
    expect(sql).toContain("cron.schedule('anyvo-community-purge-v1', '41 3 * * *'");
  });

  it('Konto löschen entfernt die Verknüpfung, nicht den Entscheid', () => {
    expect(sql).toContain('target_user_id uuid references auth.users(id) on delete set null');
    expect(sql).toContain('created_by     uuid references auth.users(id) on delete set null');
    expect(sql).toContain('report_id      uuid references public.community_reports(id) on delete set null');
  });
});
