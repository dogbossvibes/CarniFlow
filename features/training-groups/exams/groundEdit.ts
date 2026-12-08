import { GROUND_LIMITS, type GeoPoint, type GroundBarrier, type GroundField } from '@/features/tracking-exchange/groups/groundService';
import { areaM2, pathLengthM } from './groundLogic';

// Reine Bearbeitungs-Helfer für das Fährtengelände (Browser-Planer). Keine Speicherung hier:
// alles bleibt ungespeicherter Entwurf, bis die Leitung «Speichern» drückt.

/** Eckpunkt entfernen; ungültiger Index lässt die Umrandung unverändert. */
export function removePoint(outline: readonly GeoPoint[], index: number): GeoPoint[] {
  if (index < 0 || index >= outline.length) return [...outline];
  return outline.filter((_, i) => i !== index);
}

/** Punkt nach Ecke {@link index} einfügen (bei geschlossener Fläche auch zwischen letzter und erster Ecke). */
export function insertPoint(outline: readonly GeoPoint[], index: number, p: GeoPoint): GeoPoint[] {
  if (outline.length >= GROUND_LIMITS.outline || index < 0 || index >= outline.length) return [...outline];
  return [...outline.slice(0, index + 1), p, ...outline.slice(index + 1)];
}

export const midpoint = (a: GeoPoint, b: GeoPoint): GeoPoint => ({ lat: (a.lat + b.lat) / 2, lng: (a.lng + b.lng) / 2 });

/** Mittelpunkte der Kanten; der Eintrag gehört zur Kante nach Ecke {@link after}. */
export function edgeMidpoints(outline: readonly GeoPoint[]): { after: number; p: GeoPoint }[] {
  if (outline.length < 2 || outline.length >= GROUND_LIMITS.outline) return [];
  const edges = outline.length >= 3 ? outline.length : 1;
  return Array.from({ length: edges }, (_, i) => ({ after: i, p: midpoint(outline[i], outline[(i + 1) % outline.length]) }));
}

/** Umfang der geschlossenen Fläche in Metern. */
export function perimeterM(outline: readonly GeoPoint[]): number {
  if (outline.length < 3) return pathLengthM(outline);
  return pathLengthM([...outline, outline[0]]);
}

/** Begrenzter Verlauf für Rückgängig/Wiederholen. */
export const HISTORY_MAX = 100;
export type History<T> = { past: T[]; future: T[] };
export const emptyHistory = <T>(): History<T> => ({ past: [], future: [] });
export function record<T>(h: History<T>, current: T): History<T> {
  return { past: [...h.past, current].slice(-HISTORY_MAX), future: [] };
}
export function undo<T>(h: History<T>, current: T): { history: History<T>; value: T } | null {
  if (!h.past.length) return null;
  return { history: { past: h.past.slice(0, -1), future: [current, ...h.future].slice(0, HISTORY_MAX) }, value: h.past[h.past.length - 1] };
}
export function redo<T>(h: History<T>, current: T): { history: History<T>; value: T } | null {
  if (!h.future.length) return null;
  return { history: { past: [...h.past, current].slice(-HISTORY_MAX), future: h.future.slice(1) }, value: h.future[0] };
}

export type StepKey = 'outline' | 'terrain' | 'fields' | 'sketch' | 'assign';
export type StepState = 'done' | 'current' | 'todo' | 'optional';
export type Step = { key: StepKey; state: StepState; n?: number; of?: number; ha?: number };

/**
 * Fortschritt in fünf Schritten. «Sperrlinien und Zufahrt» ist freiwillig: sie zählen als erledigt,
 * sobald etwas eingetragen ist, halten den Ablauf sonst aber nicht auf.
 */
export function groundSteps(d: { outline: readonly GeoPoint[]; fields: readonly GroundField[]; barriers: readonly GroundBarrier[]; access: GeoPoint | null }, starts: number): Step[] {
  const outlineDone = d.outline.length >= 3;
  const terrainN = d.barriers.length + (d.access ? 1 : 0);
  const fieldsDone = d.fields.length > 0;
  const sketched = d.fields.filter(f => f.sketch).length;
  const assigned = d.fields.filter(f => f.entryId && f.layerUserId).length;
  const done: Record<StepKey, boolean> = {
    outline: outlineDone, terrain: terrainN > 0, fields: fieldsDone,
    sketch: fieldsDone && sketched === d.fields.length, assign: fieldsDone && assigned === d.fields.length,
  };
  const order: StepKey[] = ['outline', 'terrain', 'fields', 'sketch', 'assign'];
  const required = order.filter(k => k !== 'terrain');
  const current = required.find(k => !done[k]) ?? null;
  return order.map(key => {
    const extra = key === 'outline' ? { ha: outlineDone ? areaM2(d.outline) / 10_000 : undefined, n: d.outline.length }
      : key === 'terrain' ? { n: terrainN }
      : key === 'fields' ? { n: d.fields.length, of: starts }
      : key === 'sketch' ? { n: sketched, of: d.fields.length }
      : { n: assigned, of: d.fields.length };
    let state: StepState = done[key] ? 'done' : key === current ? 'current' : 'todo';
    if (key === 'terrain' && !done.terrain) state = outlineDone ? 'optional' : 'todo';
    return { key, state, ...extra };
  });
}
