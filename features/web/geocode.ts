// Ortssuche für den Fährtengelände-Planer (Browser und App). Es geht nur der eingegebene Suchbegriff hinaus, nie Konto-
// oder Hundedaten. Schweiz: swisstopo (frei nutzbar, darf beim Tippen fragen). Ausserhalb der
// Schweiz: OpenStreetMap Nominatim, laut Nutzungsregeln nur auf ausdrücklichen Wunsch (Enter),
// höchstens 1 Anfrage pro Sekunde und mit Quellenangabe.

export type Place = { id: string; label: string; detail: string | null; lat: number; lng: number; source: 'swisstopo' | 'osm' };

export const SWISSTOPO_SEARCH = 'https://api3.geo.admin.ch/rest/services/api/SearchServer';
export const NOMINATIM_SEARCH = 'https://nominatim.openstreetmap.org/search';
/** Kürzer ist kein sinnvoller Ort; länger lehnt swisstopo ab (max. 10 Wörter). */
export const MIN_QUERY = 2;
const MAX_QUERY = 100;

const finite = (v: unknown): number | null => {
  const n = typeof v === 'string' ? Number(v) : v;
  return typeof n === 'number' && Number.isFinite(n) ? n : null;
};
const inRange = (lat: number, lng: number) => Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
/** swisstopo liefert das Label mit <b>-Tags. */
export const stripTags = (v: string) => v.replace(/<[^>]*>/g, '').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();

export function cleanQuery(q: string): string {
  return q.replace(/\s+/g, ' ').trim().split(' ').slice(0, 10).join(' ').slice(0, MAX_QUERY);
}

export function swisstopoUrl(q: string): string {
  const p = new URLSearchParams({ searchText: cleanQuery(q), type: 'locations', sr: '4326', limit: '6', origins: 'zipcode,gg25,gazetteer,address' });
  return `${SWISSTOPO_SEARCH}?${p.toString()}`;
}
export function nominatimUrl(q: string, lang: string): string {
  const p = new URLSearchParams({ q: cleanQuery(q), format: 'jsonv2', limit: '5', countrycodes: 'de,at,li,fr,it', 'accept-language': lang });
  return `${NOMINATIM_SEARCH}?${p.toString()}`;
}

export function parseSwisstopo(data: unknown): Place[] {
  const results = (data as { results?: unknown })?.results;
  if (!Array.isArray(results)) return [];
  const out: Place[] = [];
  for (const r of results) {
    const a = (r as { attrs?: Record<string, unknown> })?.attrs;
    if (!a) continue;
    const lat = finite(a.lat), lng = finite(a.lon);
    const label = typeof a.label === 'string' ? stripTags(a.label) : '';
    if (lat === null || lng === null || !inRange(lat, lng) || !label) continue;
    out.push({ id: `ch:${String((r as { id?: unknown }).id ?? out.length)}`, label, detail: null, lat, lng, source: 'swisstopo' });
  }
  return out;
}

export function parseNominatim(data: unknown): Place[] {
  if (!Array.isArray(data)) return [];
  const out: Place[] = [];
  for (const r of data as Record<string, unknown>[]) {
    const lat = finite(r?.lat), lng = finite(r?.lon);
    const full = typeof r?.display_name === 'string' ? r.display_name : '';
    if (lat === null || lng === null || !inRange(lat, lng) || !full) continue;
    const [head, ...rest] = full.split(',').map(x => x.trim());
    out.push({ id: `osm:${String(r.place_id ?? out.length)}`, label: (typeof r.name === 'string' && r.name) || head, detail: rest.slice(0, 3).join(', ') || null, lat, lng, source: 'osm' });
  }
  return out;
}

type Fetch = (url: string, init?: { signal?: AbortSignal; headers?: Record<string, string> }) => Promise<{ ok: boolean; json: () => Promise<unknown> }>;
export const APP_USER_AGENT = 'ANYVO-App (https://anyvo.app)';
let lastOsm = 0;

/** Sucht Orte. full = auch ausserhalb der Schweiz (nur nach Enter, Nominatim-Regel). */
export async function searchPlaces(q: string, opts: { full?: boolean; lang?: string; signal?: AbortSignal; fetcher?: Fetch; now?: () => number; app?: boolean } = {}): Promise<Place[]> {
  const query = cleanQuery(q);
  if (query.length < MIN_QUERY) return [];
  const fetcher = opts.fetcher ?? (globalThis.fetch as unknown as Fetch);
  const now = opts.now ?? Date.now;
  const get = async (url: string, parse: (d: unknown) => Place[]) => {
    try {
      // In der App sendet fetch keinen Browser-Referer: Nominatim verlangt dann eine eigene Kennung
      // der Anwendung (nur der App-Name, keine Personen- oder Gerätedaten).
      const headers: Record<string, string> = opts.app ? { Accept: 'application/json', 'User-Agent': APP_USER_AGENT } : { Accept: 'application/json' };
      const r = await fetcher(url, { signal: opts.signal, headers });
      return r.ok ? parse(await r.json()) : [];
    } catch { return []; }
  };
  const ch = get(swisstopoUrl(query), parseSwisstopo);
  let osm: Promise<Place[]> = Promise.resolve([]);
  if (opts.full && now() - lastOsm >= 1000) {
    lastOsm = now();
    osm = get(nominatimUrl(query, opts.lang ?? 'de'), parseNominatim);
  }
  const [a, b] = await Promise.all([ch, osm]);
  return [...a, ...b].slice(0, 8);
}
