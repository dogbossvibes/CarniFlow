// Geplante Strecken («Strecke vorher ausmessen») für Zughundesport und Gassi.
//
// • Eine Strecke ist eine Linie aus angetippten Punkten (Luftlinie dazwischen).
//   Form: einfache Linie, Runde (zurück zum Start) oder Hin & zurück.
// • Sie liegt nur auf diesem Gerät (storage.ts). In einen gespeicherten Lauf oder
//   Spaziergang kommen nur Name und Länge (PlannedSummary), nie die Punkte: so
//   verlässt keine geplante Linie rund um die Heimzone das Gerät.
// • Reine Funktionen, ohne React und ohne Speicher, damit sie testbar sind.

export interface LatLng { latitude: number; longitude: number }
export type RouteShape = 'line' | 'loop' | 'outBack';
export const ROUTE_SHAPES: readonly RouteShape[] = ['line', 'loop', 'outBack'];

export interface RoutePlan {
  id: string;
  name: string;
  shape: RouteShape;
  points: LatLng[];
  updatedAt: number;
}

/** Kopie der Strecke im laufenden Lauf/Spaziergang (übersteht Neustart, auch wenn die Strecke gelöscht wird). */
export interface RoutePlanSnapshot { id: string; name: string; shape: RouteShape; points: LatLng[] }

/** Was im gespeicherten Lauf/Spaziergang landet (synchronisiert): nur Name und Länge. */
export interface PlannedSummary { name: string; distanceM: number }

export const ROUTE_LIMITS = { points: 200, plans: 100, name: 60 } as const;
/** Mindestlänge einer speicherbaren Strecke (m). */
export const MIN_ROUTE_M = 20;
/** So nah (m) muss man an der Strecke sein, damit «noch … km» angezeigt wird. */
export const ON_ROUTE_M = 60;
/** Gehtempo, wenn es noch keine eigenen Zughund-Läufe gibt (km/h). */
export const WALK_KMH = 5;

const EARTH_M = 6371008.8;
const RAD = Math.PI / 180;

const validPoint = (p: unknown): p is LatLng => {
  const o = p as Partial<LatLng> | null;
  return !!o && typeof o.latitude === 'number' && typeof o.longitude === 'number'
    && Number.isFinite(o.latitude) && Number.isFinite(o.longitude)
    && Math.abs(o.latitude) <= 85 && Math.abs(o.longitude) <= 180;
};

/** Luftlinie zwischen zwei Punkten (m). */
export function segmentM(a: LatLng, b: LatLng): number {
  const h = Math.sin((b.latitude - a.latitude) * RAD / 2) ** 2
    + Math.cos(a.latitude * RAD) * Math.cos(b.latitude * RAD) * Math.sin((b.longitude - a.longitude) * RAD / 2) ** 2;
  return EARTH_M * 2 * Math.atan2(Math.sqrt(Math.min(1, h)), Math.sqrt(Math.max(0, 1 - h)));
}

export function lineM(points: readonly LatLng[]): number {
  let m = 0;
  for (let i = 1; i < points.length; i++) m += segmentM(points[i - 1], points[i]);
  return m;
}

/** Der ganze Weg, so wie er gelaufen wird (Runde: zurück zum Start; Hin & zurück: denselben Weg retour). */
export function expandedPath(points: readonly LatLng[], shape: RouteShape): LatLng[] {
  const base = points.map(p => ({ latitude: p.latitude, longitude: p.longitude }));
  if (base.length < 2) return base;
  if (shape === 'loop') return [...base, base[0]];
  if (shape === 'outBack') return [...base, ...base.slice(0, -1).reverse()];
  return base;
}

/** Gesamtlänge inkl. Rückweg (m). */
export function routeLengthM(points: readonly LatLng[], shape: RouteShape): number {
  return lineM(expandedPath(points, shape));
}

/** Länge des Schliessstücks einer Runde (letzter Punkt → Start), für den Hinweis «+0,48 km». */
export function closingM(points: readonly LatLng[]): number {
  return points.length >= 2 ? segmentM(points[points.length - 1], points[0]) : 0;
}

export class RoutePlanError extends Error {}

