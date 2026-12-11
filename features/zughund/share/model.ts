import { chordCrossesZone, insideHomeZone, type HomeZone } from '@/features/home-zone/zones';
import { paceBandLines, PACE_BAND_COLORS, type PaceBand } from '../live';
import { liveMode, paceSecPerKm, speedKmh, type Fix, type PullDiscipline, type RouteTuple, type ZughundData } from '../model';

// ──────────────────────────────────────────────────────────────────────────
// Teilen eines Zughund-Laufs: reine Logik (getestet in __tests__/share.test.ts).
//
// Datenschutz: Das Bild zeigt nie eine Uhrzeit oder das Wetter. Punkte in einer
// Heimzone und Abschnitte, die eine Heimzone schneiden, fallen immer weg. Solange
// die Heimzonen nicht geladen sind, gibt es keine Route (zones === null → leer).
// Seit 09.12. kann die Vorlage «Route» ein Luftbild zeigen (Schalter «Karte zeigen»):
// der Ausschnitt wird nur auf die sichtbaren Routenteile gelegt, und jede Heimzone im
// Bild wird dunkel zugedeckt (homeZoneFog). Ohne Route gibt es auch keine Karte.
// Die gespeicherten Laufdaten werden hier nie verändert.
// ──────────────────────────────────────────────────────────────────────────

export type ShareTemplate = 'photo' | 'route' | 'dog' | 'sticker';
export type ShareFormat = 'story' | 'post';
export const SHARE_TEMPLATES: readonly ShareTemplate[] = ['photo', 'route', 'dog', 'sticker'];

/** Bildgrösse in Pixeln (Story 9:16, Post 1:1; der Sticker ist immer quadratisch und durchsichtig). */
export function shareSize(template: ShareTemplate, format: ShareFormat): { width: number; height: number } {
  if (template === 'sticker' || format === 'post') return { width: 1080, height: 1080 };
  return { width: 1080, height: 1920 };
}

export interface ShareLine { color: string; band: PaceBand; points: string }
export interface ShareRoute { lines: ShareLine[]; start: { x: number; y: number } | null; end: { x: number; y: number } | null }
export const EMPTY_ROUTE: ShareRoute = { lines: [], start: null, end: null };

const toFix = (p: RouteTuple, t0: number): Fix => ({ lat: p[0], lng: p[1], t: t0 + p[2] * 1000, accuracy: null, altitude: p[3] });

/** Teilt die Route in Stücke ausserhalb aller Heimzonen. */
export function outsideHomeZones(route: readonly RouteTuple[], zones: readonly HomeZone[]): RouteTuple[][] {
  const parts: RouteTuple[][] = [];
  let current: RouteTuple[] = [];
  let prev: RouteTuple | null = null;
  for (const p of route) {
    const pt = { lat: p[0], lng: p[1] };
    const inside = insideHomeZone(pt, zones);
    if (prev && (inside || insideHomeZone({ lat: prev[0], lng: prev[1] }, zones) || chordCrossesZone({ lat: prev[0], lng: prev[1] }, pt, zones))) {
      if (current.length) parts.push(current);
      current = [];
    }
    if (!inside) current.push(p);
    prev = p;
  }
  if (current.length) parts.push(current);
  return parts.filter(x => x.length >= 2);
}

/**
 * Route als Linien in einem Rechteck (x, y, w, h), eingefärbt nach Tempo wie im
 * Live-Lauf. zones === null (noch nicht geladen) oder show === false → keine Route.
 * Start und Ende erscheinen nur, wenn sie ausserhalb einer Heimzone liegen.
 */
export function shareRoute(
  route: readonly RouteTuple[], zones: readonly HomeZone[] | null, box: { x: number; y: number; w: number; h: number }, show = true,
  project?: Projector,
): ShareRoute {
  if (!show || zones == null || route.length < 2) return EMPTY_ROUTE;
  const parts = outsideHomeZones(route, zones);
  if (!parts.length) return EMPTY_ROUTE;
  const all = parts.flat();
  const xy = project ?? boxProjector(all, box);
  const lines: ShareLine[] = [];
  for (const part of parts) {
    for (const l of paceBandLines(part.map(p => toFix(p, 0)))) {
      if (l.coords.length < 2) continue;
      lines.push({ band: l.band, color: PACE_BAND_COLORS[l.band], points: l.coords.map(c => { const q = xy(c.latitude, c.longitude); return `${q.x},${q.y}`; }).join(' ') });
    }
  }
  const first = route[0], last = route[route.length - 1];
  const keep = (p: RouteTuple) => !insideHomeZone({ lat: p[0], lng: p[1] }, zones);
  return { lines, start: keep(first) ? xy(first[0], first[1]) : null, end: keep(last) ? xy(last[0], last[1]) : null };
}

export type Projector = (lat: number, lng: number) => { x: number; y: number };

