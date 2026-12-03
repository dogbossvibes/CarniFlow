import { readdirSync, readFileSync } from 'fs';

// Statischer Vertrag: Push an das Team bei neuen Meldungen über den bestehenden Gruppen-Ausgang.
const strip = (s: string) => s.replace(/--.*$/gm, '');
const sql = strip(readFileSync('supabase/migrations/20261206120000_community_report_notify.sql', 'utf8'));
const planNotify = strip(readFileSync('supabase/migrations/20261127120000_training_group_plan_notify.sql', 'utf8'));
const fnStart = sql.indexOf('create or replace function public.community_report_notify()');
const fn = sql.slice(fnStart, sql.indexOf('$function$;', fnStart));

describe('Migration community_report_notify', () => {
  it('ändert und löscht keine bestehenden Daten', () => {
    expect(sql).not.toMatch(/\b(delete\s+from|truncate|drop\s+table|drop\s+function|update\s+public\.)/i);
    expect((sql.match(/insert\s+into\s+public\.(\w+)/gi) ?? []).map(x => x.split('.')[1])).toEqual(['group_notify_outbox']);
  });

  it('behält alle bisherigen Arten im Ausgang', () => {
    const before = planNotify.match(/check \(kind in \(([^)]*)\)\)/)![1];
    expect(sql).toContain(`check (kind in (${before},'community_report'))`);
  });

  it('Empfängerliste ist nur für service_role zugänglich', () => {
    expect(sql).toContain('alter table public.community_report_notify_recipients enable row level security;');
    expect(sql).toContain('revoke all on table public.community_report_notify_recipients from public, anon, authenticated;');
    expect(sql).not.toMatch(/grant [^;]* to (anon|authenticated)/i);
  });

  it('Mitteilung enthält keine Namen, Texte oder IDs der Meldung', () => {
    for (const col of ['note', 'context', 'reported_user_id', 'chat_id', 'message_id', 'new.id', 'full_name', 'username']) {
      expect([col, fn.includes(col)]).toEqual([col, false]);
    }
    expect(fn).toContain("jsonb_build_object('type','community_report')");
  });

  it('nie an die meldende Person, nur mit Push-Token, verhindert nie eine Meldung', () => {
    expect(fn).toContain('r.user_id is distinct from new.reporter_id');
    expect(fn).toContain('p.push_token is not null');
    expect(fn).toContain('exception when others then return null;');
    expect(sql).toContain('revoke all on function public.community_report_notify() from public, anon, authenticated;');
    expect(sql).toContain('after insert on public.community_reports');
  });

  it('spätere Migrationen, die die Arten neu setzen, behalten community_report', () => {
    const later = readdirSync('supabase/migrations').filter(f => /^\d{14}_.*\.sql$/.test(f) && f > '20261206120000_community_report_notify.sql');
    for (const f of later) {
      const src = strip(readFileSync(`supabase/migrations/${f}`, 'utf8'));
      if (!src.includes('group_notify_outbox_kind_check')) continue;
      expect([f, src.includes("'community_report'")]).toEqual([f, true]);
    }
  });

  it('jeder Meldegrund hat einen Text', () => {
    for (const reason of ['harassment', 'spam', 'inappropriate', 'animal_welfare']) expect(fn).toContain(`'${reason}'`);
  });
});
