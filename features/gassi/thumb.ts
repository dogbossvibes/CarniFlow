import type { HomeZone } from '@/features/home-zone/zones';
import type { RouteTuple, WalkMark } from './model';

// Vorschau der gespeicherten Route als kleines Bild (ohne Kartenkacheln).
// Reine Rechnung: Längen-/Breitengrade → Bildpunkte in einem Rechteck mit Rand.

export interface ThumbPlan {
  paths: string[];                                   // SVG-Pfad je Teilstück
  zones: { cx: number; cy: number; r: number }[];     // Heimzonen im Ausschnitt
  marks: { x: number; y: number; kind: WalkMark['kind'] }[];
  start: { x: number; y: number } | null;
  end: { x: number; y: number } | null;
}

const RAD = Math.PI / 180;
const M_PER_DEG = 111_320;

export function planThumb(
  route: readonly (readonly RouteTuple[])[],
  zones: readonly HomeZone[],
  marks: readonly WalkMark[],
  width: number,
  height: number,
  pad = 18,
): ThumbPlan {
  const pts = route.flat();
  if (!pts.length || width <= 0 || height <= 0) return { paths: [], zones: [], marks: [], start: null, end: null };
  let minLat = Infinity, maxLat = -Infinity, minLng = Infinity, maxLng = -Infinity;
  for (const [lat, lng] of pts) {
    minLat = Math.min(minLat, lat); maxLat = Math.max(maxLat, lat);
    minLng = Math.min(minLng, lng); maxLng = Math.max(maxLng, lng);
  }
  const midLat = (minLat + maxLat) / 2;
  const kx = Math.cos(midLat * RAD) * M_PER_DEG;     // Meter pro Grad Länge
  const ky = M_PER_DEG;                              // Meter pro Grad Breite
  const spanX = Math.max(60, (maxLng - minLng) * kx);
  const spanY = Math.max(60, (maxLat - minLat) * ky);
  const scale = Math.min((width - 2 * pad) / spanX, (height - 2 * pad) / spanY);   // Bildpunkte pro Meter
  const cxM = ((minLng + maxLng) / 2) * kx, cyM = ((minLat + maxLat) / 2) * ky;
  const x = (lng: number) => width / 2 + (lng * kx - cxM) * scale;
  const y = (lat: number) => height / 2 - (lat * ky - cyM) * scale;
  const r1 = (v: number) => Math.round(v * 10) / 10;

  const paths = route.filter(s => s.length >= 2).map(seg =>
    seg.map(([lat, lng], i) => `${i ? 'L' : 'M'}${r1(x(lng))} ${r1(y(lat))}`).join(' '));
  const inView = (cx: number, cy: number, r: number) => cx + r > 0 && cx - r < width && cy + r > 0 && cy - r < height;
  const zonesOut = zones
    .map(z => ({ cx: r1(x(z.lng)), cy: r1(y(z.lat)), r: r1(z.radiusM * scale) }))
    .filter(z => inView(z.cx, z.cy, z.r));
  const marksOut = marks
    .filter((m): m is WalkMark & { lat: number; lng: number } => m.lat != null && m.lng != null)
    .map(m => ({ x: r1(x(m.lng)), y: r1(y(m.lat)), kind: m.kind }));
  const first = route.find(s => s.length)?.[0];
  const lastSeg = [...route].reverse().find(s => s.length);
  const last = lastSeg?.[lastSeg.length - 1];
  return {
    paths, zones: zonesOut, marks: marksOut,
    start: first ? { x: r1(x(first[1])), y: r1(y(first[0])) } : null,
    end: last ? { x: r1(x(last[1])), y: r1(y(last[0])) } : null,
  };
}

/**
 * Route für kleine Vorschauen ausdünnen (rein): höchstens `max` Punkte insgesamt, jedes
 * Teilstück behält Anfang und Ende. Die gespeicherte Route bleibt unverändert.
 */
export function thinRoute(route: readonly (readonly RouteTuple[])[], max: number): RouteTuple[][] {
  const segs = route.filter(s => s.length >= 2);
  const total = segs.reduce((n, s) => n + s.length, 0);
  if (total <= max) return segs.map(s => s.map(p => [p[0], p[1], p[2]] as RouteTuple));
  const step = total / Math.max(2, max);
  return segs.map(seg => {
    const out: RouteTuple[] = [];
    for (let i = 0; i < seg.length; i += step) out.push([...seg[Math.floor(i)]] as RouteTuple);
    const last = seg[seg.length - 1];
    if (out[out.length - 1]?.[2] !== last[2] || out.length < 2) out.push([...last] as RouteTuple);
    return out;
  });
}
