import { readFileSync } from 'fs';

const sql = readFileSync('supabase/migrations/20261130120000_dog_care_sharing.sql', 'utf8');
const code = sql.replace(/--[^\n]*/g, '');

describe('dog care sharing migration', () => {
  it('is additive and never removes or rewrites existing data', () => {
    expect(code).not.toMatch(/\bdrop\s+(table|column|function)\b/i);
    expect(code).not.toMatch(/\bdelete\s+from\b/i);
    expect(code).not.toMatch(/\bupdate\s+public\./i);
    expect(code).not.toMatch(/\btruncate\b/i);
    expect(code).toContain('add column if not exists can_view_care_profile boolean not null default false');
    expect(code).not.toMatch(/create or replace function public\.(can_view_dog_health|list_received_health_dogs)/);
  });

  it('keeps the care profile owner-only at table level', () => {
    expect(code).toContain('alter table public.dog_care_profiles enable row level security');
    expect(code).toContain('revoke all on public.dog_care_profiles from anon');
    expect(code).not.toMatch(/for delete/i);
    const policies = code.match(/create policy[\s\S]*?;/g) ?? [];
    expect(policies).toHaveLength(3);
    for (const policy of policies) expect(policy).toContain('owner_id = auth.uid() and public.health_dog_owner_matches(dog_id, auth.uid())');
  });

  it('exposes recipients only through an active, non-revoked, connection-bound grant', () => {
    expect(code).toContain('security definer');
    expect(code).toContain('set search_path = pg_catalog, public');
    for (const guard of ['g.grantee_user_id = v_uid', 'g.revoked_at is null', 'g.starts_at <= now()', '(g.expires_at is null or g.expires_at > now())', 'public.health_grant_connection_valid(g.connection_id, g.owner_id, g.grantee_user_id)', 'g.owner_id = v_owner']) {
      expect(code).toContain(guard);
    }
    expect(code).toContain('if not (v_care or v_emergency) then');
    expect(code).toContain('revoke all on function public.get_shared_dog_care(uuid) from public, anon');
    expect(code).toContain('grant execute on function public.get_shared_dog_care(uuid) to authenticated');
  });

  it('gates each returned section by its own permission', () => {
    expect(code).toMatch(/if v_care then[\s\S]*'care'[\s\S]*'commands'[\s\S]*end if;/);
    expect(code).toMatch(/if v_emergency then[\s\S]*'emergency'[\s\S]*end if;/);
    expect(code).toMatch(/if v_allergies then[\s\S]*kind in \('allergy', 'intolerance'\)[\s\S]*end if;/);
    expect(code).toMatch(/if v_medications then[\s\S]*is_active[\s\S]*end if;/);
    expect(code).not.toMatch(/'(diagnosis|address|email|phone_number)'/);
  });

  it('reads commands only from the care profile copy, never from a dog_commands table', () => {
    expect(code).not.toMatch(/public\.dog_commands/);
    expect(code).toContain("care_commands     jsonb not null default '[]'::jsonb");
    expect(code).toContain("jsonb_typeof(care_commands) = 'array'");
    expect(code).toContain('jsonb_array_length(care_commands) <= 30');
    expect(code).toMatch(/if v_care then[\s\S]*v_profile\.care_commands[\s\S]*end if;/);
  });
});
