import { readFileSync } from 'fs';

// Statischer Vertrag. Wirkung: supabase/local/club_web_access_cases.sql.
const sql = readFileSync('supabase/migrations/20261205120000_club_web_access.sql', 'utf8').replace(/--.*$/gm, '');

describe('Migration club_web_access', () => {
  it('ändert und löscht keine Daten', () => {
    expect(sql).not.toMatch(/\b(drop\s+table|truncate|delete\s+from|alter\s+table|insert\s+into|update\s+public\.|create\s+table)/i);
  });
  it('nur Besitzer:in oder Organisator:in mit Platz in laufendem Plan', () => {
    expect(sql).toContain("(m.user_id = g.owner_id or m.role = 'organizer')");
    expect(sql).toContain('coalesce(public.club_plan_rank(cp.id, p_user), 2147483647) <= cp.seat_limit');
    expect(sql).toContain('cp.ended_at is null and cp.active_until > clock_timestamp()');
    expect(sql).toContain('m.left_at is null');
  });
  it('App ruft nur die Abfrage ohne Parameter auf; Antwort ohne Plan- oder Gruppendaten', () => {
    expect(sql.match(/grant execute on function [^;]+ to authenticated[^;]*;/g)).toEqual(['grant execute on function public.club_web_access_v1() to authenticated, service_role;']);
    expect(sql).toContain("jsonb_build_object('version', 1, 'serverNowMs', public.training_private_ms(clock_timestamp()),\n  'allowed', public.club_web_access(u))");
  });
});
