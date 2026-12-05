import { readFileSync } from 'fs';

// Statischer Vertrag. Wirkung: supabase/local/contact_read_heat_goals_commands_cases.sql
// (lokal gegen eine leere Postgres-Datenbank geprüft).
const sql = readFileSync('supabase/migrations/20261212120000_contact_read_heat_goals_commands.sql', 'utf8')
  .replace(/--.*$/gm, '');

describe('Migration contact_read_heat_goals_commands', () => {
  it('ändert und löscht keine Daten, nur Leseregeln', () => {
    expect(sql).not.toMatch(/\b(drop\s+table|truncate|delete\s+from|insert\s+into|update\s+public\.|alter\s+table|create\s+table)/i);
    expect(sql).toContain('for select using');
    expect(sql).not.toMatch(/for\s+(insert|update|delete|all)\b/i);
  });

  it('ersetzt genau die fünf Leseregeln mit gleichem Namen', () => {
    for (const [tbl, policy, perm] of [
      ['dog_heat_cycles', 'dog_heat_cycles_select', 'view_health'],
      ['dog_heat_phases', 'hp_select', 'view_health'],
      ['dog_heat_observations', 'ho_select', 'view_health'],
      ['dog_goals', 'dog_goals_select', 'view_dogs'],
      ['dog_commands', 'dog_commands_select', 'view_dogs'],
    ]) {
      expect(sql).toContain(`('${tbl}',`);
      expect(sql).toMatch(new RegExp(`'${tbl}',\\s*'${policy}',\\s*'${perm}'`));
    }
  });

  it('Kontakte nur mit Freigabe, andere Verbindungsarten unverändert, Eigentümer:in immer', () => {
    expect(sql).toContain('owner_id = auth.uid()');
    expect(sql).toContain("c.status = 'accepted'");
    expect(sql).toContain("(c.connection_type <> 'contact' or coalesce(p.%I, false))");
    expect(sql).toContain('left join public.connection_permissions p on p.connection_id = c.id');
  });

  it('überspringt fehlende Tabellen statt abzubrechen', () => {
    expect(sql).toContain("if to_regclass(format('public.%I', t.tbl)) is null then");
  });
});
