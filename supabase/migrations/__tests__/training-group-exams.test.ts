import { readFileSync } from 'fs';

// Statischer Vertrag der Vereinsprüfungs-Migration (Prüfungsplaner Teil 2). Die Wirkung prüfen die
// lokalen SQL-Fälle supabase/local/training_group_exams_cases.sql (lokale Datenbank nötig).
const sql = readFileSync('supabase/migrations/20261201120000_training_group_exams.sql', 'utf8').replace(/--.*$/gm, '');
const fn = sql.slice(sql.indexOf('create or replace function public.training_group_exam_v1'), sql.indexOf('reset check_function_bodies;'));
const branch = (name: string) => { const i = fn.indexOf(`when '${name}'`); return fn.slice(i, fn.indexOf("\n when '", i + 5)); };

describe('Migration training_group_exams', () => {
  it('nur neue Tabellen, nichts Bestehendes geändert oder gelöscht', () => {
    expect(sql).not.toMatch(/\b(drop\s+table|truncate|delete\s+from|alter\s+table\s+public\.(?!training_private_exam))/i);
    expect(sql.match(/create table if not exists public\.(\w+)/g)).toEqual([
      'create table if not exists public.training_private_exams',
      'create table if not exists public.training_private_exam_entries',
      'create table if not exists public.training_private_exam_helpers']);
  });
  it('für die App gesperrt: RLS an, keine Tabellenrechte, nur die Schnittstelle aufrufbar', () => {
    for (const t of ['training_private_exams', 'training_private_exam_entries', 'training_private_exam_helpers']) {
      expect(sql).toContain(`alter table public.${t} enable row level security;`);
    }
    expect(sql).toContain('revoke all on table public.training_private_exams, public.training_private_exam_entries, public.training_private_exam_helpers from public, anon, authenticated;');
    expect(sql.match(/grant execute on function [^;]+ to authenticated;/g)).toEqual(['grant execute on function public.training_group_exam_v1(text, jsonb) to authenticated;']);
    expect(sql).not.toMatch(/to anon\b|grant [^;]* to public\b/i);
    expect(fn).toMatch(/security definer\s+set search_path to ''/);
  });
  it('jede Aktion prüft Mitgliedschaft bzw. Planungsrecht; Planen braucht ACTIVE', () => {
    for (const a of ['list', 'get', 'enter', 'withdraw', 'help']) expect(branch(a)).toMatch(/training_private_member\(/);
    expect(branch('create')).toMatch(/training_private_manager\(/);
    expect(branch('update')).toMatch(/training_private_manager\(/);
    expect(branch('create')).toContain('perform public.gd_active();');
    expect(branch('update')).toContain('perform public.gd_active();');
  });
  it('«Ich starte» nur mit eigenem Hund; Helfer:in nur für sich selbst', () => {
    expect(branch('enter')).toContain('y.id=d and y.owner_id=u');
    expect(branch('enter')).toContain('en.handler_id<>u');
    expect(branch('help')).toContain('hp.user_id<>u');
    expect(branch('withdraw')).toContain("en.handler_id<>u and not public.training_private_manager(g, u)");
    expect(sql).toContain('d.owner_id=e.handler_id');
    expect(sql).toContain('e.dog_epoch=public.training_private_dog_epoch(d.id)');
    expect(sql).toContain('public.training_private_member(v.group_id, e.handler_id)');
  });
  it('Entwürfe nur für wer plant; Grenzen; Zurückziehen/Austragen ohne Löschen', () => {
    expect(branch('get')).toContain("v.status='draft' and not public.training_private_manager");
    expect(branch('list')).toContain("status<>'draft' or public.training_private_manager(g, u)");
    expect(branch('enter')).toContain('coalesce(v.max_starters, 60)');
    expect(branch('help')).toContain('>= 80');
    expect(branch('withdraw')).toContain('withdrawn_at=clock_timestamp()');
    expect(branch('help')).toContain('removed_at=coalesce(removed_at, clock_timestamp())');
    expect(fn).not.toMatch(/\bdelete\b/i);
  });
  it('offizieller Link nur https; keine Daten an Verbände', () => {
    expect(sql).toContain("official_url ~ '^https://");
    expect(sql).not.toMatch(/\bhttp_(get|post)\b|\bnet\.http/i);
  });
  it('Konto-Löschung: eigene Zeilen weg, Prüfung bleibt', () => {
    expect(sql).toContain('training_private_exam_entries_handler_id_fkey foreign key (handler_id) references auth.users(id) on delete cascade');
    expect(sql).toContain('training_private_exam_helpers_user_id_fkey foreign key (user_id) references auth.users(id) on delete cascade');
    expect(sql).toContain('training_private_exams_created_by_fkey foreign key (created_by) references auth.users(id) on delete set null');
    expect(sql).toContain('training_private_exam_entries_dog_id_fkey foreign key (dog_id) references public.dogs(id) on delete set null');
  });
});
