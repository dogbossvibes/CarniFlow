import { createRateLimiter, scrubBreadcrumb, scrubEvent, scrubText, scrubValue } from '@/lib/monitoringScrub';

describe('scrubText', () => {
  it('entfernt E-Mail, Token, Kennungen, Koordinaten und lange Nummern', () => {
    const out = scrubText(
      'User anna.muster@example.ch dog 3f2b6a1e-1c2d-4e5f-8a9b-0c1d2e3f4a5b at 47.376887, 8.541694 chip 756 0981 2345 678 '
      + 'Bearer abcdefghijklmnop eyJhbGciOi.eyJzdWIiOiIx.c2lnbmF0dXJl',
    );
    expect(out).not.toMatch(/anna|example\.ch/);
    expect(out).not.toMatch(/3f2b6a1e/);
    expect(out).not.toMatch(/47\.3768|8\.5416/);
    expect(out).not.toMatch(/0981/);
    expect(out).not.toMatch(/abcdefghijklmnop|eyJhbGci/);
    expect(out).toContain('[email]');
    expect(out).toContain('[id]');
  });

  it('kürzt URLs auf den Pfad (Supabase-Filter enthalten Werte)', () => {
    expect(scrubText('GET https://x.supabase.co/rest/v1/dogs?name=eq.Malu&select=* failed'))
      .toBe('GET https://x.supabase.co/rest/v1/dogs failed');
  });

  it('lässt normale Fehlertexte lesbar', () => {
    expect(scrubText('Network request failed (status 503)')).toBe('Network request failed (status 503)');
  });
});

describe('scrubValue', () => {
  it('bereinigt verschachtelte Werte und übersteht Zyklen', () => {
    const a: Record<string, unknown> = { mail: 'x@y.ch', list: ['ok', 'z@w.de'], n: 3 };
    a.self = a;
    const out = scrubValue(a) as Record<string, unknown>;
    expect(out.mail).toBe('[email]');
    expect(out.list).toEqual(['ok', '[email]']);
    expect(out.n).toBe(3);
    expect(out.self).toBe('[gekürzt]');
  });
});

describe('scrubBreadcrumb', () => {
  it('verwirft Konsolen- und Berührungs-Brotkrumen', () => {
    expect(scrubBreadcrumb({ category: 'console', message: 'Hund Malu gespeichert' })).toBeNull();
    expect(scrubBreadcrumb({ category: 'touch', message: 'Malu' })).toBeNull();
  });
  it('kürzt URLs in HTTP-Brotkrumen', () => {
    const out = scrubBreadcrumb({ category: 'fetch', data: { url: 'https://x.io/a?email=eq.a@b.ch', status_code: 400 } });
    expect(out?.data).toEqual({ url: 'https://x.io/a', status_code: 400 });
  });
});

describe('scrubEvent', () => {
  it('entfernt Nutzer, Cookies, Header und bereinigt Meldungen', () => {
    const out = scrubEvent({
      user: { id: 'u1', email: 'a@b.ch', ip_address: '1.2.3.4' },
      message: 'fehler für a@b.ch',
      request: { url: 'https://x.io/p?token=abc', cookies: 'c', headers: { a: 'b' }, data: 'body' },
      exception: { values: [{ type: 'Error', value: 'duplicate key (email)=(a@b.ch)', stacktrace: { frames: [] } }] },
      extra: { note: 'tel +41 79 123 45 67' },
      breadcrumbs: [{ category: 'console', message: 'x' }, { category: 'navigation', message: 'to /dog/3f2b6a1e-1c2d-4e5f-8a9b-0c1d2e3f4a5b' }],
    });
    expect(out.user).toBeUndefined();
    expect(out.message).toBe('fehler für [email]');
    expect(out.request).toEqual({ url: 'https://x.io/p' });
    expect(out.exception?.values?.[0].value).toBe('duplicate key (email)=([email])');
    expect(out.exception?.values?.[0].stacktrace).toEqual({ frames: [] });
    expect(out.extra).toEqual({ note: 'tel [nummer]' });
    expect(out.breadcrumbs).toEqual([{ category: 'navigation', message: 'to /dog/[id]' }]);
  });
});

describe('createRateLimiter', () => {
  it('lässt je Schlüssel nur einen Bericht pro Zeitfenster durch', () => {
    let t = 0;
    const allow = createRateLimiter(1000, () => t);
    expect(allow('sync')).toBe(true);
    expect(allow('sync')).toBe(false);
    expect(allow('track')).toBe(true);
    t = 1000;
    expect(allow('sync')).toBe(true);
  });
});
