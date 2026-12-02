// Bereiche, die es im Browser gibt: Gruppen mit Prüfungs- und Geländeplaner, Anmeldung, Rechtliches.
const ALLOWED = ['/groups', '/login', '/auth/', '/web-only', '/terms', '/privacy'];
// Gruppenbereiche mit Aufnahme, Live-Teilen oder Übergabe von Fährten bleiben in der App.
const APP_ONLY = ['/groups/session', '/groups/track', '/groups/handover', '/groups/evaluation'];

const under = (pathname: string, p: string) => pathname === p || pathname.startsWith(p.endsWith('/') ? p : `${p}/`);

export function isWebAllowed(pathname: string): boolean {
  if (pathname === '/' || pathname === '') return true;
  if (APP_ONLY.some(p => under(pathname, p))) return false;
  return ALLOWED.some(p => under(pathname, p));
}

/** Wohin eine gesperrte Seite im Browser führt: die App-Startseite (z. B. nach dem Anmelden) zum Planer. */
export function webFallback(pathname: string): '/groups' | '/web-only' {
  return pathname === '/home' ? '/groups' : '/web-only';
}
