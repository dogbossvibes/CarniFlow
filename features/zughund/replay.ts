import { bandFor, LINE_GAP_S, type BandLine, type MapCoord, type PaceBand } from './live';
import { distanceM, type Fix, type RouteTuple } from './model';

// ──────────────────────────────────────────────────────────────────────────
// Reine Helfer für die Auswertung eines gespeicherten Laufs: Tempo-Verlauf,
// Abspielen und Einzeichnen der Route. Liest nur die gespeicherte Route und
// verändert nichts. Getestet in __tests__/replay.test.ts.
// ──────────────────────────────────────────────────────────────────────────

/** Gespeicherte Route (Sekunden ab Start) als Punkte mit Zeit in ms. */
export function routeFixes(route: readonly RouteTuple[]): Fix[] {
  return route.map(p => ({ lat: p[0], lng: p[1], t: p[2] * 1000, accuracy: null, altitude: p[3] }));
}

/** Länge eines Abschnitts im Tempo-Verlauf (m). */
export const PROFILE_STEP_M = 25;

export interface ProfileSample {
  /** Strecke am Anfang und Ende des Abschnitts (m). */
  fromM: number;
  toM: number;
  /** Geschwindigkeit im Abschnitt (km/h). */
  kmh: number;
  band: PaceBand;
  /** Index des Routenpunkts am Ende des Abschnitts. */
  index: number;
}

/**
 * Tempo-Verlauf über die Strecke in ~25-m-Abschnitten, eingefärbt wie die Route
 * (relativ zum Schnitt des ganzen Laufs). Pausen und Lücken über LINE_GAP_S zählen
 * nicht als Fahrzeit; ihr Abschnitt bekommt 0 km/h.
 */
export function speedProfile(points: readonly Fix[]): ProfileSample[] {
  if (points.length < 2) return [];
  const raw: { fromM: number; toM: number; secs: number; index: number }[] = [];
  let total = 0, from = 0, dist = 0, secs = 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i];
    const d = distanceM(a, b);
    const dt = (b.t - a.t) / 1000;
    total += d;
    dist += d;
    if (dt > 0 && dt <= LINE_GAP_S) secs += dt;
    if (dist >= PROFILE_STEP_M || i === points.length - 1) {
      raw.push({ fromM: from, toM: total, secs, index: i });
      from = total; dist = 0; secs = 0;
    }
  }
  const moving = raw.reduce((s, r) => ({ m: s.m + (r.secs > 0 ? r.toM - r.fromM : 0), s: s.s + r.secs }), { m: 0, s: 0 });
  const avgPace = moving.m > 0 && moving.s > 0 ? moving.s / (moving.m / 1000) : null;
  return raw.map(r => {
    const m = r.toM - r.fromM;
    const kmh = r.secs > 0 && m > 0 ? Math.min(80, (m / r.secs) * 3.6) : 0;
    const pace = kmh > 0 ? 3600 / kmh : null;
    return { fromM: r.fromM, toM: r.toM, kmh: Math.round(kmh * 10) / 10, band: bandFor(pace, avgPace), index: r.index };
  });
}

/** Abschnitt des Tempo-Verlaufs an Strecke `m` (m); null ohne Verlauf. */
export function sampleAt(profile: readonly ProfileSample[], m: number): ProfileSample | null {
  if (!profile.length) return null;
  for (const p of profile) if (m <= p.toM) return p;
  return profile[profile.length - 1];
}

/** Position zur Zeit `tMs` (ms ab Start), zwischen zwei Punkten linear. */
export function positionAt(points: readonly Fix[], tMs: number): (MapCoord & { index: number }) | null {
  if (!points.length) return null;
  if (tMs <= points[0].t) return { latitude: points[0].lat, longitude: points[0].lng, index: 0 };
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i];
    if (tMs <= b.t) {
      const f = b.t > a.t ? (tMs - a.t) / (b.t - a.t) : 1;
      return { latitude: a.lat + (b.lat - a.lat) * f, longitude: a.lng + (b.lng - a.lng) * f, index: i };
    }
  }
  const last = points[points.length - 1];
  return { latitude: last.lat, longitude: last.lng, index: points.length - 1 };
}

/** Die ersten `fraction` (0–1) der Linienpunkte, zum Einzeichnen beim Öffnen. */
export function revealLines(lines: readonly BandLine[], fraction: number): BandLine[] {
  if (fraction >= 1) return lines as BandLine[];
  const total = lines.reduce((n, l) => n + l.coords.length, 0);
  let left = Math.max(0, Math.round(total * Math.max(0, fraction)));
  const out: BandLine[] = [];
  for (const l of lines) {
    if (left <= 1) break;
    const take = Math.min(l.coords.length, left);
    out.push(take === l.coords.length ? l : { band: l.band, coords: l.coords.slice(0, take) });
    left -= take;
  }
  return out.filter(l => l.coords.length > 1);
}
