import { isWebAllowed, webFallback } from '../webRoutes';

describe('isWebAllowed', () => {
  it('lässt Planer, Anmeldung und Rechtliches zu', () => {
    for (const p of ['/', '/groups', '/groups/abc', '/groups/exam/ground', '/groups/plan/1', '/groups/join', '/login', '/auth/callback', '/web-only', '/terms', '/privacy']) {
      expect(isWebAllowed(p)).toBe(true);
    }
  });
  it('sperrt App-Bereiche und Namensähnliche', () => {
    for (const p of ['/home', '/track/legen', '/dog/1', '/groupsX', '/sync', '/authx', '/mantrail/run', '/groups/session', '/groups/track/1', '/groups/handover', '/groups/evaluation/x']) {
      expect(isWebAllowed(p)).toBe(false);
    }
  });
  it('führt nach dem Anmelden zum Planer, sonst zum Hinweis', () => {
    expect(webFallback('/home')).toBe('/groups');
    expect(webFallback('/track/legen')).toBe('/web-only');
  });
});
