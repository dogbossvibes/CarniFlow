import { readFileSync } from 'fs';

// Statischer Vertrag der Ergebnis-Migration (Prüfungsplaner Teil 3). Die Wirkung prüfen die
// lokalen SQL-Fälle supabase/local/training_group_exam_results_cases.sql (lokale Datenbank nötig).
const sql = readFileSync('supabase/migrations/20261202120000_training_group_exam_results.sql', 'utf8').replace(/--.*$/gm, '');
const fn = sql.slice(sql.indexOf('create or replace function public.training_group_exam_result_v1'), sql.indexOf('reset check_function_bodies;'));
const branch = (name: string) => { const i = fn.indexOf(`when '${name}'`); return fn.slice(i, fn.indexOf("\n when '", i + 5)); };

describe('Migration training_group_exam_results', () => {
  it('nur eine neue Tabelle, Prüfungsbuch und Bestehendes unberührt', () => {
    expect(sql).not.toMatch(/\b(drop\s+table|truncate|delete\s+from|alter\s+table\s+public\.(?!training_private_exam_results))/i);
    expect(sql.match(/create table if not exists public\.(\w+)/g)).toEqual(['create table if not exists public.training_private_exam_results']);
    expect(sql).not.toMatch(/dog_exam_results/);
    expect(fn).not.toMatch(/\bdelete\b/i);
  });
  it('für die App gesperrt: RLS an, keine Tabellenrechte, nur die Schnittstelle aufrufbar', () => {
    expect(sql).toContain('alter table public.training_private_exam_results enable row level security;');
    expect(sql).toContain('revoke all on table public.training_private_exam_results from public, anon, authenticated;');
    expect(sql.match(/grant execute on function [^;]+ to authenticated;/g)).toEqual(['grant execute on function public.training_group_exam_result_v1(text, jsonb) to authenticated;']);
    expect(sql).not.toMatch(/to anon\b|grant [^;]* to public\b/i);
    expect(fn).toMatch(/security definer\s+set search_path to ''/);
  });
  it('Eintragen nur Leitung mit ACTIVE; Sehen nur eigene; Bestätigen nur eigene Anmeldung', () => {
    expect(branch('set')).toMatch(/training_private_manager\(/);
    expect(branch('set')).toContain('perform public.gd_active();');
    expect(branch('list')).toContain('(mgr or en2.handler_id=u)');
    expect(branch('respond')).toMatch(/training_private_member\(/);
    expect(branch('respond')).toContain('en.handler_id<>u');
  });
  it('Änderung durch die Leitung setzt die Bestätigung zurück', () => {
    expect(branch('set')).toContain("state='pending', responded_at=null");
  });
  it('Konto weg → Anmeldung und Ergebnis weg; Leitung weg → Bezug leer', () => {
    expect(sql).toContain('training_private_exam_results_entry_id_fkey foreign key (entry_id) references public.training_private_exam_entries(id) on delete cascade');
    expect(sql).toContain('training_private_exam_results_entered_by_fkey foreign key (entered_by) references auth.users(id) on delete set null');
  });
});
