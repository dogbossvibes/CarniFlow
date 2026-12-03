import { fetchWebAccess, isPublicWebPath, parseWebAccess, webGate } from '../webAccess';

jest.mock('@/lib/supabase', () => ({ supabase: {} }));

const base = { signedIn: true, sessionLoading: false, pathname: '/groups/exam/ground' } as const;

describe('Browser-Planer nur für Vereine', () => {
  it('zeigt den Planer nur mit bestätigtem Vereinszugang', () => {
    expect(webGate({ ...base, access: 'allowed' })).toBe('app');
    expect(webGate({ ...base, access: 'denied' })).toBe('clubOnly');
    expect(webGate({ ...base, access: 'loading' })).toBe('checking');
    expect(webGate({ ...base, access: 'error' })).toBe('error');
  });
  it('ohne Anmeldung nur Anmeldung und Rechtliches', () => {
    expect(webGate({ ...base, signedIn: false, access: 'loading' })).toBe('login');
    expect(webGate({ ...base, signedIn: false, pathname: '/groups', access: 'loading' })).toBe('login');
    for (const p of ['/login', '/auth/callback', '/terms', '/privacy']) {
      expect(webGate({ ...base, signedIn: false, pathname: p, access: 'loading' })).toBe('app');
      expect(isPublicWebPath(p)).toBe(true);
    }
    expect(isPublicWebPath('/groups')).toBe(false);
    expect(isPublicWebPath('/loginx')).toBe(false);
  });
  it('ohne Vereinszugang auch Startseite und Hinweisseite gesperrt', () => {
    expect(webGate({ ...base, pathname: '/', access: 'denied' })).toBe('clubOnly');
    expect(webGate({ ...base, pathname: '/web-only', access: 'denied' })).toBe('clubOnly');
    expect(webGate({ ...base, sessionLoading: true, access: 'loading' })).toBe('checking');
  });
  it('liest die Serverantwort streng; Unklares sperrt', () => {
    expect(parseWebAccess({ version: 1, serverNowMs: 1, allowed: true })).toBe('allowed');
    expect(parseWebAccess({ version: 1, serverNowMs: 1, allowed: false })).toBe('denied');
    for (const bad of [null, [], {}, { version: 2, allowed: true }, { version: 1, allowed: 'true' }]) {
      expect(() => parseWebAccess(bad)).toThrow();
    }
  });
  it('fragt den Server; Fehler sperren', async () => {
    const rpc = jest.fn(async () => ({ data: { version: 1, serverNowMs: 1, allowed: true }, error: null }));
    await expect(fetchWebAccess({ rpc })).resolves.toBe('allowed');
    expect(rpc).toHaveBeenCalledWith('club_web_access_v1');
    await expect(fetchWebAccess({ rpc: async () => ({ data: null, error: { message: 'x' } }) })).rejects.toThrow();
  });
});
