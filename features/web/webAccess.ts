import { supabase } from '@/lib/supabase';
import type { WebAreas } from './webRoutes';

// Browser nur für Vereine (Vereins-Planer) und für Leitung/Trainer:innen (Trainer Hub). Der
// Server entscheidet (web_access_v2, ältere Server: club_web_access_v1). Bei jedem Fehler bleibt
// der Browser zu (fail closed).

export type WebAccess = WebAreas;
type RpcClient = { rpc: (fn: string, args?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: unknown }> };

export function parseWebAccess(data: unknown): WebAccess {
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('WEB_ACCESS_INVALID');
  const r = data as Record<string, unknown>;
  if (r.version === 2 && typeof r.club === 'boolean' && typeof r.trainer === 'boolean') return { club: r.club, trainer: r.trainer };
  if (r.version === 1 && typeof r.allowed === 'boolean') return { club: r.allowed, trainer: false };
  throw new Error('WEB_ACCESS_INVALID');
}

/** Fehlt web_access_v2 noch auf dem Server (PostgREST PGRST202), gilt die alte Vereinsregel. */
const missingFunction = (error: unknown) =>
  !!error && typeof error === 'object' && (error as { code?: unknown }).code === 'PGRST202';

export async function fetchWebAccess(client: RpcClient = supabase as unknown as RpcClient): Promise<WebAccess> {
  const v2 = await client.rpc('web_access_v2');
  if (!v2.error) return parseWebAccess(v2.data);
  if (!missingFunction(v2.error)) throw new Error('WEB_ACCESS_FAILED');
  const { data, error } = await client.rpc('club_web_access_v1');
  if (error) throw new Error('WEB_ACCESS_FAILED');
  return parseWebAccess(data);
}

/** Ohne Anmeldung und ohne Zugang erreichbar: Anmeldung, Anmelde-Links, Rechtliches. */
const PUBLIC = ['/login', '/auth/', '/terms', '/privacy'];
export const isPublicWebPath = (pathname: string) =>
  PUBLIC.some(p => pathname === p || pathname.startsWith(p.endsWith('/') ? p : `${p}/`));

export type WebGate = 'app' | 'login' | 'checking' | 'clubOnly' | 'error';

/**
 * Was der Browser zeigen darf. Ohne bestätigten Zugang werden keine Gruppen-, Prüfungs-,
 * Gelände- oder Trainer-Seiten gezeigt (und damit keine Daten geladen).
 */
export function webGate(input: { signedIn: boolean; sessionLoading: boolean; pathname: string; access: WebAccess | 'loading' | 'error' }): WebGate {
  if (isPublicWebPath(input.pathname)) return 'app';
  if (input.sessionLoading) return 'checking';
  if (!input.signedIn) return input.pathname === '/' || input.pathname === '' ? 'app' : 'login';
  // Datenexport (DSGVO Art. 15/20) steht jedem angemeldeten Konto offen, auch ohne Vereinszugang.
  if (input.pathname === '/meine-daten') return 'app';
  if (input.access === 'loading') return 'checking';
  if (input.access === 'error') return 'error';
  return input.access.club || input.access.trainer ? 'app' : 'clubOnly';
}
