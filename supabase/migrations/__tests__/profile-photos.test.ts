import { readFileSync } from 'fs';

// Statischer Vertrag: Profilbild ist privat, nur für Verbindungen/Gruppen, rein additiv.
const raw = readFileSync('supabase/migrations/20261217120000_profile_photos.sql', 'utf8');
const sql = raw.replace(/--.*$/gm, '');
const norm = (s: string) => s.replace(/\s+/g, ' ');

describe('Migration profile_photos', () => {
  it('ist rein additiv', () => {
    expect(sql).not.toMatch(/\b(truncate|drop\s+table|drop\s+function|drop\s+column|alter\s+column)\b/i);
    expect([...sql.matchAll(/(?:update|delete\s+from|insert\s+into)\s+(\w+\.\w+)/gi)].map(m => m[1]).sort())
      .toEqual(['public.community_reports', 'public.profile_photos', 'public.profile_photos', 'storage.buckets']);
    // Policies werden nur für den eigenen Bucket neu angelegt.
    for (const m of sql.matchAll(/drop policy if exists (\w+) on (\S+)/g)) {
      expect(m[1]).toMatch(/^profile_photos_/);
    }
  });

  it('Bucket ist privat, nur JPEG, höchstens 2 MB', () => {
    expect(norm(sql)).toContain("values ('profile-photos', 'profile-photos', false, 2097152, array['image/jpeg'])");
  });

  it('Sichtbarkeit: selbst, bestätigte Verbindung oder gemeinsame Gruppe, nie bei Blockierung', () => {
    const fn = norm(sql.slice(sql.indexOf('function public.profile_photo_can_view'), sql.indexOf('profile_photo_object_readable')));
    expect(fn).toContain('p_viewer = p_owner');
    expect(fn).toContain('not exists ( select 1 from public.contact_blocks');
    expect(fn).toContain("c.status = 'accepted'");
    expect(fn).toContain('public.community_share_group(p_viewer, p_owner)');
  });

  it('Andere lesen nur das aktuelle Bild; löschen nur selbst und nicht bei offener Meldung', () => {
    const n = norm(sql);
    expect(n).toContain('where p.path = p_name and public.profile_photo_can_view(auth.uid(), p.user_id)');
    expect(n).toContain("(storage.foldername(name))[1] = auth.uid()::text and not public.profile_photo_object_locked(name)");
    expect(n).toContain("r.status in ('open', 'in_review') or r.keep");
    expect(n).not.toMatch(/for update to authenticated/);
  });

  it('bestehende Meldequellen bleiben erlaubt', () => {
    const n = norm(sql);
    for (const s of ['chat_message', 'contact', 'profile', 'group_message', 'share', 'board_post', 'public_post', 'public_answer', 'profile_photo']) {
      expect(n).toContain(`'${s}'`);
    }
    expect(n).toContain('union select distinct source from public.community_reports');
  });
});
