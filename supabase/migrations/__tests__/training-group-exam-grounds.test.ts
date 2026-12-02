import { readFileSync } from 'fs';

// Statischer Vertrag des Fährtengelände-Planers. Die Wirkung prüfen die lokalen SQL-Fälle
// supabase/local/training_group_exam_grounds_cases.sql (lokale Datenbank nötig).
const sql = readFileSync('supabase/migrations/20261203120000_training_group_exam_grounds.sql', 'utf8').replace(/--.*$/gm, '');
const fn = sql.slice(sql.indexOf('create or replace function public.training_group_exam_ground_v1'), sql.indexOf('reset check_function_bodies;'));
const branch = (name: string) => { const i = fn.indexOf(`when '${name}'`); return fn.slice(i, fn.indexOf("\n when '", i + 5)); };

describe('Migration training_group_exam_grounds', () => {
  it('nur eine neue Tabelle, nichts Bestehendes geändert oder gelöscht', () => {
    expect(sql).not.toMatch(/\b(drop\s+table|truncate|delete\s+from|alter\s+table\s+public\.(?!training_private_exam_grounds))/i);
    expect(sql.match(/create table if not exists public\.(\w+)/g)).toEqual(['create table if not exists public.training_private_exam_grounds']);
    expect(fn).not.toMatch(/\bdelete\b/i);
  });
  it('für die App gesperrt; nur die Schnittstelle aufrufbar', () => {
    expect(sql).toContain('alter table public.training_private_exam_grounds enable row level security;');
    expect(sql).toContain('revoke all on table public.training_private_exam_grounds from public, anon, authenticated;');
    expect(sql.match(/grant execute on function [^;]+ to authenticated;/g)).toEqual(['grant execute on function public.training_group_exam_ground_v1(text, jsonb) to authenticated;']);
    expect(sql).not.toMatch(/to anon\b|grant [^;]* to public\b/i);
  });
  it('Speichern nur Leitung mit ACTIVE, mit Stand-Prüfung', () => {
    expect(branch('save')).toMatch(/training_private_manager\(/);
    expect(branch('save')).toContain('perform public.gd_active();');
    expect(branch('save')).toContain('base is distinct from public.training_private_ms(gr.updated_at)');
  });
  it('Sichtbarkeit: Fläche nur Leitung; sonst nur eigene Felder; Skizze nie für Hundeführer:innen', () => {
    expect(sql).toContain("'outline', case when mgr then gr.outline else null end");
    expect(sql).toContain('where mgr or (f->>\'layerUserId\')::uuid = u or (e.handler_id = u and e.withdrawn_at is null)');
    expect(sql).toContain("k not in ('fieldId','label','polygon','entryId','layerUserId','layAt','searchAt','note','start','sketch','soil','growth','slope')");
    // Hundeführer:in bekommt ein ausdrücklich gebautes Objekt ohne Skizze und Notiz
    const handler = sql.slice(sql.indexOf("else jsonb_build_object('fieldId', f->'fieldId'"), sql.indexOf('end order by ord'));
    expect(handler).not.toMatch(/sketch|soil|growth|slope|note'\s*,\s*f->/);
    expect(sql).toContain("when mgr or (f->>'layerUserId')::uuid = u then f");
  });
});
