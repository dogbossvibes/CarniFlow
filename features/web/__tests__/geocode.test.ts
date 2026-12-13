import { cleanQuery, geoapifyUrl, mergePlaces, nominatimUrl, parseGeoapify, parseNominatim, parseSwisstopo, searchPlaces, stripTags, swisstopoUrl } from '../geocode';

const ch = { results: [
  { id: 1, attrs: { label: '<b>Kallnach</b> (BE)', lat: 47.02, lon: 7.23 } },
  { id: 2, attrs: { label: 'kaputt', lat: 'x', lon: 7 } },
] };
const osm = [{ place_id: 9, lat: '47.99', lon: '7.84', name: 'Freiburg im Breisgau', display_name: 'Freiburg im Breisgau, Baden-Württemberg, Deutschland' }];

describe('geocode', () => {
  it('liest swisstopo und OSM robust', () => {
    expect(stripTags('<b>A &amp; B</b>')).toBe('A & B');
    expect(parseSwisstopo(ch)).toEqual([{ id: 'ch:1', label: 'Kallnach (BE)', detail: null, lat: 47.02, lng: 7.23, source: 'swisstopo', text: 'Kallnach (BE)', kind: 'place' }]);
    expect(parseSwisstopo(null)).toEqual([]);
    expect(parseNominatim(osm)[0]).toMatchObject({ label: 'Freiburg im Breisgau', detail: 'Baden-Württemberg, Deutschland', lat: 47.99, source: 'osm' });
    expect(parseNominatim({})).toEqual([]);
  });

  it('schickt nur den Suchbegriff, gekürzt auf 10 Wörter', () => {
    expect(cleanQuery(' a  b ' + 'x '.repeat(20))).toBe('a b x x x x x x x x');
    const u = new URL(swisstopoUrl('Kallnach'));
    expect([...u.searchParams.keys()].sort()).toEqual(['limit', 'origins', 'searchText', 'sr', 'type']);
    expect(new URL(nominatimUrl('Freiburg', 'de')).searchParams.get('q')).toBe('Freiburg');
  });

  it('OSM nur bei voller Suche und höchstens einmal pro Sekunde', async () => {
    const urls: string[] = [];
    const fetcher = async (url: string) => { urls.push(url); return { ok: true, json: async () => (url.includes('nominatim') ? osm : ch) }; };
    let now = 10_000;
    const a = await searchPlaces('Kallnach', { fetcher, now: () => now });
    expect(a).toHaveLength(1); expect(urls.filter(u => u.includes('nominatim'))).toHaveLength(0);
    const b = await searchPlaces('Freiburg', { full: true, fetcher, now: () => now });
    expect(b.map(x => x.source)).toEqual(['swisstopo', 'osm']);
    await searchPlaces('Freiburg', { full: true, fetcher, now: () => now + 500 });
    expect(urls.filter(u => u.includes('nominatim'))).toHaveLength(1);
    now += 2000;
    expect(await searchPlaces('x', { fetcher })).toEqual([]);
    const failing = async () => { throw new Error('net'); };
    expect(await searchPlaces('Bern', { fetcher: failing as never })).toEqual([]);
  });

  it('App schickt eine App-Kennung ohne Personendaten, der Browser nicht', async () => {
    const seen: Record<string, string>[] = [];
    const fetcher = async (_url: string, init?: { headers?: Record<string, string> }) => { seen.push(init?.headers ?? {}); return { ok: true, json: async () => ({ results: [] }) }; };
    await searchPlaces('Kallnach', { fetcher, app: true });
    await searchPlaces('Kallnach', { fetcher });
    expect(seen[0]['User-Agent']).toBe('ANYVO-App (https://anyvo.app)');
    expect(seen[1]['User-Agent']).toBeUndefined();
  });
});

