import { distanceM, type Fix } from './model';

// ──────────────────────────────────────────────────────────────────────────
// Reine Anzeige-Helfer für den Live-Screen eines Zughund-Laufs.
//
// Nur Darstellung: alles hier liest die bereits aufgezeichneten Punkte und
// verändert weder Aufnahme noch gespeicherte Daten. Getestet in
// __tests__/live.test.ts.
// ──────────────────────────────────────────────────────────────────────────

export type PaceBand = 'easy' | 'steady' | 'fast';
export type MapCoord = { latitude: number; longitude: number };
export interface BandLine { band: PaceBand; coords: MapCoord[] }

/** Farben der Route nach Tempo: ruhiger als der Schnitt, im Schnitt, schneller. */
export const PACE_BAND_COLORS: Record<PaceBand, string> = { easy: '#3B8CFF', steady: '#00FFCC', fast: '#F5D142' };

/** Länge eines Tempo-Abschnitts (m). */
export const BAND_CHUNK_M = 50;
/** Erst ab dieser Strecke wird eingefärbt; vorher ist der Schnitt nicht belastbar. */
export const BAND_MIN_DISTANCE_M = 300;
/** ±8 % um das Durchschnittstempo gelten als «im Schnitt». */
export const BAND_TOLERANCE = 0.08;
/** Längere Lücken (Pause, Funkloch) unterbrechen die Linie statt sie zu überbrücken. */
export const LINE_GAP_S = 60;
/** Mindestabstand zweier gezeichneter Punkte (m); hält lange Läufe leicht. */
export const LINE_STEP_M = 4;

const toCoord = (p: { lat: number; lng: number }): MapCoord => ({ latitude: p.lat, longitude: p.lng });

interface Chunk { from: number; to: number; dist: number; secs: number }

/** Teilt die Spur in ~50-m-Abschnitte; jede Lücke > LINE_GAP_S beendet einen Abschnitt. */
function chunksOf(points: readonly Fix[]): { chunks: Chunk[]; breaks: Set<number> } {
  const chunks: Chunk[] = [];
  const breaks = new Set<number>();          // Index i: zwischen i-1 und i keine Linie
  let from = 0, dist = 0, secs = 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i];
    const dt = (b.t - a.t) / 1000;
    if (dt > LINE_GAP_S || dt <= 0) {
      if (i - 1 > from) chunks.push({ from, to: i - 1, dist, secs });
      if (dt > LINE_GAP_S) breaks.add(i);
      from = i; dist = 0; secs = 0;
      continue;
    }
    dist += distanceM(a, b);
    secs += dt;
    if (dist >= BAND_CHUNK_M) { chunks.push({ from, to: i, dist, secs }); from = i; dist = 0; secs = 0; }
  }
  if (points.length - 1 > from) chunks.push({ from, to: points.length - 1, dist, secs });
  return { chunks, breaks };
}

/** Tempo-Stufe eines Abschnitts relativ zum Schnitt des ganzen Laufs (s/km). */
export function bandFor(chunkPace: number | null, avgPace: number | null): PaceBand {
  if (chunkPace == null || avgPace == null) return 'steady';
  if (chunkPace > avgPace * (1 + BAND_TOLERANCE)) return 'easy';
  if (chunkPace < avgPace * (1 - BAND_TOLERANCE)) return 'fast';
  return 'steady';
}

/**
 * Route als wenige Linien gleicher Tempo-Stufe. Aneinandergrenzende Linien teilen
 * ihren Endpunkt, damit keine Lücken entstehen. Funktioniert auf iOS und Android
 * gleich (jede Linie hat genau eine Farbe).
 */
export function paceBandLines(points: readonly Fix[]): BandLine[] {
  if (points.length < 2) return [];
  const { chunks, breaks } = chunksOf(points);
  const total = chunks.reduce((s, c) => ({ dist: s.dist + c.dist, secs: s.secs + c.secs }), { dist: 0, secs: 0 });
  const avgPace = total.dist >= BAND_MIN_DISTANCE_M && total.secs > 0 ? total.secs / (total.dist / 1000) : null;
  const lines: BandLine[] = [];
  let current: BandLine | null = null;
  let lastDrawn: Fix | null = null;
  for (const c of chunks) {
    // Ein zu kurzer Restabschnitt erbt die Stufe davor (kein Flackern am Linienende).
    const pace = c.dist >= BAND_CHUNK_M / 2 && c.secs > 0 ? c.secs / (c.dist / 1000) : null;
    const band: PaceBand = pace == null && current ? current.band : bandFor(pace, avgPace);
    const startsNewLine = !current || current.band !== band || breaks.has(c.from);
    if (startsNewLine) {
      const startPoint = points[c.from];
      // Linie ohne Lücke weiterführen, ausser über eine echte Unterbrechung.
      current = { band, coords: [toCoord(startPoint)] };
      lines.push(current);
      lastDrawn = startPoint;
    }
    for (let i = c.from + 1; i <= c.to; i++) {
      const p = points[i];
      const isEnd = i === c.to;
      if (isEnd || !lastDrawn || distanceM(lastDrawn, p) >= LINE_STEP_M) {
        current!.coords.push(toCoord(p));
        lastDrawn = p;
      }
    }
  }
  return lines.filter(l => l.coords.length > 1);
}

/** Punkte, an denen jeder volle Kilometer erreicht wurde (interpoliert). */
export function kmMarkers(points: readonly Fix[]): ({ km: number } & MapCoord)[] {
  const out: ({ km: number } & MapCoord)[] = [];
  let dist = 0, next = 1000;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i];
    const d = distanceM(a, b);
    while (d > 0 && dist + d >= next) {
      const f = (next - dist) / d;
      out.push({ km: next / 1000, latitude: a.lat + (b.lat - a.lat) * f, longitude: a.lng + (b.lng - a.lng) * f });
      next += 1000;
    }
    dist += d;
  }
  return out;
}

