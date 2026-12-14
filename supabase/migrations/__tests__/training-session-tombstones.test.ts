import { readFileSync } from 'fs';

const sql = readFileSync('supabase/migrations/20261228120000_training_session_tombstones.sql', 'utf8');
const code = sql.split('\n').filter(l => !l.trim().startsWith('--')).join('\n');
const tableBody = code.match(/create table if not exists public\.training_session_tombstones \(([\s\S]*?)\n\);/)?.[1] ?? '';

describe('Löschvermerk für Sitzungen', () => {
  it('ist rein additiv: keine bestehende Tabelle wird verändert oder geleert', () => {
    expect(code).not.toMatch(/\b(drop table|truncate|alter table public\.(training_sessions|dogs)\b|update public\.)/i);
    // Einzige Tabellenänderung: die eigene neue Tabelle (Spalte nachziehen, Zugriffsschutz).
    expect([...new Set(code.match(/alter table public\.[a-z_]+/gi))]).toEqual(['alter table public.training_session_tombstones']);
    // Gelöscht wird nur in der neuen Tabelle selbst.
    expect(code.match(/delete from public\.[a-z_]+/gi)).toEqual([
      'delete from public.training_session_tombstones', 'delete from public.training_session_tombstones',
      'delete from public.training_session_tombstones',
    ]);
  });

  it('speichert keinen Inhalt: nur Id, Konto, Art, Zeitpunkt und Hunde-Id', () => {
    const cols = tableBody.split('\n').map(l => l.trim().split(/\s+/)[0]).filter(Boolean);
    expect(cols).toEqual(['session_id', 'owner_id', 'kind', 'deleted_at', 'dog_id']);
    expect(tableBody).toMatch(/owner_id\s+uuid not null references auth\.users\(id\) on delete cascade/);
  });

  it('nur das eigene Konto liest, niemand schreibt direkt', () => {
    expect(code).toContain('alter table public.training_session_tombstones enable row level security');
    expect(code).toMatch(/for select using \(owner_id = auth\.uid\(\)\)/);
    expect(code).not.toMatch(/for (insert|update|delete|all)\b/i);
    expect(code).toContain('revoke all on public.training_session_tombstones from anon, authenticated');
    expect(code).toContain('grant select on public.training_session_tombstones to authenticated');
    expect(code).not.toMatch(/grant (insert|update|delete|all)/i);
  });

  it('die Trigger können ein Löschen oder Anlegen nie verhindern', () => {
    expect(code.match(/exception when others then\s+null;/g)).toHaveLength(3);
    expect(code).toMatch(/after delete on public\.dogs/);
    expect(code).toMatch(/after delete on public\.training_sessions/);
    expect(code).toMatch(/after insert on public\.training_sessions/);
    expect(code).not.toMatch(/before (delete|insert|update) on/i);
    expect(code).toMatch(/return old;/);
    expect(code).toMatch(/return new;/);
  });

  it('schreibt keinen Vermerk, wenn das Konto selbst gelöscht wird, und läuft mit festem Suchpfad', () => {
    expect(code).toMatch(/where exists \(select 1 from auth\.users u where u\.id = old\.owner_id\)/);
    // Hund gelöscht (Kaskade): kein Vermerk, ein gemeinsamer Spaziergang bleibt auf den Geräten stehen.
    expect(code).toMatch(/and exists \(select 1 from public\.dogs d where d\.id = old\.dog_id\)/);
    // Aufräumen nur nach einem geschriebenen Vermerk.
    expect(code).toMatch(/if found then\s+delete from public\.training_session_tombstones/);
    expect(code.match(/security definer\s+set search_path = public, pg_temp/g)).toHaveLength(3);
    expect(code.match(/revoke all on function public\.training_session_(note_deleted|clear_deleted|tombstones_dog_deleted)\(\) from public, anon, authenticated/g)).toHaveLength(3);
  });

  it('ist wiederholbar (zweimal ausführen schadet nicht)', () => {
    expect(code).toContain('create table if not exists');
    expect(code).toContain('create index if not exists');
    expect(code.match(/drop trigger if exists/g)).toHaveLength(3);
    expect(code).toContain('add column if not exists dog_id uuid');
    expect(code).toContain('drop policy if exists');
    expect(code.match(/create or replace function/g)).toHaveLength(3);
  });

  it('Hund löschen in der App (Sitzungen zuerst direkt): frische Vermerke dieses Hundes verschwinden, ältere bleiben', () => {
    expect(code).toMatch(/insert into public\.training_session_tombstones \(session_id, owner_id, kind, dog_id\)\s+select old\.id, old\.owner_id, old\.type, old\.dog_id/);
    expect(code).toMatch(/where dog_id = old\.id and deleted_at > now\(\) - interval '10 minutes'/);
  });
});
