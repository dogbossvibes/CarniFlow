import { supabase } from '@/lib/supabase';

// Browser-Planer nur für Vereine: Der Server entscheidet (club_web_access_v1), ob dieses Konto
// die Browser-Ansicht öffnen darf. Bei jedem Fehler bleibt der Browser zu (fail closed).

export type WebAccess = 'allowed' | 'denied';
type RpcClient = { rpc: (fn: string, args?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: unknown }> };

export function parseWebAccess(data: unknown): WebAccess {
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('WEB_ACCESS_INVALID');
  const r = data as Record<string, unknown>;
  if (r.version !== 1 || typeof r.allowed !== 'boolean') throw new Error('WEB_ACCESS_INVALID');
  return r.allowed ? 'allowed' : 'denied';
}

export async function fetchWebAccess(client: RpcClient = supabase as unknown as RpcClient): Promise<WebAccess> {
  const { data, error } = await client.rpc('club_web_access_v1');
  if (error) throw new Error('WEB_ACCESS_FAILED');
  return parseWebAccess(data);
}

/** Ohne Anmeldung und ohne Vereinszugang erreichbar: Anmeldung, Anmelde-Links, Rechtliches. */
const PUBLIC = ['/login', '/auth/', '/terms', '/privacy'];
export const isPublicWebPath = (pathname: string) =>
  PUBLIC.some(p => pathname === p || pathname.startsWith(p.endsWith('/') ? p : `${p}/`));

export type WebGate = 'app' | 'login' | 'checking' | 'clubOnly' | 'error';

/**
 * Was der Browser zeigen darf. Ohne bestätigten Vereinszugang werden keine Gruppen-, Prüfungs-
 * oder Geländeseiten gezeigt (und damit keine Daten geladen).
 */
export function webGate(input: { signedIn: boolean; sessionLoading: boolean; pathname: string; access: WebAccess | 'loading' | 'error' }): WebGate {
  if (isPublicWebPath(input.pathname)) return 'app';
  if (input.sessionLoading) return 'checking';
  if (!input.signedIn) return input.pathname === '/' || input.pathname === '' ? 'app' : 'login';
  if (input.access === 'loading') return 'checking';
  if (input.access === 'error') return 'error';
  return input.access === 'allowed' ? 'app' : 'clubOnly';
}
