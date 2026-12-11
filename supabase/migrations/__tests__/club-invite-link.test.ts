import { readFileSync } from 'fs';

// Statischer Vertrag der Migration «Vereinslink» (Entscheid der Nutzerin 2026-12-11).
// Das Verhalten prüft supabase/local/club_invite_link_cases.sql gegen eine lokale Datenbank.
const sql = readFileSync('supabase/migrations/20261221120000_club_invite_link.sql', 'utf8');
const body = sql.replace(/--.*$/gm, '');

describe('Migration club_invite_link', () => {
  it('ändert keine bestehenden Daten und ersetzt die Beitritts-RPC nicht', () => {
    expect(body).not.toMatch(/\b(delete\s+from|update\s+public|truncate|drop\s+table|drop\s+function)\b/i);
    expect(body).not.toMatch(/training_group_join_v1/);
  });
  it('wirkt nur beim Neu-Anlegen eines Codes', () => {
    expect(body).toMatch(/before insert on public\.training_private_join_codes/i);
    expect(body).not.toMatch(/before update|after update/i);
  });
  it('30 Tage und Platzzahl nur bei laufendem Vereins-Abo, nie weniger als bisher', () => {
    expect(body).toContain("p.ended_at is null and p.active_until > clock_timestamp()");
    expect(body).toContain("greatest(new.expires_at, clock_timestamp() + interval '30 days')");
    expect(body).toContain('greatest(new.max_uses, seats)');
  });
  it('Trigger-Funktion ist nicht von der App aufrufbar', () => {
    expect(body).toMatch(/security definer/i);
    expect(body).toMatch(/set search_path to ''/i);
    expect(body).toMatch(/revoke all on function public\.training_private_club_invite_defaults\(\) from public, anon, authenticated/i);
  });
});
