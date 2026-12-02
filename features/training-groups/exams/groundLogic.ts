import { examTemplateById, type ExamTemplateId } from '@/features/tracking/utils/examTemplates';
import { stepsToMeters } from '@/features/tracking/utils/steps';
import type { GeoPoint, GroundField } from '@/features/tracking-exchange/groups/groundService';

// Reine Geometrie für den Fährtengelände-Planer. Kein React, kein Netz.
// Lokale ebene Näherung (Meter um den Schwerpunkt): für Felder von einigen hundert Metern genau genug.
// Ergebnis ist eine Planungshilfe; GPS weicht im Gelände einige Meter ab.

export type XY = { x: number; y: number };
const M_PER_DEG_LAT = 110_540;
const M_PER_DEG_LNG = 111_320;

/** Lokales ebenes Koordinatensystem in Metern um den Schwerpunkt der Punkte. */
export function frame(points: readonly GeoPoint[]) {
  const lat0 = points.reduce((a, p) => a + p.lat, 0) / points.length;
  const lng0 = points.reduce((a, p) => a + p.lng, 0) / points.length;
  const k = Math.cos((lat0 * Math.PI) / 180) * M_PER_DEG_LNG;
  return {
    to: (p: GeoPoint): XY => ({ x: (p.lng - lng0) * k, y: (p.lat - lat0) * M_PER_DEG_LAT }),
    from: (p: XY): GeoPoint => ({ lat: lat0 + p.y / M_PER_DEG_LAT, lng: lng0 + p.x / k }),
  };
}

function areaXY(poly: readonly XY[]): number {
  let a = 0;
  for (let i = 0; i < poly.length; i++) { const p = poly[i], q = poly[(i + 1) % poly.length]; a += p.x * q.y - q.x * p.y; }
  return Math.abs(a) / 2;
}

/** Fläche in m² (0 bei weniger als 3 Punkten). */
export function areaM2(points: readonly GeoPoint[]): number {
  if (points.length < 3) return 0;
  const f = frame(points);
  return areaXY(points.map(f.to));
}

/** Polygon an der Halbebene dir·p ≤ t (sign 1) bzw. ≥ t (sign −1) abschneiden (Sutherland–Hodgman). */
function clip(poly: readonly XY[], dir: XY, t: number, sign: 1 | -1): XY[] {
  const val = (p: XY) => sign * (p.x * dir.x + p.y * dir.y - t);
  const out: XY[] = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length], va = val(a), vb = val(b);
    if (va <= 0) out.push(a);
    if ((va < 0 && vb > 0) || (va > 0 && vb < 0)) {
      const s = va / (va - vb);
      out.push({ x: a.x + (b.x - a.x) * s, y: a.y + (b.y - a.y) * s });
    }
  }
  return out;
}

/** Hauptrichtung der Fläche (längste Ausdehnung), als Einheitsvektor. */
function mainAxis(poly: readonly XY[]): XY {
  let sxx = 0, syy = 0, sxy = 0;
  for (const p of poly) { sxx += p.x * p.x; syy += p.y * p.y; sxy += p.x * p.y; }
  const angle = 0.5 * Math.atan2(2 * sxy, sxx - syy);
  return { x: Math.cos(angle), y: Math.sin(angle) };
}

/**
 * Fläche in n gleich grosse Streifen quer zur längsten Ausdehnung teilen.
 * Gibt die Felder in Reihenfolge zurück (leer bei ungültiger Fläche).
 */