/** Route so in das Rechteck legen, dass sie es ausfüllt (ohne Karte). */
function boxProjector(all: readonly RouteTuple[], box: { x: number; y: number; w: number; h: number }): Projector {
  let minLat = Infinity, maxLat = -Infinity, minLng = Infinity, maxLng = -Infinity;
  for (const p of all) { minLat = Math.min(minLat, p[0]); maxLat = Math.max(maxLat, p[0]); minLng = Math.min(minLng, p[1]); maxLng = Math.max(maxLng, p[1]); }
  const kx = Math.cos(((minLat + maxLat) / 2) * Math.PI / 180);
  const spanX = Math.max((maxLng - minLng) * kx, 1e-9), spanY = Math.max(maxLat - minLat, 1e-9);
  const scale = Math.min(box.w / spanX, box.h / spanY);
  const offX = box.x + (box.w - spanX * scale) / 2, offY = box.y + (box.h - spanY * scale) / 2;
  return (lat: number, lng: number) => ({
    x: Math.round((offX + (lng - minLng) * kx * scale) * 10) / 10,
    y: Math.round((offY + (maxLat - lat) * scale) * 10) / 10,
  });
}

// ── Karte im Hintergrund ─────────────────────────────────────────────────────
export interface GeoBounds { north: number; south: number; east: number; west: number }

const mercY = (lat: number) => Math.log(Math.tan(Math.PI / 4 + (Math.max(-85, Math.min(85, lat)) * Math.PI) / 360));

/**
 * Projektion eines Kartenbilds (Web-Mercator, nicht geneigt, Norden oben) mit den
 * Grenzen `b` auf ein Bild W × H. So liegt die gezeichnete Route genau auf der Karte.
 */
export function mercatorProjector(b: GeoBounds, W: number, H: number): Projector {
  const top = mercY(b.north), span = top - mercY(b.south) || 1e-9;
  const lngSpan = b.east - b.west || 1e-9;
  return (lat: number, lng: number) => ({
    x: Math.round(((lng - b.west) / lngSpan) * W * 10) / 10,
    y: Math.round(((top - mercY(lat)) / span) * H * 10) / 10,
  });
}

/** Grenzen aus react-native-maps getMapBoundaries(); null bei unbrauchbaren Werten. */
export function boundsFromMap(v: unknown): GeoBounds | null {
  const o = v as { northEast?: { latitude?: unknown; longitude?: unknown }; southWest?: { latitude?: unknown; longitude?: unknown } } | null;
  const n = Number(o?.northEast?.latitude), e = Number(o?.northEast?.longitude);
  const sLat = Number(o?.southWest?.latitude), w = Number(o?.southWest?.longitude);
  if (![n, e, sLat, w].every(Number.isFinite) || n <= sLat || e <= w) return null;
  return { north: n, south: sLat, east: e, west: w };
}

/** Zudeckung je Heimzone im Bild: Mittelpunkt und Radius in Bildpixeln (mit Sicherheitsrand). */
export const FOG_MARGIN = 1.6;
export function homeZoneFog(zones: readonly HomeZone[], project: Projector, W: number, H: number): { x: number; y: number; r: number }[] {
  const out: { x: number; y: number; r: number }[] = [];
  for (const z of zones) {
    const c = project(z.lat, z.lng);
    const edge = project(z.lat + z.radiusM / 111_195, z.lng);
    const r = Math.abs(c.y - edge.y) * FOG_MARGIN;
    if (!(r > 0) || c.x + r < 0 || c.y + r < 0 || c.x - r > W || c.y - r > H) continue;
    out.push({ x: c.x, y: c.y, r: Math.round(r) });
  }
  return out;
}

/** Punkte, auf die der Kartenausschnitt gelegt wird: nur die gezeigten Routenteile. */
export function mapFitCoords(route: readonly RouteTuple[], zones: readonly HomeZone[] | null): { latitude: number; longitude: number }[] {
  if (zones == null || route.length < 2) return [];
  return outsideHomeZones(route, zones).flat().map(p => ({ latitude: p[0], longitude: p[1] }));
}

/**
 * Kartenausschnitt selbst berechnen (Web-Mercator): Die Routenpunkte liegen genau im
 * Feld `box` eines Bildes W × H. Ergibt die Grenzen des ganzen Bildes und die passende
 * Region für den iOS-Schnappschuss. So hängt der Ausschnitt nicht davon ab, ob die
 * unsichtbare Karte schon fertig ausgerichtet ist. Sehr kurze Routen: mindestens
 * `minSpanM` Meter im Feld, damit die Karte nicht übertrieben nah ist.
 */
