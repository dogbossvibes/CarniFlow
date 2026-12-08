import { cleanQuery, nominatimUrl, parseNominatim, parseSwisstopo, searchPlaces, stripTags, swisstopoUrl } from '../geocode';

const ch = { results: [
  { id: 1, attrs: { label: '<b>Kallnach</b> (BE)', lat: 47.02, lon: 7.23 } },
  { id: 2, attrs: { label: 'kaputt', lat: 'x', lon: 7 } },
] };
const osm = [{ place_id: 9, lat: '47.99', lon: '7.84', name: 'Freiburg im Breisgau', display_name: 'Freiburg im Breisgau, Baden-Württemberg, Deutschland' }];

describe('geocode', () => {
  it('liest swisstopo und OSM robust', () => {
    expect(stripTags('<b>A &amp; B</b>')).toBe('A & B');
    expect(parseSwisstopo(ch)).toEqual([{ id: 'ch:1', label: 'Kallnach (BE)', detail: null, lat: 47.02, lng: 7.23, source: 'swisstopo' }]);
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
