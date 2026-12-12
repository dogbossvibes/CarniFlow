import { readFileSync } from 'fs';

describe('Gruppenchat-Bilder: Migration', () => {
  const sql = readFileSync('supabase/migrations/20261222120000_group_chat_images.sql', 'utf8').toLowerCase();

  it('löscht keine Daten und ist rein ergänzend', () => {
    expect(sql).not.toMatch(/\bdelete\s+from\b/);
    expect(sql).not.toMatch(/\btruncate\b/);
    expect(sql).not.toMatch(/\bdrop\s+table\b/);
    expect(sql).not.toMatch(/drop\s+column/);
    expect(sql).toMatch(/add column if not exists images jsonb/);
    expect(sql).toMatch(/add column if not exists chat_images boolean[^;]*default true/);
  });

  it('privater Bucket nur für JPEG, ohne Ändern/Löschen durch Nutzer', () => {
    expect(sql).toMatch(/'group-chat-images',\s*'group-chat-images',\s*false/);
    expect(sql).toContain("array['image/jpeg']");
    expect(sql).toMatch(/create policy group_chat_images_insert[\s\S]*for insert/);
    expect(sql).toMatch(/create policy group_chat_images_read[\s\S]*for select/);
    expect(sql).not.toMatch(/on storage\.objects\s+for (update|delete)/);
  });

  it('Lesen nur über die Mitgliedschafts-Prüfung, Senden über eigene Funktion', () => {
    expect(sql).toContain('group_chat_image_can_read(name)');
    expect(sql).toMatch(/create or replace function public\.group_chat_send_images\(/);
    expect(sql).toMatch(/create or replace function public\.group_chat_image_settings\(/);
    expect(sql).toMatch(/security definer/);
    expect(sql).toMatch(/set search_path = pg_catalog, public/);
    expect(sql).toMatch(/revoke all on function public.group_chat_send_images\(uuid, text, jsonb\)[^;]*from public, anon/);
  });
});
