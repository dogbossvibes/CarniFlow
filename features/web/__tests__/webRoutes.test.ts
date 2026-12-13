import { isWebAllowed, webFallback } from '../webRoutes';

const CLUB = { club: true, trainer: false };
const TRAINER = { club: false, trainer: true };
const BOTH = { club: true, trainer: true };

describe('isWebAllowed', () => {
  it('lässt Planer, Anmeldung und Rechtliches zu (Verein)', () => {
    for (const p of ['/', '/groups', '/groups/abc', '/groups/exam/ground', '/groups/plan/1', '/groups/join', '/login', '/auth/callback', '/web-only', '/terms', '/privacy', '/meine-daten']) {
      expect(isWebAllowed(p)).toBe(true);
      expect(isWebAllowed(p, CLUB)).toBe(true);
    }
    expect(isWebAllowed('/trainer-web', CLUB)).toBe(false);
  });
  it('sperrt App-Bereiche und Namensähnliche', () => {
    for (const p of ['/home', '/track/legen', '/dog/1', '/groupsX', '/sync', '/authx', '/mantrail/run', '/groups/session', '/groups/track/1', '/groups/handover', '/groups/evaluation/x', '/trainer/announce', '/trainer-webx']) {
      expect(isWebAllowed(p, BOTH)).toBe(false);
    }
  });
  it('Trainer:innen ohne Verein: Trainer Hub, Trainingstage und Anwesenheit, keine Vereinsseiten', () => {
    for (const p of ['/trainer-web', '/trainer-web/course', '/groups/plan/1', '/groups/plan/edit', '/trainer/attendance', '/login']) {
      expect(isWebAllowed(p, TRAINER)).toBe(true);
    }
    for (const p of ['/groups', '/groups/abc', '/groups/exam/ground', '/groups/join']) {
      expect(isWebAllowed(p, TRAINER)).toBe(false);
    }
  });
  it('führt nach dem Anmelden zum passenden Bereich, sonst zum Hinweis', () => {
    expect(webFallback('/home')).toBe('/groups');
    expect(webFallback('/home', BOTH)).toBe('/groups');
    expect(webFallback('/home', TRAINER)).toBe('/trainer-web');
    expect(webFallback('/groups/abc', TRAINER)).toBe('/trainer-web');
    expect(webFallback('/track/legen')).toBe('/web-only');
    expect(webFallback('/track/legen', TRAINER)).toBe('/web-only');
  });
});
