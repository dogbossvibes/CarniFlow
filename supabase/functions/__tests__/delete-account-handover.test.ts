import { readFileSync } from 'fs';

// Konto löschen: eigene Gruppen gehen zuerst an ein Mitglied, dann wird gelöscht.
const src = readFileSync('supabase/functions/delete-account/index.ts', 'utf8');
const migration = readFileSync('supabase/migrations/20261218130000_training_group_admin.sql', 'utf8');

describe('delete-account: Gruppen übergeben statt mitlöschen', () => {
  it('ruft die Übergabe vor jeder Löschung auf', () => {
    const handover = src.indexOf("admin.rpc('training_private_handover_owned_groups', { p_user: user.id })");
    expect(handover).toBeGreaterThan(0);
    expect(handover).toBeLessThan(src.indexOf('await purgeAccountFiles(admin.storage, user.id'));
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

describe('delete-account: kein halb gelöschtes Konto', () => {
  const body = src.replace(/\/\/.*$/gm, '');
  const del = body.indexOf('admin.auth.admin.deleteUser(user.id)');
  it('löscht vor dem Konto nichts: weder Zeilen noch Dateien', () => {
    expect(del).toBeGreaterThan(0);
    expect(body.slice(0, del)).not.toMatch(/\.delete\(\)|\.remove\(|purgeAccountFiles\(admin/);
    expect(body.slice(del)).toContain('purgeAccountFiles(admin.storage, user.id, keepImages)');
  });
  it('prüft { error } bei jeder Nacharbeit und meldet Reste ohne IDs', () => {
    expect(body).toContain('if (error) leftovers.push(name)');
    expect(body).toContain("[...new Set(leftovers)].join(', ')");
  });
  it('die Migration löst jeden blockierenden Fremdschlüssel und prüft das selbst', () => {
    const sql = readFileSync('supabase/migrations/20270102120000_account_delete_cascade.sql', 'utf8').replace(/--.*$/gm, '');
    for (const t of ['dogs', 'subscription_owned_receipts', 'trainer_umfragen', 'umfrage_antworten', 'umfrage_einladungen']) expect(sql).toContain(`('${t}'`);
    expect(sql).toContain('on delete cascade');
    expect(sql).toContain("raise exception 'ACCOUNT_DELETE_STILL_BLOCKED'");
    expect(sql).not.toMatch(/\b(delete\s+from|truncate|drop\s+table)\b/i);
  });
});

describe('Hundedokumente: jede Verbindung braucht eine Freigabe', () => {
  it('keine Ausnahme nach Verbindungsart', () => {
    const sql = readFileSync('supabase/migrations/20270103120000_dog_documents_explicit_share.sql', 'utf8').replace(/--.*$/gm, '');
    expect(sql).toContain('and p.view_documents');
    expect(sql).not.toContain('connection_type');
  });
});
