import { readFileSync } from 'fs';

// Konto löschen: eigene Gruppen gehen zuerst an ein Mitglied, dann wird gelöscht.
const src = readFileSync('supabase/functions/delete-account/index.ts', 'utf8');
const migration = readFileSync('supabase/migrations/20261218130000_training_group_admin.sql', 'utf8');

describe('delete-account: Gruppen übergeben statt mitlöschen', () => {
  it('ruft die Übergabe vor jeder Löschung auf', () => {
    const handover = src.indexOf("admin.rpc('training_private_handover_owned_groups', { p_user: user.id })");
    expect(handover).toBeGreaterThan(0);
    expect(handover).toBeLessThan(src.indexOf('await purgeFolder(admin, bucket, user.id)'));
    expect(handover).toBeLessThan(src.indexOf('admin.auth.admin.deleteUser'));
  });
  it('bricht bei Fehlern ab, nur eine fehlende Funktion (älterer Server) wird übergangen', () => {
    expect(src).toContain("if (handover.error && handover.error.code !== 'PGRST202') throw handover.error");
  });
  it('Übergabe nur für service_role, Erbe ist ein aktives Mitglied, Organisator:innen zuerst', () => {
    expect(migration).toContain('grant execute on function public.training_private_handover_owned_groups(uuid) to service_role;');
    expect(migration).not.toMatch(/handover_owned_groups\(uuid\) to [^;]*authenticated/);
    expect(migration).toContain("where m.group_id=g and m.user_id<>p_user and m.left_at is null");
    expect(migration).toContain("order by (m.role='organizer') desc, m.joined_at, m.user_id limit 1");
  });
  it('löscht und überschreibt keine Gruppendaten', () => {
    const body = migration.replace(/--.*$/gm, '');
    expect(body).not.toMatch(/\b(drop\s+table|truncate|delete\s+from)\b/i);
  });
});