/** Aktuelles Tempo (s/km) aus den letzten `windowS` Sekunden; null, solange es zu wenig Strecke gibt. */
export function currentPaceSec(points: readonly Fix[], windowS = 30, minDistM = 25): number | null {
  if (points.length < 2) return null;
  const last = points[points.length - 1];
  let dist = 0, secs = 0;
  for (let i = points.length - 1; i > 0; i--) {
    const a = points[i - 1], b = points[i];
    const dt = (b.t - a.t) / 1000;
    if (dt <= 0 || dt > LINE_GAP_S) break;
    if ((last.t - a.t) / 1000 > windowS && dist >= minDistM) break;
    dist += distanceM(a, b);
    secs += dt;
  }
  return dist >= minDistM && secs > 0 ? Math.round(secs / (dist / 1000)) : null;
}

/** Aktuelle Geschwindigkeit (km/h) aus demselben Fenster. */
export function currentSpeedKmh(points: readonly Fix[], windowS = 30): number | null {
  const pace = currentPaceSec(points, windowS);
  return pace ? 3600 / pace : null;
}

export interface KmMoment { km: number; splitS: number; prevS: number | null; deltaS: number | null; best: boolean }

/** Rückmeldung zu Kilometer `km` (1-basiert): Zeit, Vergleich mit dem Kilometer davor, Bestwert. */
export function kmMoment(splitsS: readonly number[], km: number): KmMoment | null {
  const splitS = splitsS[km - 1];
  if (splitS == null) return null;
  const prevS = km >= 2 ? splitsS[km - 2] ?? null : null;
  const deltaS = prevS != null ? splitS - prevS : null;
  const best = km >= 2 && splitsS.slice(0, km).every((s, i) => i === km - 1 || splitS < s);
  return { km, splitS, prevS, deltaS, best };
}

/** Einzeiler für Sperrbildschirm und Benachrichtigung, z. B. «2,37 km · 12:19 · 5:12 /km». */
export function liveLine(parts: { km: string; clock: string; rate: string | null; rateUnit: string }): string {
  return [`${parts.km} km`, parts.clock, parts.rate && parts.rate !== '–' ? `${parts.rate} ${parts.rateUnit}` : null].filter(Boolean).join(' · ');
}

// ── Positions-Ring (Puls) ────────────────────────────────────────────────────
/** Farbe des Rings um die Position: ANYVO-Türkis, in der Pause grau. */
export const POSITION_RING_COLOR = '#00FFCC';
export const POSITION_RING_PAUSED = '#9AA6A3';
/** Puls: Ring wächst in PULSE_MS von PULSE_FROM_M auf PULSE_TO_M und blendet aus. */
export const PULSE_MS = 1500;
export const PULSE_FROM_M = 10;
export const PULSE_TO_M = 38;

/** Zwei versetzte Puls-Ringe für eine Phase 0–1: Radius (m) und Deckkraft. */
export function pulseRings(phase: number): { radiusM: number; opacity: number }[] {
  const p = ((phase % 1) + 1) % 1;
  return [p, (p + 0.5) % 1].map(f => ({
    radiusM: Math.round((PULSE_FROM_M + (PULSE_TO_M - PULSE_FROM_M) * f) * 10) / 10,
    opacity: Math.round((1 - f) * 0.75 * 100) / 100,
  }));
}

/**
 * Laufrichtung (Grad, 0 = Norden) aus den letzten Punkten: vom letzten Punkt so weit
 * zurück, bis mindestens `minM` Meter zusammenkommen. null im Stand oder ohne Punkte.
 */
export function headingDeg(points: readonly Fix[], minM = 15): number | null {
  if (points.length < 2) return null;
  const last = points[points.length - 1];
  for (let i = points.length - 2; i >= 0; i--) {
    const a = points[i];
    if (distanceM(a, last) >= minM) {
      const φ1 = (a.lat * Math.PI) / 180, φ2 = (last.lat * Math.PI) / 180, Δλ = ((last.lng - a.lng) * Math.PI) / 180;
      const y = Math.sin(Δλ) * Math.cos(φ2);
      const x = Math.cos(φ1) * Math.sin(φ2) - Math.sin(φ1) * Math.cos(φ2) * Math.cos(Δλ);
      return (((Math.atan2(y, x) * 180) / Math.PI) + 360) % 360;
    }
    if ((last.t - a.t) / 1000 > LINE_GAP_S) break;
  }
  return null;
}

/** Punkt `m` Meter von `from` in Richtung `deg` (für kurze Strecken genau genug). */
function offset(from: { lat: number; lng: number }, deg: number, m: number): MapCoord {
  const r = (deg * Math.PI) / 180;
  const dLat = (m * Math.cos(r)) / 111_195;
  const dLng = (m * Math.sin(r)) / (111_195 * Math.cos((from.lat * Math.PI) / 180));
  return { latitude: from.lat + dLat, longitude: from.lng + dLng };
}

/** Lichtkegel in Laufrichtung als Fläche auf der Karte (liegt in 3D flach am Boden). */
export function headingCone(at: { lat: number; lng: number }, deg: number, lengthM = 42, halfAngle = 24): MapCoord[] {
  const pts: MapCoord[] = [{ latitude: at.lat, longitude: at.lng }];
  for (let a = -halfAngle; a <= halfAngle; a += halfAngle / 4) pts.push(offset(at, deg + a, lengthM));
  return pts;
}
