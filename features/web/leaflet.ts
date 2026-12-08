// Leaflet für die Browser-Karte: aus dem CDN mit Integritätsprüfung geladen, damit die App
// (iOS/Android) keine neue Abhängigkeit bekommt. Nur im Browser verwendet.

const BASE = 'https://unpkg.com/leaflet@1.9.4/dist/';
export const LEAFLET_JS = { href: `${BASE}leaflet.js`, integrity: 'sha256-20nQCchB9co0qIjJZRGuk2/Z9VM+kNiyxNV1lvTlZBo=' };
export const LEAFLET_CSS = { href: `${BASE}leaflet.css`, integrity: 'sha256-p4NxAoJBhIIN+hmNHrzRCf9tD/miZyoHS5obTRR9BMY=' };

export type LatLng = { lat: number; lng: number };
export type LeafletEvent = { latlng: LatLng; target: { getLatLng: () => LatLng }; originalEvent?: { preventDefault?: () => void; stopPropagation?: () => void } };
export type LeafletLayer = {
  addTo: (target: unknown) => LeafletLayer;
  on: (event: string, handler: (e: LeafletEvent) => void) => LeafletLayer;
  bindTooltip?: (text: string) => LeafletLayer;
  remove?: () => LeafletLayer;
};
export type LeafletGroup = LeafletLayer & { clearLayers: () => void };
export type LeafletMap = {
  on: (event: string, handler: (e: LeafletEvent) => void) => void;
  fitBounds: (bounds: [number, number][], options: Record<string, unknown>) => void;
  setView: (center: [number, number], zoom: number, options?: Record<string, unknown>) => void;
  remove: () => void;
  invalidateSize: () => void;
  zoomIn?: () => void;
  zoomOut?: () => void;
  flyTo?: (center: [number, number], zoom: number, options?: Record<string, unknown>) => void;
  latLngToContainerPoint?: (p: [number, number]) => { x: number; y: number };
  getContainer?: () => HTMLElement;
  off?: (event: string, handler?: (e: LeafletEvent) => void) => void;
};
export type Leaflet = {
  map: (el: HTMLElement, options: Record<string, unknown>) => LeafletMap;
  tileLayer: (url: string, options: Record<string, unknown>) => LeafletLayer;
  layerGroup: () => LeafletGroup;
  polygon: (points: [number, number][], options: Record<string, unknown>) => LeafletLayer;
  polyline: (points: [number, number][], options: Record<string, unknown>) => LeafletLayer;
  marker: (point: [number, number], options: Record<string, unknown>) => LeafletLayer;
  divIcon: (options: Record<string, unknown>) => unknown;
  control: { layers: (base: Record<string, LeafletLayer>, overlays?: Record<string, LeafletLayer>, options?: Record<string, unknown>) => LeafletLayer };
};

/** Offizielle, frei nutzbare Kacheln: swisstopo (Schweiz) und basemap.de (Deutschland). */
export const TILE_SOURCES = {
  chImage: {
    url: 'https://wmts.geo.admin.ch/1.0.0/ch.swisstopo.swissimage/default/current/3857/{z}/{x}/{y}.jpeg',
    options: { maxZoom: 20, maxNativeZoom: 20, attribution: '© swisstopo' },
  },
  chMap: {
    url: 'https://wmts.geo.admin.ch/1.0.0/ch.swisstopo.pixelkarte-farbe/default/current/3857/{z}/{x}/{y}.jpeg',
    options: { maxZoom: 20, maxNativeZoom: 18, attribution: '© swisstopo' },
  },
  deMap: {
    url: 'https://sgx.geodatenzentrum.de/wmts_basemapde/tile/1.0.0/de_basemapde_web_raster_farbe/default/GLOBAL_WEBMERCATOR/{z}/{y}/{x}.png',
    options: { maxZoom: 20, maxNativeZoom: 18, attribution: '© basemap.de / BKG' },
  },
} as const;
export type TileSource = keyof typeof TILE_SOURCES;

/** Grob die Schweiz (inkl. Liechtenstein): dort Luftbild von swisstopo, sonst basemap.de. */
export function defaultTileSource(p?: LatLng | null): TileSource {
  if (!p) return 'chImage';
  return p.lat >= 45.8 && p.lat <= 47.85 && p.lng >= 5.9 && p.lng <= 10.55 ? 'chImage' : 'deMap';
}

declare global { interface Window { L?: Leaflet } }
let pending: Promise<Leaflet> | null = null;

/** Lädt Leaflet einmalig (Skript + Stil). Schlägt das Laden fehl, kann es erneut versucht werden. */
export function loadLeaflet(doc: Document = document): Promise<Leaflet> {
  const win = doc.defaultView as (Window & typeof globalThis) | null;
  if (win?.L) return Promise.resolve(win.L);
  if (pending) return pending;
  pending = new Promise<Leaflet>((resolve, reject) => {
    if (!doc.querySelector(`link[href="${LEAFLET_CSS.href}"]`)) {
      const css = doc.createElement('link');
      css.rel = 'stylesheet'; css.href = LEAFLET_CSS.href; css.integrity = LEAFLET_CSS.integrity; css.crossOrigin = '';
      doc.head.appendChild(css);
    }
    const script = doc.createElement('script');
    script.src = LEAFLET_JS.href; script.integrity = LEAFLET_JS.integrity; script.crossOrigin = ''; script.async = true;
    script.onload = () => (win?.L ? resolve(win.L) : reject(new Error('leaflet')));
    script.onerror = () => { script.remove(); reject(new Error('leaflet')); };
    doc.head.appendChild(script);
  }).catch(error => { pending = null; throw error; });
  return pending;
}