describe('Adresssuche (swisstopo-Formate, Geoapify)', () => {
  // Echte swisstopo-Antworten vom 13.12.2026, gekürzt.
  const chAddr = { results: [
    { id: 2316098, attrs: { label: 'Bahnhofstrasse 12 <b>8196 Wil ZH</b>', origin: 'address', lat: 47.603, lon: 8.508 } },
    { id: 4951, attrs: { label: '<b>8610 - Uster</b>', origin: 'zipcode', lat: 47.35, lon: 8.72 } },
    { id: 121, attrs: { label: '<b>Uster (ZH)</b>', origin: 'gg25', lat: 47.35, lon: 8.72 } },
    { id: 248406, attrs: { label: '<i>Ort</i> <b>Uster</b> (ZH) - Uster', origin: 'gazetteer', lat: 47.349, lon: 8.717 } },
  ] };
  const ga = { results: [
    { place_id: 'abc', lat: 47.856, lon: 12.128, result_type: 'building', address_line1: 'Kirchweg 3', address_line2: '83026 Rosenheim, Deutschland', country: 'Deutschland', postcode: '83026', city: 'Rosenheim' },
    { place_id: 'def', lat: 48.2, lon: 16.37, result_type: 'city', address_line1: 'Wien', address_line2: 'Österreich', country: 'Österreich', city: 'Wien' },
    { lat: 'x', lon: 1, address_line1: 'kaputt' },
  ] };

  it('zerlegt swisstopo-Labels in Text fürs Feld', () => {
    const p = parseSwisstopo(chAddr);
    expect(p[0]).toMatchObject({ label: 'Bahnhofstrasse 12', detail: '8196 Wil ZH', text: 'Bahnhofstrasse 12, 8196 Wil ZH', kind: 'address' });
    expect(p[1]).toMatchObject({ label: '8610 Uster', text: '8610 Uster', kind: 'place' });
    expect(p[2]).toMatchObject({ label: 'Uster (ZH)', kind: 'place' });
    expect(p[3]).toMatchObject({ label: 'Uster', detail: 'Ort · (ZH) - Uster', text: 'Uster' });
  });

  it('liest Geoapify ohne Land im Feldtext', () => {
    const p = parseGeoapify(ga);
    expect(p).toHaveLength(2);
    expect(p[0]).toMatchObject({ id: 'ga:abc', label: 'Kirchweg 3', detail: '83026 Rosenheim, Deutschland', text: 'Kirchweg 3, 83026 Rosenheim', kind: 'address', source: 'geoapify' });
    expect(p[1]).toMatchObject({ label: 'Wien', text: 'Wien', kind: 'place' });
    expect(parseGeoapify(null)).toEqual([]);
  });

  it('wählt die swisstopo-Quellen je Feld', () => {
    expect(new URL(swisstopoUrl('x', 'locality')).searchParams.get('origins')).toBe('zipcode,gg25');
    expect(new URL(swisstopoUrl('x', 'address')).searchParams.get('origins')).toBe('address,zipcode,gg25');
    expect(new URL(swisstopoUrl('x')).searchParams.get('origins')).toContain('gazetteer');
  });

  it('Geoapify-URL: nur Suchtext, Länder, Sprache, Schlüssel', () => {
    const u = new URL(geoapifyUrl('Kirchweg 3', 'gsw', 'KEY', 'address'));
    expect(u.searchParams.get('text')).toBe('Kirchweg 3');
    expect(u.searchParams.get('filter')).toBe('countrycode:de,at,li');
    expect(u.searchParams.get('lang')).toBe('de');
    expect(u.searchParams.get('type')).toBeNull();
    expect(new URL(geoapifyUrl('Wien', 'fr', 'KEY', 'locality')).searchParams.get('type')).toBe('city');
    expect([...u.searchParams.keys()].sort()).toEqual(['apiKey', 'filter', 'format', 'lang', 'limit', 'text']);
  });

  it('mit Schlüssel: Geoapify beim Tippen, kein Nominatim; ohne Schlüssel wie bisher', async () => {
    const urls: string[] = [];
    const fetcher = async (url: string) => { urls.push(url); return { ok: true, json: async () => (url.includes('geoapify') ? ga : url.includes('nominatim') ? osm : chAddr) }; };
    const r = await searchPlaces('Kirchweg 3 83026', { fetcher, mode: 'address', geoapifyKey: 'KEY' });
    expect(urls.some(u => u.includes('geoapify'))).toBe(true);
    expect(urls.some(u => u.includes('nominatim'))).toBe(false);
    expect(r[0].source).toBe('geoapify'); // 5-stellige PLZ → Ausland zuerst
    urls.length = 0;
    await searchPlaces('Wi', { fetcher, geoapifyKey: 'KEY' }); // < 3 Zeichen: nur swisstopo
    expect(urls.some(u => u.includes('geoapify'))).toBe(false);
    urls.length = 0;
    await searchPlaces('Kirchweg', { fetcher, geoapifyKey: '' });
    expect(urls.some(u => u.includes('geoapify') || u.includes('nominatim'))).toBe(false);
  });

  it('mischt: Schweiz zuerst, je höchstens 4', () => {
    const mk = (src: 'swisstopo' | 'geoapify', n: number) => Array.from({ length: n }, (_, i) => ({ id: `${src}${i}`, label: 'x', detail: null, lat: 1, lng: 1, source: src }));
    expect(mergePlaces(mk('swisstopo', 6), mk('geoapify', 5), 'Bahnhofstr').map(p => p.source)).toEqual([...Array(4).fill('swisstopo'), ...Array(4).fill('geoapify')]);
    expect(mergePlaces(mk('swisstopo', 6), mk('geoapify', 5), 'Rosenheim Deutschland')[0].source).toBe('geoapify');
    expect(mergePlaces([], mk('geoapify', 5), 'x')).toHaveLength(5);
  });
});

describe('searchPlaces: Zeitlimit und Abbruch', () => {
  const okJson = (data: unknown) => ({ ok: true, json: async () => data });
  it('ein hängender Dienst hält die Treffer des anderen nicht auf', async () => {
    let geoSignal: AbortSignal | undefined;
    const fetcher = jest.fn((url: string, init?: { signal?: AbortSignal }) => {
      if (url.includes('geoapify')) { geoSignal = init?.signal; return new Promise<never>(() => {}); }
      return Promise.resolve(okJson(ch));
    });
    const res = await searchPlaces('Kallnach', { fetcher, geoapifyKey: 'k', timeoutMs: 20 });
    expect(res.map(p => p.id)).toEqual(['ch:1']);
    expect(geoSignal?.aborted).toBe(true);
  });
  it('antwortet kein Dienst, kommt nach dem Zeitlimit eine leere Liste statt endlosem Warten', async () => {
    const fetcher = jest.fn(() => new Promise<never>(() => {}));
    expect(await searchPlaces('Kallnach', { fetcher, timeoutMs: 20 })).toEqual([]);
  });
  it('gibt den Abbruch der Aufruferin an die Anfrage weiter', async () => {
    const outer = new AbortController();
    let seen: AbortSignal | undefined;
    const fetcher = jest.fn((_url: string, init?: { signal?: AbortSignal }) => {
      seen = init?.signal;
      return new Promise<never>((_res, rej) => init?.signal?.addEventListener('abort', () => rej(new Error('aborted'))));
    });
    const pending = searchPlaces('Kallnach', { fetcher, signal: outer.signal, timeoutMs: 5000 });
    outer.abort();
    expect(await pending).toEqual([]);
    expect(seen?.aborted).toBe(true);
  });
});