export function splitIntoFields(outline: readonly GeoPoint[], n: number): GeoPoint[][] {
  if (outline.length < 3 || n < 1) return [];
  const f = frame(outline);
  const poly = outline.map(f.to);
  const total = areaXY(poly);
  if (total < 1) return [];
  const dir = mainAxis(poly);
  const proj = poly.map(p => p.x * dir.x + p.y * dir.y);
  const lo = Math.min(...proj), hi = Math.max(...proj);
  const cuts = [lo];
  for (let k = 1; k < n; k++) {
    let a = cuts[cuts.length - 1], b = hi;
    const target = (total * k) / n;
    for (let i = 0; i < 50; i++) {
      const mid = (a + b) / 2;
      if (areaXY(clip(poly, dir, mid, 1)) < target) a = mid; else b = mid;
    }
    cuts.push((a + b) / 2);
  }
  cuts.push(hi);
  const out: GeoPoint[][] = [];
  for (let i = 0; i < n; i++) {
    const strip = clip(clip(poly, dir, cuts[i], -1), dir, cuts[i + 1], 1);
    if (strip.length >= 3) out.push(strip.map(f.from));
  }
  return out;
}

export function inside(p: XY, poly: readonly XY[]): boolean {
  let on = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if ((a.y > p.y) !== (b.y > p.y) && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) on = !on;
  }
  return on;
}

/** Abstand in Metern von einem Punkt zum Feld (0 = im Feld). */
export function distanceToFieldM(point: GeoPoint, polygon: readonly GeoPoint[]): number {
  if (polygon.length < 3) return Infinity;
  const f = frame(polygon);
  const poly = polygon.map(f.to), p = f.to(point);
  if (inside(p, poly)) return 0;
  let best = Infinity;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    const dx = b.x - a.x, dy = b.y - a.y, len = dx * dx + dy * dy;
    const s = len ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len)) : 0;
    best = Math.min(best, Math.hypot(p.x - (a.x + dx * s), p.y - (a.y + dy * s)));
  }
  return best;
}

/** Längere und kürzere Ausdehnung des Feldes in Metern (entlang/quer zur Hauptrichtung). */
export function fieldExtentM(polygon: readonly GeoPoint[]): { long: number; short: number } {
  if (polygon.length < 3) return { long: 0, short: 0 };
  const f = frame(polygon);
  const poly = polygon.map(f.to);
  const d = mainAxis(poly), n = { x: -d.y, y: d.x };
  const along = poly.map(p => p.x * d.x + p.y * d.y), across = poly.map(p => p.x * n.x + p.y * n.y);
  const a = Math.max(...along) - Math.min(...along), b = Math.max(...across) - Math.min(...across);
  return { long: Math.max(a, b), short: Math.min(a, b) };
}

/** Prüfungsvorlage zur Anmeldung (IGP 1–3, IFH 1–3), sonst null. */
export function templateFor(examType: string, level: string | null) {
  if ((examType !== 'igp' && examType !== 'ifh') || !level || !/^[123]$/.test(level)) return null;
  return examTemplateById(`${examType}${level}` as ExamTemplateId);
}

export type FieldCheck = 'ok' | 'small' | 'unknown';
/**
 * Grobe Prüfung, ob die Vorlage ins Feld passt: der längste Schenkel (Länge / Schenkel)
 * muss in die lange Seite passen, und das Feld sollte mindestens 30 m breit sein.
 * Nur Hinweis, keine Prüfungsordnungs-Kontrolle.
 */
export function checkField(polygon: readonly GeoPoint[], examType: string | null, level: string | null): { check: FieldCheck; legM: number | null } {
  const tpl = examType ? templateFor(examType, level) : null;
  if (!tpl) return { check: 'unknown', legM: null };
  const legM = Math.round(stepsToMeters(tpl.lengthSteps) / tpl.legs);
  const ext = fieldExtentM(polygon);
  return { check: ext.long >= legM && ext.short >= 30 ? 'ok' : 'small', legM };
}

