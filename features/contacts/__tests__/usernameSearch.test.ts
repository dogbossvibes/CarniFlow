import { readFileSync } from 'fs';
import { searchUsernames, USERNAME_SEARCH_MIN_LENGTH } from '@/services/contactService';
import { deriveUsernameSearchState } from '../useUsernameSearch';

const mockRpc = jest.fn();
jest.mock('@/lib/supabase', () => ({ supabase: { rpc: (...args: unknown[]) => mockRpc(...args) } }));
jest.mock('@/services/connectionService', () => ({ listConnections: jest.fn() }));

describe('searchUsernames', () => {
  beforeEach(() => mockRpc.mockReset());

  it('sucht erst ab 3 Zeichen und ohne führendes @', async () => {
    expect(USERNAME_SEARCH_MIN_LENGTH).toBe(3);
    await expect(searchUsernames('@ne')).resolves.toEqual({ status: 'ok', data: [] });
    expect(mockRpc).not.toHaveBeenCalled();
    mockRpc.mockResolvedValue({ data: [], error: null });
    await searchUsernames('  @@NeB ');
    expect(mockRpc).toHaveBeenCalledWith('contact_username_search', { p_query: 'neb' });
  });

  it('liefert nur Benutzername und Anzeigename', async () => {
    mockRpc.mockResolvedValue({
      data: [
        { username: 'nebelfalter', display_name: 'Nina', email: 'x@example.test' },
        { username: 'nebulus', display_name: '  ' },
        { username: null, display_name: 'ohne Namen' },
      ],
      error: null,
    });
    await expect(searchUsernames('neb')).resolves.toEqual({
      status: 'ok',
      data: [{ username: 'nebelfalter', displayName: 'Nina' }, { username: 'nebulus', displayName: null }],
    });
  });

  it('unterscheidet Limit und Fehler', async () => {
    mockRpc.mockResolvedValue({ data: null, error: { message: 'contact_search_rate_limited' } });
    await expect(searchUsernames('neb')).resolves.toEqual({ status: 'rate_limited' });
    mockRpc.mockResolvedValue({ data: null, error: { message: 'network' } });
    await expect(searchUsernames('neb')).resolves.toEqual({ status: 'failed' });
    mockRpc.mockResolvedValue({ data: null, error: null });
    await expect(searchUsernames('neb')).resolves.toEqual({ status: 'failed' });
  });
});

describe('deriveUsernameSearchState', () => {
  const ok = (usernames: string[]) => ({ status: 'ok' as const, data: usernames.map(username => ({ username, displayName: null })) });

  it('zeigt Hinweis bei leerer oder kurzer Eingabe', () => {
    expect(deriveUsernameSearchState('', null)).toEqual({ phase: 'empty' });
    expect(deriveUsernameSearchState('n', null)).toEqual({ phase: 'short', missing: 2 });
    expect(deriveUsernameSearchState('ne', null)).toEqual({ phase: 'short', missing: 1 });
  });

  it('wartet auf die Antwort zur aktuellen Eingabe', () => {
    expect(deriveUsernameSearchState('neb', null)).toEqual({ phase: 'loading' });
    expect(deriveUsernameSearchState('nebe', { query: 'neb', outcome: ok(['nebel']) })).toEqual({ phase: 'loading' });
  });

  it('zeigt Treffer, keine Treffer, Limit und Fehler', () => {
    expect(deriveUsernameSearchState('neb', { query: 'neb', outcome: ok(['nebel']) }))
      .toEqual({ phase: 'results', results: [{ username: 'nebel', displayName: null }] });
    expect(deriveUsernameSearchState('neb', { query: 'neb', outcome: ok([]) })).toEqual({ phase: 'none' });
    expect(deriveUsernameSearchState('neb', { query: 'neb', outcome: { status: 'rate_limited' } })).toEqual({ phase: 'rate_limited' });
    expect(deriveUsernameSearchState('neb', { query: 'neb', outcome: { status: 'failed' } })).toEqual({ phase: 'failed' });
  });
});

describe('Migration contact_username_search (statischer Vertrag)', () => {
  // Wirkung: supabase/local/contact_username_search_cases.sql.
  const sql = readFileSync('supabase/migrations/20261209130000_contact_username_search.sql', 'utf8').replace(/--.*$/gm, '');

  it('ändert und löscht keine bestehenden Daten', () => {
    expect(sql).not.toMatch(/\b(drop\s|truncate|delete\s+from|alter\s+table\s+public\.(?!contact_search_quota)|update\s+public\.(?!contact_search_quota))/i);
    expect(sql.match(/create table[^(]+/gi)).toEqual(['create table if not exists public.contact_search_quota ']);
  });

  it('nur für angemeldete Konten, SECURITY DEFINER mit festem search_path', () => {
    expect(sql).toContain('security definer\nset search_path = pg_catalog, public');
    expect(sql).toContain('revoke all on function public.contact_username_search(text) from public, anon;');
    expect(sql.match(/grant [^;]+;/g)).toEqual(['grant execute on function public.contact_username_search(text) to authenticated;']);
    expect(sql).toContain('revoke all on public.contact_search_quota from anon, authenticated;');
  });

  it('liefert nur Benutzername und Anzeigename, mit Schalter, ohne Blockierte und sich selbst', () => {
    expect(sql).toContain('returns table (username text, display_name text)');
    expect(sql).not.toMatch(/email/i);
    expect(sql).toContain('and p.contact_requests_by_username');
    expect(sql).toContain('and p.id <> v_uid');
    expect(sql).toContain('(b.blocker_id = v_uid and b.blocked_id = p.id)');
    expect(sql).toContain('(b.blocker_id = p.id and b.blocked_id = v_uid)');
    expect(sql).toContain('limit 10;');
  });

  it('hat ein Minuten- und Tageslimit', () => {
    expect(sql).toContain('v_quota.minute_count >= 30 or v_quota.day_count >= 300');
    expect(sql).toContain("raise exception 'contact_search_rate_limited'");
  });
});
