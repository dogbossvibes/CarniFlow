// Orts- und Adresssuche (Browser und App: Fährtengelände, Strecke planen, Adressfelder). Es geht nur
// der eingegebene Suchbegriff hinaus, nie Konto-, Hunde- oder Standortdaten.
// • Schweiz: swisstopo (Bund, frei nutzbar, darf beim Tippen fragen).
// • Deutschland/Österreich: Geoapify (EU, gratis bis 3000 Anfragen/Tag), wenn ein Schlüssel in
//   EXPO_PUBLIC_GEOAPIFY_KEY steht. Darf beim Tippen fragen, verlangt «Powered by Geoapify».
// • Ohne Schlüssel: OpenStreetMap Nominatim, laut Nutzungsregeln nur auf ausdrücklichen Wunsch
//   (Enter/«Suchen»), höchstens 1 Anfrage pro Sekunde und mit Quellenangabe.

export type PlaceKind = 'address' | 'place';
export type Place = {
  id: string; label: string; detail: string | null; lat: number; lng: number;
  source: 'swisstopo' | 'osm' | 'geoapify';
  /** Text fürs Formularfeld, z. B. «Bahnhofstrasse 12, 9500 Wil SG». */
  text?: string;
  kind?: PlaceKind;
};
/** map = alles (auch Flurnamen), address = Adressen + Orte, locality = nur Orte und PLZ. */
export type SearchMode = 'map' | 'address' | 'locality';

export const SWISSTOPO_SEARCH = 'https://api3.geo.admin.ch/rest/services/api/SearchServer';
export const NOMINATIM_SEARCH = 'https://nominatim.openstreetmap.org/search';
export const GEOAPIFY_AUTOCOMPLETE = 'https://api.geoapify.com/v1/geocode/autocomplete';
/** Schlüssel nur aus der EAS-/Vercel-Umgebung; ohne Schlüssel bleibt alles wie bisher (Nominatim nach Enter). */
const GEOAPIFY_KEY = (process.env.EXPO_PUBLIC_GEOAPIFY_KEY ?? '').trim();
export const hasLiveAbroad = (key: string = GEOAPIFY_KEY) => key.length > 0;
/**
 * Geoapify lehnt ab (Tageslimit erreicht, Schlüssel gesperrt): Für diese Zeit sucht die App wie
 * ohne Schlüssel, also Ausland über OpenStreetMap nach «Suchen», und zeigt den Hinweis dazu.
 * Danach wird Geoapify wieder versucht (das Tageslimit setzt sich selbst zurück).
 */
export const ABROAD_BLOCK_MS = 10 * 60_000;
const ABROAD_DENIED = new Set([401, 402, 403, 429]);
let abroadBlockedUntil = 0;
export const abroadBlocked = (now: number = Date.now()) => now < abroadBlockedUntil;
/** Nur für Tests. */
export const resetAbroadBlock = () => { abroadBlockedUntil = 0; };
/** Geoapify erst ab 3 Zeichen: spart Anfragen (Tageslimit), kürzer trifft im Ausland kaum etwas. */
export const MIN_ABROAD_QUERY = 3;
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

const ORIGINS: Record<SearchMode, string> = { map: 'zipcode,gg25,gazetteer,address', address: 'address,zipcode,gg25', locality: 'zipcode,gg25' };
export function swisstopoUrl(q: string, mode: SearchMode = 'map'): string {
  const p = new URLSearchParams({ searchText: cleanQuery(q), type: 'locations', sr: '4326', limit: '6', origins: ORIGINS[mode] });
  return `${SWISSTOPO_SEARCH}?${p.toString()}`;
}
export function nominatimUrl(q: string, lang: string): string {
  const p = new URLSearchParams({ q: cleanQuery(q), format: 'jsonv2', limit: '5', countrycodes: 'de,at,li,fr,it', 'accept-language': lang });
  return `${NOMINATIM_SEARCH}?${p.toString()}`;
}

/** Zwei Buchstaben für Geoapify/Nominatim (gsw → de). */
export const apiLang = (lang: string | undefined) => {
  const l = (lang ?? 'de').slice(0, 2).toLowerCase();
  return ['de', 'en', 'fr', 'it'].includes(l) ? l : 'de';
};
export function geoapifyUrl(q: string, lang: string, key: string, mode: SearchMode = 'map'): string {
  const p = new URLSearchParams({ text: cleanQuery(q), format: 'json', limit: '5', lang: apiLang(lang), filter: `countrycode:${mode === 'map' ? 'de,at,li,fr,it' : 'de,at,li'}` });
  if (mode === 'locality') p.set('type', 'city');
  p.set('apiKey', key);
  return `${GEOAPIFY_AUTOCOMPLETE}?${p.toString()}`;
}

