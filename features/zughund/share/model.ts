import { chordCrossesZone, insideHomeZone, type HomeZone } from '@/features/home-zone/zones';
import { paceBandLines, PACE_BAND_COLORS, type PaceBand } from '../live';
import { liveMode, paceSecPerKm, speedKmh, type Fix, type PullDiscipline, type RouteTuple, type ZughundData } from '../model';

// ──────────────────────────────────────────────────────────────────────────
// Teilen eines Zughund-Laufs: reine Logik (getestet in __tests__/share.test.ts).
//
// Datenschutz: Das Bild zeigt nie eine Karte, einen Ort, eine Uhrzeit oder das
// Wetter, nur die Form der Route. Punkte in einer Heimzone und Abschnitte, die
// eine Heimzone schneiden, fallen immer weg. Solange die Heimzonen nicht
// geladen sind, gibt es keine Route (zones === null → leer).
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
): ShareRoute {
  if (!show || zones == null || route.length < 2) return EMPTY_ROUTE;
  const parts = outsideHomeZones(route, zones);
  if (!parts.length) return EMPTY_ROUTE;
  const all = parts.flat();
  let minLat = Infinity, maxLat = -Infinity, minLng = Infinity, maxLng = -Infinity;
  for (const p of all) { minLat = Math.min(minLat, p[0]); maxLat = Math.max(maxLat, p[0]); minLng = Math.min(minLng, p[1]); maxLng = Math.max(maxLng, p[1]); }
  const kx = Math.cos(((minLat + maxLat) / 2) * Math.PI / 180);
  const spanX = Math.max((maxLng - minLng) * kx, 1e-9), spanY = Math.max(maxLat - minLat, 1e-9);
  const scale = Math.min(box.w / spanX, box.h / spanY);
  const offX = box.x + (box.w - spanX * scale) / 2, offY = box.y + (box.h - spanY * scale) / 2;
  const xy = (lat: number, lng: number) => ({
    x: Math.round((offX + (lng - minLng) * kx * scale) * 10) / 10,
    y: Math.round((offY + (maxLat - lat) * scale) * 10) / 10,
  });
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
