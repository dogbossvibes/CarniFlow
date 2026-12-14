import { readFileSync } from 'fs';

const sql = readFileSync('supabase/migrations/20261230120000_dog_emergency_card_lost.sql', 'utf8');
const code = sql.replace(/--[^\n]*/g, '');
const previous = readFileSync('supabase/migrations/20261214120000_dog_emergency_card_weight.sql', 'utf8').replace(/--[^\n]*/g, '');
const body = (s: string) => s.slice(s.indexOf('create or replace function public.get_emergency_card'));

describe('emergency card missing mode migration', () => {
  it('is additive', () => {
    expect(code).not.toMatch(/\bdrop\s+(table|column|function|policy)\b/i);
    expect(code).not.toMatch(/\bdelete\s+from\b|\btruncate\b/i);
    // Einziges update: last_opened_at in der Kartenfunktion (wie bisher), keine Datenänderung beim Einspielen.
    expect(code.match(/\bupdate\s+public\.[^;]*/gi)).toEqual(['update public.dog_emergency_cards set last_opened_at = now() where id = v_card.id']);
    for (const col of ['lost_since timestamptz', 'lost_until timestamptz', 'lost_phone text', 'lost_area  text', 'lost_note  text']) expect(code).toContain(`add column if not exists ${col}`);
    expect(code).not.toMatch(/not null default/);
  });

  it('limits duration and text length', () => {
    expect(code).toContain("lost_until <= lost_since + interval '31 days'");
    expect(code).toContain('char_length(lost_phone) <= 40');
    expect(code).toContain('char_length(lost_note) <= 200');
  });

  it('keeps everything from the previous card function and adds only the active missing block', () => {
    const oldBody = body(previous); const newBody = body(code);
    for (const flag of ['show_breed', 'show_weight', 'show_allergies', 'show_medications', 'show_vet', 'show_contact', 'show_microchip']) expect(newBody).toContain(`if v_card.${flag} then`);
    expect(newBody).toContain('if v_card.lost_since is not null and v_card.lost_until > now() then');
    expect(newBody.replace(/\n  -- [^\n]*\n|if v_card\.lost_since[\s\S]*?end if;\n\n  /g, '').replace(/\s+/g, ' ')).toBe(oldBody.replace(/\s+/g, ' '));
    expect(code).toContain('grant execute on function public.get_emergency_card(text) to anon, authenticated');
  });
});