export function fitBounds(
  coords: readonly { latitude: number; longitude: number }[],
  box: { x: number; y: number; w: number; h: number }, W: number, H: number, minSpanM = 250,
): { bounds: GeoBounds; region: { latitude: number; longitude: number; latitudeDelta: number; longitudeDelta: number } } | null {
  if (coords.length < 1 || !(box.w > 0 && box.h > 0 && W > 0 && H > 0)) return null;
  const toX = (lng: number) => (lng + 180) / 360;
  const toY = (lat: number) => (Math.PI - mercY(lat)) / (2 * Math.PI);
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const c of coords) {
    if (!Number.isFinite(c.latitude) || !Number.isFinite(c.longitude)) continue;
    const x = toX(c.longitude), y = toY(c.latitude);
    x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
  }
  if (!Number.isFinite(x0)) return null;
  const midLat = coords.reduce((a, c) => a + c.latitude, 0) / coords.length;
  // Meter je Mercator-Einheit an dieser Breite (Erdumfang × cos φ).
  const mPerUnit = 40_075_016.7 * Math.cos((midLat * Math.PI) / 180);
  const minSpan = mPerUnit > 0 ? minSpanM / mPerUnit : 1e-6;
  const dx = Math.max(x1 - x0, minSpan), dy = Math.max(y1 - y0, minSpan);
  const scale = Math.min(box.w / dx, box.h / dy);          // Bildpixel je Mercator-Einheit
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  const left = cx - (box.x + box.w / 2) / scale, top = cy - (box.y + box.h / 2) / scale;
  const right = left + W / scale, bottom = top + H / scale;
  const toLng = (x: number) => x * 360 - 180;
  const toLat = (y: number) => (Math.atan(Math.sinh(Math.PI - y * 2 * Math.PI)) * 180) / Math.PI;
  const bounds = { north: toLat(top), south: toLat(bottom), west: toLng(left), east: toLng(right) };
  return {
    bounds,
    region: {
      latitude: (bounds.north + bounds.south) / 2, longitude: (bounds.east + bounds.west) / 2,
      latitudeDelta: bounds.north - bounds.south, longitudeDelta: bounds.east - bounds.west,
    },
  };
}

/** Rand der Karte (in Anzeigepunkten), damit die Route im Feld der Vorlage liegt. */
export function mapEdgePadding(box: { x: number; y: number; w: number; h: number }, W: number, H: number, viewW: number, viewH: number) {
  const sx = viewW / W, sy = viewH / H;
  return {
    top: Math.round(box.y * sy), left: Math.round(box.x * sx),
    right: Math.round((W - box.x - box.w) * sx), bottom: Math.round((H - box.y - box.h) * sy),
  };
}

// ── Werte und Text ───────────────────────────────────────────────────────────
export interface ShareStat { key: 'time' | 'pace' | 'speed' | 'maxSpeed' | 'climb'; value: string }

export interface ShareFormatters {
  clock: (s: number) => string;
  pace: (secPerKm: number | null) => string;
  oneDecimal: (v: number | null) => string;
}

/** Drei Werte unter der Distanz, passend zur Sportart (wie die Anzeige unterwegs). */
export function shareStats(d: Pick<ZughundData, 'discipline' | 'distanceM' | 'durationS' | 'maxSpeedKmh' | 'elevationGainM'>, f: ShareFormatters): ShareStat[] {
  const mode = liveMode(d.discipline);
  const time: ShareStat = { key: 'time', value: f.clock(d.durationS) };
  const avg = speedKmh(d.distanceM, d.durationS);
  if (mode === 'pace') return [time, { key: 'pace', value: f.pace(paceSecPerKm(d.distanceM, d.durationS)) }, { key: 'speed', value: f.oneDecimal(avg) }];
  if (mode === 'speed') return [time, { key: 'speed', value: f.oneDecimal(avg) }, { key: 'maxSpeed', value: f.oneDecimal(d.maxSpeedKmh) }];
  return [time, { key: 'speed', value: f.oneDecimal(avg) }, { key: 'climb', value: d.elevationGainM != null ? `+${d.elevationGainM}` : '–' }];
}

/** «Yam und Malu» bzw. «Yam, Malu und Nala». */
export function joinNames(names: readonly string[], and: string): string {
  const list = names.filter(Boolean);
  if (list.length <= 1) return list[0] ?? '';
  return `${list.slice(0, -1).join(', ')} ${and} ${list[list.length - 1]}`;
}

export type { PullDiscipline };

/**
 * Export in voller Grösse (Feldbefund 11.12.: geteiltes Bild hatte den Inhalt nur klein
 * oben links, der Rest leer). react-native-svg zeichnet bei toDataURL immer in der
 * Grösse der Ansicht; die Grössenangabe bestimmt nur die Leinwand (iOS in Punkten × Bild-
 * schirmfaktor, Android in Pixeln). Darum eine eigene Leinwand, deren Ansicht genau
 * W × H Pixel gross ist, und dieselbe Grösse an toDataURL.
 */
export function exportPlan(W: number, H: number, os: string, ratio: number): { viewWidth: number; dataUrlSize: { width: number; height: number } } {
  const r = ratio > 0 ? ratio : 1;
  const viewWidth = W / r;
  return { viewWidth, dataUrlSize: os === 'ios' ? { width: Math.round(W / r), height: Math.round(H / r) } : { width: W, height: H } };
}