/** Liest eine gespeicherte Strecke robust; null bei unbrauchbaren Daten. */
export function parseRoutePlan(raw: unknown): RoutePlan | null {
  const o = raw as Partial<RoutePlan> | null;
  if (!o || typeof o !== 'object' || typeof o.id !== 'string' || !/^[a-zA-Z0-9-]{1,64}$/.test(o.id)) return null;
  const name = typeof o.name === 'string' ? o.name.trim().slice(0, ROUTE_LIMITS.name) : '';
  if (!name || !Array.isArray(o.points)) return null;
  const points = o.points.filter(validPoint).slice(0, ROUTE_LIMITS.points).map(p => ({ latitude: p.latitude, longitude: p.longitude }));
  if (points.length < 2) return null;
  const shape = ROUTE_SHAPES.includes(o.shape as RouteShape) ? o.shape as RouteShape : 'line';
  const updatedAt = typeof o.updatedAt === 'number' && Number.isFinite(o.updatedAt) ? o.updatedAt : 0;
  return { id: o.id, name, shape, points, updatedAt };
}

/** Prüft eine Strecke vor dem Speichern. Wirft RoutePlanError('NAME' | 'POINTS' | 'SHORT'). */
export function validateRoutePlan(plan: RoutePlan): RoutePlan {
  if (!plan.name.trim()) throw new RoutePlanError('NAME');
  const parsed = parseRoutePlan(plan);
  if (!parsed || parsed.points.length !== plan.points.length) throw new RoutePlanError('POINTS');
  if (routeLengthM(parsed.points, parsed.shape) < MIN_ROUTE_M) throw new RoutePlanError('SHORT');
  return parsed;
}

export function toSnapshot(plan: RoutePlan): RoutePlanSnapshot {
  return { id: plan.id, name: plan.name, shape: plan.shape, points: plan.points.map(p => ({ ...p })) };
}

/** Liest die Kopie aus einem Aufnahme-Puffer (ältere Puffer haben keine: null). */
export function parseSnapshot(raw: unknown): RoutePlanSnapshot | null {
  const p = parseRoutePlan(raw && typeof raw === 'object' ? { ...(raw as object), updatedAt: 0 } : raw);
  return p ? toSnapshot(p) : null;
}

export function summaryOf(plan: Pick<RoutePlanSnapshot, 'name' | 'points' | 'shape'>): PlannedSummary {
  return { name: plan.name.slice(0, ROUTE_LIMITS.name), distanceM: Math.round(routeLengthM(plan.points, plan.shape)) };
}

/** Liest Name + Länge aus gespeicherten Daten; ältere Läufe/Spaziergänge: null. */
export function parsePlannedSummary(raw: unknown): PlannedSummary | null {
  const o = raw as Partial<PlannedSummary> | null;
  if (!o || typeof o !== 'object' || typeof o.name !== 'string' || !o.name.trim()) return null;
  if (typeof o.distanceM !== 'number' || !Number.isFinite(o.distanceM) || o.distanceM <= 0 || o.distanceM > 1_000_000) return null;
  return { name: o.name.trim().slice(0, ROUTE_LIMITS.name), distanceM: Math.round(o.distanceM) };
}

// ── Unterwegs: wo auf der Strecke bin ich? ────────────────────────────────────
export interface PlanProgress { alongM: number; offM: number }

/**
 * Sucht die Stelle auf der Strecke, die zur aktuellen Position passt.
 *
 * Nur Stellen näher als ON_ROUTE_M zählen. Liegen mehrere in der Nähe (Hin & zurück auf
 * demselben Weg, Runde mit Kreuzung), gewinnt die, deren Streckenkilometer am nächsten bei
 * `priorM` liegt: zuletzt gefundene Stelle oder sonst die bisher gelaufene Distanz. So
 * springt die Anzeige auf dem Rückweg nicht auf den Hinweg zurück.
 * null = gerade nicht auf der Strecke (abweichen ist erlaubt, es gibt keine Warnung).
 */