/** swisstopo-Label in Haupttext, Zusatz und Feldtext zerlegen (Formate je Herkunft, Stand 13.12.2026). */
export function splitSwisstopo(raw: string, origin: unknown): { label: string; detail: string | null; text: string; kind: PlaceKind } {
  const flat = stripTags(raw);
  if (origin === 'address') {
    // «Bahnhofstrasse 12 <b>8196 Wil ZH</b>»
    const m = raw.match(/^(.*?)<b>(.*?)<\/b>/);
    const street = m ? stripTags(m[1]) : '', town = m ? stripTags(m[2]) : '';
    if (street && town) return { label: street, detail: town, text: `${street}, ${town}`, kind: 'address' };
    return { label: flat, detail: null, text: flat, kind: 'address' };
  }
  if (origin === 'zipcode') {
    // «<b>8610 - Uster</b>»
    const t = flat.replace(/\s+-\s+/, ' ');
    return { label: t, detail: null, text: t, kind: 'place' };
  }
  if (origin === 'gazetteer') {
    // «<i>Ort</i> <b>Uster</b> (ZH) - Uster»
    const m = raw.match(/<i>(.*?)<\/i>\s*<b>(.*?)<\/b>(.*)$/);
    if (m) {
      const name = stripTags(m[2]), type = stripTags(m[1]), rest = stripTags(m[3]);
      if (name) return { label: name, detail: [type, rest].filter(Boolean).join(' · ') || null, text: name, kind: 'place' };
    }
  }
  return { label: flat, detail: null, text: flat, kind: 'place' };
}

export function parseSwisstopo(data: unknown): Place[] {
  const results = (data as { results?: unknown })?.results;
  if (!Array.isArray(results)) return [];
  const out: Place[] = [];
  for (const r of results) {
    const a = (r as { attrs?: Record<string, unknown> })?.attrs;
    if (!a) continue;
    const lat = finite(a.lat), lng = finite(a.lon);
    if (typeof a.label !== 'string' || lat === null || lng === null || !inRange(lat, lng)) continue;
    const { label, detail, text, kind } = splitSwisstopo(a.label, a.origin);
    if (!label) continue;
    out.push({ id: `ch:${String((r as { id?: unknown }).id ?? out.length)}`, label, detail, lat, lng, source: 'swisstopo', text, kind });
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
    const label = (typeof r.name === 'string' && r.name) || head;
    out.push({ id: `osm:${String(r.place_id ?? out.length)}`, label, detail: rest.slice(0, 3).join(', ') || null, lat, lng, source: 'osm', text: full.split(',').slice(0, 3).map(x => x.trim()).join(', '), kind: 'place' });
  }
  return out;
}

const escapeRe = (v: string) => v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const ADDRESS_TYPES = new Set(['building', 'street', 'amenity']);
export function parseGeoapify(data: unknown): Place[] {
  const results = (data as { results?: unknown })?.results;
  if (!Array.isArray(results)) return [];
  const out: Place[] = [];
  for (const r of results as Record<string, unknown>[]) {
    const lat = finite(r?.lat), lng = finite(r?.lon);
    if (lat === null || lng === null || !inRange(lat, lng)) continue;
    const str = (k: string) => (typeof r[k] === 'string' ? (r[k] as string).trim() : '');
    const line1 = str('address_line1') || str('name') || str('formatted');
    if (!line1) continue;
    const country = str('country');
    // «83026 Rosenheim, Deutschland» → «83026 Rosenheim» (Land steht schon im Zusatz der Liste)
    const line2 = country ? str('address_line2').replace(new RegExp(`,?\\s*${escapeRe(country)}$`), '').trim() : str('address_line2');
    const kind: PlaceKind = ADDRESS_TYPES.has(str('result_type')) ? 'address' : 'place';
    const town = [str('postcode'), str('city')].filter(Boolean).join(' ');
    const text = kind === 'address' ? [line1, line2].filter(Boolean).join(', ') : (town || line1);
    const detail = [line2 || null, country || null].filter(Boolean).join(', ') || null;
    out.push({ id: `ga:${str('place_id') || String(out.length)}`, label: line1, detail, lat, lng, source: 'geoapify', text, kind });
  }
  return out;
}