/** Vorschlag Legezeit: Suchzeit minus Mindest-Liegezeit der Vorlage («HH:MM»), sonst null. */
export function suggestLayAt(searchAt: string | null, examType: string | null, level: string | null): string | null {
  const tpl = examType ? templateFor(examType, level) : null;
  if (!tpl || !searchAt || !/^\d{2}:\d{2}$/.test(searchAt)) return null;
  const total = Number(searchAt.slice(0, 2)) * 60 + Number(searchAt.slice(3)) - tpl.ageMinutes;
  if (total < 0) return null;
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

export const isTime = (v: string) => /^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(v);
/** Tracking-Prüfungsarten, für die ein Geländeplan Sinn ergibt. */
export const TRACK_KINDS = ['igp', 'ifh', 'fh'] as const;

/** Feldbezeichnung A, B, … Z, AA, AB … */
export function fieldLabel(i: number): string {
  let s = '', n = i;
  do { s = String.fromCharCode(65 + (n % 26)) + s; n = Math.floor(n / 26) - 1; } while (n >= 0);
  return s;
}

type EntryRef = { entryId: string; examType: string };
/** Nach dem Teilen: neue Felder A, B, … und die Tracking-Starts der Reihe nach zuteilen. */
export function fieldsFromSplit(polygons: readonly GeoPoint[][], entries: readonly EntryRef[], newId: () => string): GroundField[] {
  const track = entries.filter(e => (TRACK_KINDS as readonly string[]).includes(e.examType));
  return polygons.map((polygon, i) => ({
    fieldId: newId(), label: fieldLabel(i), polygon: [...polygon], entryId: track[i]?.entryId ?? null,
    layerUserId: null, layAt: null, searchAt: null, note: null, start: null,
  }));
}

/** Eigene Felder eines Mitglieds: als Leger:in oder als Hundeführer:in des zugeteilten Starts. */
export function myFields(fields: readonly GroundField[], userId: string | null, entries: readonly { entryId: string; handlerUserId: string }[]) {
  if (!userId) return [];
  const mine = new Set(entries.filter(e => e.handlerUserId === userId).map(e => e.entryId));
  return fields.flatMap(field => {
    const roles: ('layer' | 'handler')[] = [];
    if (field.layerUserId === userId) roles.push('layer');
    if (field.entryId && mine.has(field.entryId)) roles.push('handler');
    return roles.map(role => ({ field, role }));
  });
}

/** true, wenn eine Such- oder Legezeit nicht «HH:MM» ist. Leere Zeiten sind erlaubt. */
export function badTimes(fields: readonly GroundField[]): boolean {
  return fields.some(f => (f.layAt != null && f.layAt !== '' && !isTime(f.layAt)) || (f.searchAt != null && f.searchAt !== '' && !isTime(f.searchAt)));
}
export const hasTrackKind = (kinds: readonly string[]) => kinds.some(k => (TRACK_KINDS as readonly string[]).includes(k));

/** Länge einer Linie in Metern. */
export function pathLengthM(points: readonly GeoPoint[]): number {
  if (points.length < 2) return 0;
  const f = frame(points);
  const xy = points.map(f.to);
  let m = 0;
  for (let i = 1; i < xy.length; i++) m += Math.hypot(xy[i].x - xy[i - 1].x, xy[i].y - xy[i - 1].y);
  return m;
}

/**
 * Richtung des ersten Schenkels aus dem Wind (Grad, 0 = Nord). «with» = mit dem Wind
 * (Wind von hinten), «against» = gegen den Wind. Ohne Windangabe frei (null).
 */
export function firstHeading(windFrom: number | null, firstLeg: 'with' | 'against' | null): number | null {
  if (windFrom == null) return null;
  return firstLeg === 'against' ? windFrom : (windFrom + 180) % 360;
}

/** Fester Startwert je Feld, damit «Neuer Vorschlag» reproduzierbar weiterzählt. */
export function seedFor(fieldId: string, round: number): number {
  let h = 2166136261;
  for (let i = 0; i < fieldId.length; i++) h = Math.imul(h ^ fieldId.charCodeAt(i), 16777619);
  return (h + round * 7919) >>> 0;
}
