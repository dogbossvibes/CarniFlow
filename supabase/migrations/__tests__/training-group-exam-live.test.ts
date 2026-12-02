import { readFileSync } from 'fs';

// Statischer Vertrag des Live-Abgleichs. Wirkung: supabase/local/training_group_exam_live_cases.sql.
const sql = readFileSync('supabase/migrations/20261204120000_training_group_exam_live.sql', 'utf8').replace(/--.*$/gm, '');

describe('Migration training_group_exam_live', () => {
  it('ändert und löscht keine Daten; Trigger nur AFTER', () => {
    expect(sql).not.toMatch(/\b(drop\s+table|truncate|delete\s+from|alter\s+table|insert\s+into|update\s+public\.)/i);
    expect(sql.match(/create trigger \w+ (\w+)/g)?.every(t => t.endsWith(' after'))).toBe(true);
  });
  it('Signal enthält nur examId, Bereich, Zeit und Person; Senden darf Speichern nicht verhindern', () => {
    expect(sql).toContain("jsonb_build_object('examId', x, 'area', area, 'atMs', public.training_private_ms(clock_timestamp()), 'byUserId', auth.uid())");
    expect(sql).toMatch(/exception when others then\s+null;/);
    expect(sql).toContain("'changed', 'exam:' || x::text, true");
  });
  it('Kanal nur für Mitglieder (Entwurf nur Leitung), Clients nur Presence', () => {
    expect(sql).toContain("return v.status <> 'draft' or public.training_private_manager(v.group_id, u);");
    expect(sql).toContain("for insert to authenticated");
    expect(sql).toContain("realtime.messages.extension = 'presence'");
    expect(sql.match(/grant execute on function [^;]+ to authenticated;/g)).toEqual(['grant execute on function public.training_exam_topic_allowed(text) to authenticated;']);
  });
});