export function planProgress(path: readonly LatLng[], position: LatLng, priorM: number): PlanProgress | null {
  if (path.length < 2 || !validPoint(position)) return null;
  // Lokale ebene Näherung in Metern rund um die Position (genau genug für < 1 km Umkreis).
  const kx = Math.cos(position.latitude * RAD) * RAD * EARTH_M;
  const ky = RAD * EARTH_M;
  let best: PlanProgress | null = null;
  let bestGap = Infinity;
  let along = 0;
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1], b = path[i];
    const ax = (a.longitude - position.longitude) * kx, ay = (a.latitude - position.latitude) * ky;
    const bx = (b.longitude - position.longitude) * kx, by = (b.latitude - position.latitude) * ky;
    const dx = bx - ax, dy = by - ay;
    const len2 = dx * dx + dy * dy;
    const t = len2 > 0 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len2)) : 0;
    const px = ax + t * dx, py = ay + t * dy;
    const off = Math.hypot(px, py);
    const segLen = segmentM(a, b);
    if (off <= ON_ROUTE_M) {
      const at = along + t * segLen;
      const gap = Math.abs(at - priorM);
      if (gap < bestGap || (gap === bestGap && best && off < best.offM)) { best = { alongM: at, offM: off }; bestGap = gap; }
    }
    along += segLen;
  }
  return best;
}

/** Geschätzte Minuten für eine Strecke bei einem Tempo in s/km. */
export function estimateMin(distanceM: number, paceSecPerKm: number): number {
  if (!(distanceM > 0) || !(paceSecPerKm > 0)) return 0;
  return Math.max(1, Math.round((distanceM / 1000) * paceSecPerKm / 60));
}

/** Eigenes Durchschnittstempo (s/km) aus den letzten Läufen; null ohne brauchbare Läufe. */
export function averagePace(runs: readonly { distanceM: number; durationS: number }[], max = 10): { paceSecPerKm: number; runs: number } | null {
  const usable = runs.filter(r => r.distanceM >= 300 && r.durationS >= 60).slice(0, max);
  const m = usable.reduce((s, r) => s + r.distanceM, 0);
  const s = usable.reduce((x, r) => x + r.durationS, 0);
  if (!usable.length || m <= 0) return null;
  const pace = s / (m / 1000);
  return pace >= 120 && pace <= 1800 ? { paceSecPerKm: pace, runs: usable.length } : null;
}

/** Bearbeiten im Zeichnen-Bildschirm (rein). */
export interface RouteEdit { points: LatLng[]; undo: LatLng[][]; selected: number | null }
export type RouteEditAction =
  | { type: 'add'; point: LatLng } | { type: 'move'; index: number; point: LatLng }
  | { type: 'select'; index: number | null } | { type: 'remove' } | { type: 'undo' };

export function editRoute(state: RouteEdit, action: RouteEditAction): RouteEdit {
  if (action.type === 'select') {
    return action.index === null || (action.index >= 0 && action.index < state.points.length) ? { ...state, selected: action.index } : state;
  }
  if (action.type === 'undo') {
    return state.undo.length ? { points: state.undo[state.undo.length - 1], undo: state.undo.slice(0, -1), selected: null } : state;
  }
  const points = [...state.points];
  let selected = state.selected;
  if (action.type === 'add') {
    if (!validPoint(action.point) || points.length >= ROUTE_LIMITS.points) return state;
    points.push({ latitude: action.point.latitude, longitude: action.point.longitude });
    selected = null;
  } else if (action.type === 'move') {
    if (!validPoint(action.point) || !points[action.index]) return state;
    points[action.index] = { latitude: action.point.latitude, longitude: action.point.longitude };
  } else {
    // Ohne Auswahl entfernt «Punkt löschen» den zuletzt gesetzten Punkt.
    const i = selected ?? points.length - 1;
    if (!points[i]) return state;
    points.splice(i, 1);
    selected = null;
  }
  return { points, selected, undo: [...state.undo.slice(-29), state.points] };
}

/** Kilometer-Marken entlang des Weges (für die Beschriftung beim Zeichnen). */
export function kmMarks(path: readonly LatLng[], maxMarks = 50): { km: number; at: LatLng }[] {
  const out: { km: number; at: LatLng }[] = [];
  let along = 0, next = 1000;
  for (let i = 1; i < path.length && out.length < maxMarks; i++) {
    const a = path[i - 1], b = path[i], len = segmentM(a, b);
    while (len > 0 && along + len >= next && out.length < maxMarks) {
      const t = (next - along) / len;
      out.push({ km: next / 1000, at: { latitude: a.latitude + (b.latitude - a.latitude) * t, longitude: a.longitude + (b.longitude - a.longitude) * t } });
      next += 1000;
    }
    along += len;
  }
  return out;
}
