import { readFileSync } from 'fs';

const sql = readFileSync('supabase/migrations/20261209120000_dog_emergency_cards.sql', 'utf8');
const code = sql.replace(/--[^\n]*/g, '');
const cases = readFileSync('supabase/local/dog_emergency_cards_cases.sql', 'utf8');

describe('dog emergency cards migration', () => {
  it('is additive', () => {
    expect(code).not.toMatch(/\bdrop\s+(table|column)\b/i);
    expect(code).not.toMatch(/\bdelete\s+from\b/i);
    expect(code).not.toMatch(/\btruncate\b/i);
    expect(code).not.toMatch(/alter table public\.(dogs|dog_care_profiles|dog_health_access_grants)\b/);
  });

  it('stores only a token hash and keeps the table owner-only', () => {
    expect(code).toContain("check (token_hash ~ '^[0-9a-f]{64}$')");
    expect(code).not.toMatch(/\btoken\s+text\b/);
    expect(code).toContain('revoke all on public.dog_emergency_cards from anon');
    expect(code).not.toMatch(/for delete/i);
    const policies = code.match(/create policy[\s\S]*?;/g) ?? [];
    expect(policies).toHaveLength(3);
    for (const policy of policies) expect(policy).toContain('owner_id = auth.uid() and public.health_dog_owner_matches(dog_id, auth.uid())');
  });

  it('blocks token changes and reactivation of blocked cards', () => {
    expect(code).toContain('new.token_hash is distinct from old.token_hash');
    expect(code).toContain('old.revoked_at is not null and new.revoked_at is distinct from old.revoked_at');
  });

  it('only exposes ticked fields of a valid, unexpired, unrevoked card', () => {
    expect(code).toContain("encode(sha256(convert_to(p_token, 'UTF8')), 'hex')");
    expect(code).toContain('c.revoked_at is null');
    expect(code).toContain('(c.expires_at is null or c.expires_at > now())');
    for (const flag of ['show_breed', 'show_allergies', 'show_medications', 'show_vet', 'show_contact', 'show_microchip']) expect(code).toContain(`if v_card.${flag} then`);
    expect(code).not.toMatch(/'(email|address|phone_number|diagnosis|last_name)'/);
    expect(code).toContain('grant execute on function public.get_emergency_card(text) to anon, authenticated');
  });

  it('has local behaviour cases for owner, stranger, anon, expiry and revocation', () => {
    for (const label of ['stranger insert denied', 'anon table denied', 'only active allergies, no diagnoses', 'revoked card returns null', 'expired card returns null', 'no reactivation']) expect(cases).toContain(label);
  });
});
