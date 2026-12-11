import { readFileSync } from 'fs';

// Statischer Vertrag: Push an die Betreuungsperson über den bestehenden Gruppen-Ausgang (11.12.2026).
const strip = (s: string) => s.replace(/--.*$/gm, '');
const sql = strip(readFileSync('supabase/migrations/20261220120000_care_grant_notify.sql', 'utf8'));
const fnStart = sql.indexOf('create or replace function public.care_grant_notify()');
const fn = sql.slice(fnStart, sql.indexOf('$function$;', fnStart));

describe('Migration care_grant_notify', () => {
  it('ändert und löscht keine bestehenden Daten', () => {
    expect(sql).not.toMatch(/\b(delete\s+from|truncate|drop\s+table|drop\s+function|update\s+public\.)/i);
    expect((sql.match(/insert\s+into\s+public\.(\w+)/gi) ?? []).map(x => x.split('.')[1])).toEqual(['group_notify_outbox']);
  });

  it('behält alle bisherigen Arten und ergänzt care_grant', () => {
    for (const kind of ['join_request', 'community_report', 'group_chat', 'umfrage', 'plan_reminder', 'plan_batch', 'plan_signup', 'care_grant']) {
      expect([kind, sql.includes(`'${kind}'`)]).toEqual([kind, true]);
    }
    expect(sql).toContain('union select distinct kind from public.group_notify_outbox');
    // Beide Schreibweisen des bestehenden Constraints werden gelesen (IN-Liste und '{a,b}'::text[]).
    expect(sql).toContain("regexp_matches(pg_get_constraintdef(c.oid), '''([a-z_]+)''', 'g')");
    expect(sql).toContain('string_to_array(substring(pg_get_constraintdef(c.oid)');
  });

  it('nur für Betreuung, nie an die Besitzerin selbst, nur mit Push-Token', () => {
    expect(fn).toContain('not new.can_view_care_profile');
    expect(fn).toContain('new.revoked_at is not null');
    expect(fn).toContain('new.grantee_user_id = new.owner_id');
    expect(fn).toContain('p.push_token is not null');
    expect(sql).toContain('after insert on public.dog_health_access_grants');
  });

  it('Mitteilung ohne Personennamen und ohne IDs in data', () => {
    for (const col of ['full_name', 'username', 'display_name', 'new.id', 'new.dog_id)']) {
      expect([col, fn.includes(`jsonb_build_object('type','care_grant', ${col}`)]).toEqual([col, false]);
    }
    expect(fn).toContain("jsonb_build_object('type','care_grant')");
    expect(fn).not.toMatch(/full_name|username|display_name/);
  });

  it('verhindert nie eine Freigabe und ist nicht von aussen aufrufbar', () => {
    expect(fn).toContain('exception when others then return null;');
    expect(fn).toContain('security definer');
    expect(fn).toContain("set search_path to ''");
    expect(sql).toContain('revoke all on function public.care_grant_notify() from public, anon, authenticated;');
  });
});
