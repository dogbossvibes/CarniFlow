import { readFileSync } from 'fs';

const sql = readFileSync('supabase/migrations/20261223120000_dog_weight_body.sql', 'utf8');

describe('Gewichtsverlauf Teil 2: Wohlfühlbereich und Körperzustand', () => {
  it('ist rein additiv: nur neue Tabellen, keine Änderung oder Löschung bestehender Daten', () => {
    expect(sql).toMatch(/create table if not exists public\.dog_weight_settings/);
    expect(sql).toMatch(/create table if not exists public\.dog_body_condition_scores/);
    expect(sql).not.toMatch(/\b(drop table|truncate|delete from|alter table public\.(dogs|dog_health_entries))\b/i);
    expect(sql).not.toMatch(/\bupdate public\./i);
  });

  it('lässt nur die Besitzerin schreiben und liest wie Gewichtsmessungen', () => {
    for (const table of ['dog_weight_settings', 'dog_body_condition_scores']) {
      expect(sql).toContain(`alter table public.${table} enable row level security`);
      expect(sql).toMatch(new RegExp(`${table}_select on public\\.${table}\\s+for select using \\(public\\.can_view_dog_health\\(dog_id, 'can_view_weight'\\)\\)`));
      for (const op of ['insert', 'update', 'delete']) expect(sql).toMatch(new RegExp(`${table}_${op} on public\\.${table}[\\s\\S]*?owner_id = auth\\.uid\\(\\) and public\\.health_dog_owner_matches\\(dog_id, owner_id\\)`));
      expect(sql).toContain(`revoke all on public.${table} from anon`);
    }
  });

  it('prüft Werte in der Datenbank und setzt keine Vorgaben', () => {
    expect(sql).toMatch(/score between 1 and 9/);
    expect(sql).toMatch(/comfort_min_kg < comfort_max_kg/);
    expect(sql).toMatch(/adult_size_class in \('xs', 's', 'm', 'l', 'xl', 'xxl'\)/);
    expect(sql).not.toMatch(/comfort_(min|max)_kg\s+numeric\(6,2\)[^,\n]*default/i);
    expect(sql).toMatch(/on delete cascade/);
  });
});
