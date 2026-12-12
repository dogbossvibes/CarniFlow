import { fetchWebAccess, isPublicWebPath, parseWebAccess, webGate } from '../webAccess';

jest.mock('@/lib/supabase', () => ({ supabase: {} }));

const base = { signedIn: true, sessionLoading: false, pathname: '/groups/exam/ground' } as const;
const NONE = { club: false, trainer: false };

describe('Browser nur für Vereine und Trainer:innen', () => {
  it('zeigt den Browser nur mit bestätigtem Zugang', () => {
    expect(webGate({ ...base, access: { club: true, trainer: false } })).toBe('app');
    expect(webGate({ ...base, access: { club: false, trainer: true } })).toBe('app');
    expect(webGate({ ...base, access: NONE })).toBe('clubOnly');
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
  it('Datenexport für jedes angemeldete Konto, auch ohne Vereinszugang', () => {
    expect(webGate({ ...base, pathname: '/meine-daten', access: NONE })).toBe('app');
    expect(webGate({ ...base, pathname: '/meine-daten', access: 'loading' })).toBe('app');
    expect(webGate({ ...base, signedIn: false, pathname: '/meine-daten', access: 'loading' })).toBe('login');
    expect(webGate({ ...base, pathname: '/meine-datenx', access: NONE })).toBe('clubOnly');
  });
  it('ohne Zugang auch Startseite und Hinweisseite gesperrt', () => {
    expect(webGate({ ...base, pathname: '/', access: NONE })).toBe('clubOnly');
    expect(webGate({ ...base, pathname: '/web-only', access: NONE })).toBe('clubOnly');
    expect(webGate({ ...base, sessionLoading: true, access: 'loading' })).toBe('checking');
  });
  it('liest die Serverantwort streng; Unklares sperrt', () => {
    expect(parseWebAccess({ version: 2, club: true, trainer: false })).toEqual({ club: true, trainer: false });
    expect(parseWebAccess({ version: 2, club: false, trainer: true })).toEqual({ club: false, trainer: true });
    expect(parseWebAccess({ version: 1, serverNowMs: 1, allowed: true })).toEqual({ club: true, trainer: false });
    expect(parseWebAccess({ version: 1, serverNowMs: 1, allowed: false })).toEqual(NONE);
    for (const bad of [null, [], {}, { version: 2, allowed: true }, { version: 2, club: 'true', trainer: false }, { version: 1, allowed: 'true' }]) {
      expect(() => parseWebAccess(bad)).toThrow();
    }
  });
  it('fragt den Server; Fehler sperren, alter Server nutzt die Vereinsregel', async () => {
    const rpc = jest.fn(async () => ({ data: { version: 2, club: false, trainer: true }, error: null }));
    await expect(fetchWebAccess({ rpc })).resolves.toEqual({ club: false, trainer: true });
    expect(rpc).toHaveBeenCalledWith('web_access_v2');
    const old = jest.fn(async (fn: string) => fn === 'web_access_v2'
      ? { data: null, error: { code: 'PGRST202' } }
      : { data: { version: 1, serverNowMs: 1, allowed: true }, error: null });
    await expect(fetchWebAccess({ rpc: old })).resolves.toEqual({ club: true, trainer: false });
    await expect(fetchWebAccess({ rpc: async () => ({ data: null, error: { message: 'x' } }) })).rejects.toThrow();
  });
});
