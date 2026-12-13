// Bereiche, die es im Browser gibt. Vereins-Planer (Gruppen mit Prüfungs- und Geländeplaner) für
// Vereine, Trainer Hub für Leitung und Trainer:innen, dazu Anmeldung und Rechtliches.
// /meine-daten: «Meine Daten herunterladen» (Datenexport), für jedes angemeldete Konto.
// /zahlen: Seite des ANYVO-Teams; der Server gibt Zahlen nur an app_admins heraus.
const COMMON = ['/login', '/auth/', '/web-only', '/terms', '/privacy', '/meine-daten', '/zahlen'];
const CLUB = ['/groups'];
// Trainer Hub: eigener Bildschirm; Trainingstage anlegen/ansehen und Anwesenheit nutzen die
// bestehenden Seiten (der Server prüft die Rechte).
const TRAINER = ['/trainer-web', '/groups/plan', '/trainer/attendance'];
// Gruppenbereiche mit Aufnahme, Live-Teilen oder Übergabe von Fährten bleiben in der App.
const APP_ONLY = ['/groups/session', '/groups/track', '/groups/handover', '/groups/evaluation'];

/** Welche Bereiche das Konto im Browser öffnen darf (Server: web_access_v2). */
export interface WebAreas { club: boolean; trainer: boolean }
const CLUB_ONLY: WebAreas = { club: true, trainer: false };

const under = (pathname: string, p: string) => pathname === p || pathname.startsWith(p.endsWith('/') ? p : `${p}/`);

export function isWebAllowed(pathname: string, areas: WebAreas = CLUB_ONLY): boolean {
  if (pathname === '/' || pathname === '') return true;
  if (APP_ONLY.some(p => under(pathname, p))) return false;
  if (COMMON.some(p => under(pathname, p))) return true;
  if (areas.club && CLUB.some(p => under(pathname, p))) return true;
  return areas.trainer && TRAINER.some(p => under(pathname, p));
}

/**
 * Wohin eine gesperrte Seite im Browser führt: die App-Startseite (z. B. nach dem Anmelden) zum
 * Vereins-Planer bzw. Trainer Hub, eine Gruppenseite ohne Vereinszugang zum Trainer Hub.
 */
export function webFallback(pathname: string, areas: WebAreas = CLUB_ONLY): '/groups' | '/trainer-web' | '/web-only' {
  if (pathname === '/home') return areas.club ? '/groups' : areas.trainer ? '/trainer-web' : '/web-only';
  if (areas.trainer && !areas.club && under(pathname, '/groups')) return '/trainer-web';
  return '/web-only';
}