/** Schweiz zuerst, ausser die Eingabe sieht nach Ausland aus (5-stellige PLZ) oder die Schweiz hat nichts. */
export function mergePlaces(ch: Place[], abroad: Place[], query: string): Place[] {
  if (!abroad.length) return ch.slice(0, 8);
  if (!ch.length) return abroad.slice(0, 8);
  const abroadFirst = /(^|\D)\d{5}(\D|$)/.test(query) || /(deutschland|germany|österreich|osterreich|austria|allemagne|autriche|germania)/i.test(query);
  const a = ch.slice(0, 4), b = abroad.slice(0, 4);
  return (abroadFirst ? [...b, ...a] : [...a, ...b]).slice(0, 8);
}

type Fetch = (url: string, init?: { signal?: AbortSignal; headers?: Record<string, string> }) => Promise<{ ok: boolean; status?: number; json: () => Promise<unknown> }>;
export const APP_USER_AGENT = 'ANYVO-App (https://anyvo.app)';
/** Antwortet ein Suchdienst nicht, zählt er nach dieser Zeit als «keine Treffer». */
export const SEARCH_TIMEOUT_MS = 8000;
let lastOsm = 0;

/** Sucht Orte. full = auch ausserhalb der Schweiz (nur nach Enter, Nominatim-Regel). */
export async function searchPlaces(q: string, opts: { full?: boolean; lang?: string; signal?: AbortSignal; fetcher?: Fetch; now?: () => number; app?: boolean; mode?: SearchMode; geoapifyKey?: string; timeoutMs?: number } = {}): Promise<Place[]> {
  const query = cleanQuery(q);
  if (query.length < MIN_QUERY) return [];
  const fetcher = opts.fetcher ?? (globalThis.fetch as unknown as Fetch);
  const now = opts.now ?? Date.now;
  const get = async (url: string, parse: (d: unknown) => Place[], onDenied?: () => void) => {
    // Eigenes Abbruchsignal je Anfrage: bricht ab, wenn die Aufruferin abbricht ODER das
    // Zeitlimit erreicht ist. Jeder Dienst hat sein eigenes Limit, ein hängender Dienst
    // hält die Treffer des anderen nicht auf.
    const c = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const onAbort = () => c?.abort();
    if (opts.signal?.aborted) c?.abort(); else opts.signal?.addEventListener?.('abort', onAbort);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<Place[]>(resolve => { timer = setTimeout(() => { c?.abort(); resolve([]); }, opts.timeoutMs ?? SEARCH_TIMEOUT_MS); });
    const run = (async () => {
      try {
        // In der App sendet fetch keinen Browser-Referer: Nominatim verlangt dann eine eigene Kennung
        // der Anwendung (nur der App-Name, keine Personen- oder Gerätedaten).
        const headers: Record<string, string> = opts.app ? { Accept: 'application/json', 'User-Agent': APP_USER_AGENT } : { Accept: 'application/json' };
        const r = await fetcher(url, { signal: c?.signal ?? opts.signal, headers });
        if (!r.ok) { if (onDenied && ABROAD_DENIED.has(r.status ?? 0)) onDenied(); return []; }
        return parse(await r.json());
      } catch { return []; }
    })();
    try { return await Promise.race([run, timeout]); }
    finally { if (timer) clearTimeout(timer); opts.signal?.removeEventListener?.('abort', onAbort); }
  };
  const mode = opts.mode ?? 'map';
  const key = (opts.geoapifyKey ?? GEOAPIFY_KEY).trim();
  const ch = get(swisstopoUrl(query, mode), parseSwisstopo);
  let abroad: Promise<Place[]> = Promise.resolve([]);
  // OpenStreetMap nur auf ausdrücklichen Wunsch («Suchen») und höchstens 1 Anfrage pro Sekunde.
  const osm = (): Promise<Place[]> => {
    if (!opts.full || now() - lastOsm < 1000) return Promise.resolve([]);
    lastOsm = now();
    return get(nominatimUrl(query, apiLang(opts.lang)), parseNominatim);
  };
  if (hasLiveAbroad(key) && !abroadBlocked(now())) {
    if (query.length >= MIN_ABROAD_QUERY) {
      let denied = false;
      abroad = get(geoapifyUrl(query, opts.lang ?? 'de', key, mode), parseGeoapify, () => { denied = true; abroadBlockedUntil = now() + ABROAD_BLOCK_MS; })
        .then(res => (denied ? osm() : res));
    }
  } else {
    abroad = osm();
  }
  const [a, b] = await Promise.all([ch, abroad]);
  return mergePlaces(a, b, query);
}
