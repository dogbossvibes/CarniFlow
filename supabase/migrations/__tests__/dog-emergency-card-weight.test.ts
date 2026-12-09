import { readFileSync } from 'fs';

const sql = readFileSync('supabase/migrations/20261214120000_dog_emergency_card_weight.sql', 'utf8');
const code = sql.replace(/--[^\n]*/g, '');
const original = readFileSync('supabase/migrations/20261209120000_dog_emergency_cards.sql', 'utf8').replace(/--[^\n]*/g, '');
const cases = readFileSync('supabase/local/dog_emergency_cards_cases.sql', 'utf8');
const fn = (text: string) => text.slice(text.indexOf('create or replace function public.get_emergency_card'));

describe('dog emergency card weight migration', () => {
  it('is additive and keeps existing cards without weight', () => {
    expect(code).toContain('add column if not exists show_weight boolean not null default false');
    expect(code).not.toMatch(/\bdrop\s+(table|column|function|policy)\b/i);
    expect(code).not.toMatch(/\bdelete\s+from\b/i);
    expect(code).not.toMatch(/\btruncate\b/i);
    expect(code).not.toMatch(/\bupdate\s+public\.dog_emergency_cards\s+set\s+show_/i);
    expect(code).not.toMatch(/alter table public\.(dogs|dog_care_profiles|dog_health_entries)\b/);
  });

  it('keeps signature, security and grants of get_emergency_card', () => {
    expect(code).toContain('create or replace function public.get_emergency_card(p_token text)');
    expect(code).toContain('security definer');
    expect(code).toContain('set search_path = pg_catalog, public');
    expect(code).toContain('revoke all on function public.get_emergency_card(text) from public');
    expect(code).toContain('grant execute on function public.get_emergency_card(text) to anon, authenticated');
  });

  it('only adds the weight block; every other rule stays identical', () => {
    const withoutWeight = fn(code)
      .replace(/\n {2}v_weight numeric;/, '')
      .replace(/\n {2}if v_card\.show_weight then[\s\S]*?\n {2}end if;\n/, '');
    expect(withoutWeight.trim()).toBe(fn(original).trim());
  });

  it('returns only value and unit of the newest measurement, else the profile weight', () => {
    expect(code).toContain("jsonb_build_object('weight', jsonb_build_object('value', v_weight, 'unit', 'kg'))");
    expect(code).toContain('order by e.entry_date desc, e.created_at desc nulls last');
    expect(code).toContain('e.owner_id = v_card.owner_id');
    expect(code).toContain('coalesce(v_weight, v_dog.weight_kg)');
  });

  it('has local cases for the weight', () => {
    for (const label of ['weight off by default', 'weight is newest measurement, only value and unit', 'weight falls back to dog profile', 'no weight recorded, no weight key']) expect(cases).toContain(label);
  });
});
