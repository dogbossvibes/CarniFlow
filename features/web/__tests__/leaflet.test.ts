import { defaultTileSource, TILE_SOURCES, LEAFLET_JS, LEAFLET_CSS } from '../leaflet';

describe('Browser-Karte', () => {
  it('wählt swisstopo in der Schweiz und basemap.de ausserhalb', () => {
    expect(defaultTileSource({ lat: 47.3769, lng: 8.5417 })).toBe('chImage');
    expect(defaultTileSource({ lat: 48.137, lng: 11.575 })).toBe('deMap');
    expect(defaultTileSource(null)).toBe('chImage');
  });
  it('lädt Leaflet nur fest versioniert und mit Integritätsprüfung', () => {
    for (const f of [LEAFLET_JS, LEAFLET_CSS]) {
      expect(f.href).toMatch(/^https:\/\/unpkg\.com\/leaflet@1\.9\.4\/dist\//);
      expect(f.integrity).toMatch(/^sha256-/);
    }
  });
  it('nutzt nur offizielle Kachelquellen über https', () => {
    for (const s of Object.values(TILE_SOURCES)) expect(s.url).toMatch(/^https:\/\/(wmts\.geo\.admin\.ch|sgx\.geodatenzentrum\.de)\//);
  });
});
