import {
  EXAM_ARTICLE_CORNER_CLEARANCE_STEPS, EXAM_MIN_STEPS_BETWEEN_CORNERS, EXAM_STEPS_AFTER_LAST_ARTICLE, type ExamTemplate,
} from '@/features/tracking/utils/examTemplates';
import { metersToSteps, stepsToMeters } from '@/features/tracking/utils/steps';
import type { GeoPoint } from '@/features/tracking-exchange/groups/groundService';
import { frame, inside, type XY } from './groundLogic';

// Fährtenvorschlag per Knopfdruck: legt eine Fährte nach der Prüfungsvorlage in ein Feld.
// Reine Geometrie, keine Geländekenntnis (Bewuchs, Gräben, Wege sieht die App nicht).
// Ergebnis ist eine Skizze für Leitung und Leger:in; gelegt wird im Gelände.

export interface TrackSketch {
  /** Abgang, Winkel, Ende. */
  points: GeoPoint[];
  articles: GeoPoint[];
  /** Schrittpositionen (geschätzt) für die Prüfung gegen die Vorlage. */
  cornerSteps: number[];
  articleSteps: number[];
  lengthSteps: number;
  /** Kleinster Abstand der Skizze zum Feldrand in Metern. */
  edgeClearanceM: number;
}
export interface SuggestOptions {
  seed: number;
  /** Richtung des ersten Schenkels in Grad (0 = Nord, 90 = Ost); ohne Angabe frei. */
  firstHeadingDeg?: number | null;
  /** Andere Fährten (z. B. Nachbarfelder), zu denen Abstand gehalten wird. */
  avoid?: readonly GeoPoint[][];
  /** Sperrlinien (Weg, Graben, Zaun, Strasse): nie kreuzen, Abstand halten. */
  barriers?: readonly GeoPoint[][];
  /** Zufahrt bzw. gewünschter Abgang: die Fährte beginnt möglichst nah daran. */
  access?: GeoPoint | null;
  /** Mindestabstand zu Sperrlinien (m). */
  barrierM?: number;
  /** Mindestabstand zum Feldrand (m). */
  edgeMarginM?: number;
  /** Mindestabstand zu anderen Fährten und zwischen nicht benachbarten Schenkeln (m). */
  spacingM?: number;
  tries?: number;
}

/** Kleiner deterministischer Zufallsgenerator (gleicher Seed → gleiche Skizze). */
export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function segDist(p: XY, a: XY, b: XY): number {
  const dx = b.x - a.x, dy = b.y - a.y, len = dx * dx + dy * dy;
  const s = len ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len)) : 0;
  return Math.hypot(p.x - (a.x + dx * s), p.y - (a.y + dy * s));
}
const edgeDist = (p: XY, poly: readonly XY[]) => Math.min(...poly.map((a, i) => segDist(p, a, poly[(i + 1) % poly.length])));
function segsDist(a: XY, b: XY, c: XY, d: XY): number {
  const cross = (o: XY, p: XY, q: XY) => (p.x - o.x) * (q.y - o.y) - (p.y - o.y) * (q.x - o.x);
  const d1 = cross(c, d, a), d2 = cross(c, d, b), d3 = cross(a, b, c), d4 = cross(a, b, d);
  if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) return 0;
  return Math.min(segDist(a, c, d), segDist(b, c, d), segDist(c, a, b), segDist(d, a, b));
}
function sample(points: readonly XY[], every: number): XY[] {
  const out: XY[] = [points[0]];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i], len = Math.hypot(b.x - a.x, b.y - a.y), n = Math.max(1, Math.ceil(len / every));
    for (let k = 1; k <= n; k++) out.push({ x: a.x + ((b.x - a.x) * k) / n, y: a.y + ((b.y - a.y) * k) / n });
  }
  return out;
}
function pointAt(points: readonly XY[], meters: number): XY {
  let left = meters;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i], len = Math.hypot(b.x - a.x, b.y - a.y);
    if (left <= len || i === points.length - 1) { const s = len ? Math.min(1, left / len) : 0; return { x: a.x + (b.x - a.x) * s, y: a.y + (b.y - a.y) * s }; }
    left -= len;
  }
  return points[points.length - 1];
}

/** Schrittpositionen der Gegenstände: Zwischengegenstände je auf eigenem Schenkel, der letzte am Ende. */
function placeArticles(t: ExamTemplate, cornerSteps: number[], totalSteps: number, rand: () => number): number[] | null {
  const legStarts = [0, ...cornerSteps], legEnds = [...cornerSteps, totalSteps];
  const middle = t.articles - 1;
  const usable = t.legs - 1;                       // letzter Schenkel trägt den Schlussgegenstand
  if (middle > usable) return null;
  const out: number[] = [];
  let leg = 0;
  for (let i = 0; i < middle; i++) {
    // gleichmässig verteilen, aber nie vor dem frühesten erlaubten Schenkel
    leg = Math.max(leg, Math.floor((i * usable) / middle));
    let placed = false;
    for (; leg < usable && !placed; leg++) {
      if (usable - leg < middle - i) return null;
      const lo = Math.max(legStarts[leg] + EXAM_ARTICLE_CORNER_CLEARANCE_STEPS, out.length === 0 ? t.firstArticleMinSteps : 0);
      const hi = legEnds[leg] - EXAM_ARTICLE_CORNER_CLEARANCE_STEPS;
      if (hi >= lo) { out.push(Math.round(lo + (hi - lo) * (0.3 + 0.4 * rand()))); placed = true; }
    }
    if (!placed) return null;
  }
  const last = totalSteps - EXAM_STEPS_AFTER_LAST_ARTICLE;
  if (last - legStarts[t.legs - 1] < EXAM_ARTICLE_CORNER_CLEARANCE_STEPS) return null;
  out.push(last);
  return out;
}

/**
 * Fährte nach Vorlage ins Feld legen. Probiert Abgang, Richtung, Schenkellängen und
 * Winkelseiten zufällig (Seed) und nimmt die Variante mit dem grössten Abstand zum Rand.
 * null, wenn keine Variante passt (Feld zu klein oder zu verwinkelt).
 * Der Halbkreis-Schenkel der IFH 3 wird als gerader Schenkel skizziert.
 */
export function suggestTrack(polygon: readonly GeoPoint[], t: ExamTemplate, o: SuggestOptions): TrackSketch | null {
  if (polygon.length < 3) return null;
  const f = frame(polygon);
  const poly = polygon.map(f.to);
  const margin = o.edgeMarginM ?? 10, spacing = o.spacingM ?? 25;
  const avoid = (o.avoid ?? []).filter(a => a.length >= 2).map(a => a.map(f.to));
  const barriers = (o.barriers ?? []).filter(a => a.length >= 2).map(a => a.map(f.to));
  const barrierM = o.barrierM ?? 15;
  const access = o.access ? f.to(o.access) : null;
  const rand = rng(o.seed);
  const xs = poly.map(p => p.x), ys = poly.map(p => p.y);
  const box = { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
  const totalSteps = t.lengthSteps + EXAM_STEPS_AFTER_LAST_ARTICLE;
  const totalM = stepsToMeters(totalSteps);
  const minLegM = stepsToMeters(EXAM_MIN_STEPS_BETWEEN_CORNERS + EXAM_ARTICLE_CORNER_CLEARANCE_STEPS);
  let best: { pts: XY[]; clear: number; score: number; cornerSteps: number[]; articleSteps: number[] } | null = null;

  for (let tryNo = 0; tryNo < (o.tries ?? 400); tryNo++) {
    // Mit Zufahrt: Abgang in wachsendem Umkreis um die Zufahrt suchen, sonst irgendwo im Feld.
    const r = 10 + tryNo * 0.75, a = rand() * 2 * Math.PI, d = Math.sqrt(rand()) * r;
    const start = access ? { x: access.x + Math.cos(a) * d, y: access.y + Math.sin(a) * d }
      : { x: box.x0 + (box.x1 - box.x0) * rand(), y: box.y0 + (box.y1 - box.y0) * rand() };
    if (!inside(start, poly)) continue;
    // Schenkellängen um den Mittelwert streuen, Summe = Gesamtlänge
    const w = Array.from({ length: t.legs }, () => 0.75 + 0.5 * rand());
    const sum = w.reduce((a, b) => a + b, 0);
    const lens = w.map(x => (x / sum) * totalM);
    if (lens.some(l => l < minLegM)) continue;
    // Winkel: rechtwinklig, Spitzwinkel (45°) an zufälligen Winkeln
    const acute = new Set<number>();
    while (acute.size < t.acuteCorners) acute.add(Math.floor(rand() * t.corners));
    let heading = o.firstHeadingDeg != null ? ((o.firstHeadingDeg + (rand() - 0.5) * 30) * Math.PI) / 180 : rand() * 2 * Math.PI;
    // Schenkel für Schenkel legen; an jedem Winkel die Seite nehmen, die passt (zufällige Reihenfolge).
    const pts: XY[] = [start];
    const legOk = (a: XY, b: XY) => {
      if (!sample([a, b], 4).every(p => inside(p, poly) && edgeDist(p, poly) >= margin)) return false;
      for (let j = 0; j < pts.length - 2; j++) if (segsDist(a, b, pts[j], pts[j + 1]) < spacing) return false;
      for (const other of avoid) for (let k = 0; k < other.length - 1; k++) if (segsDist(a, b, other[k], other[k + 1]) < spacing) return false;
      for (const bar of barriers) for (let k = 0; k < bar.length - 1; k++) if (segsDist(a, b, bar[k], bar[k + 1]) < barrierM) return false;
      return true;
    };
    let ok = true;
    for (let i = 0; i < t.legs && ok; i++) {
      const p = pts[pts.length - 1];
      const turn = i === 0 ? 0 : (acute.has(i - 1) ? (3 * Math.PI) / 4 : Math.PI / 2);
      const signs = i === 0 ? [0] : rand() < 0.5 ? [-1, 1] : [1, -1];
      ok = false;
      for (const sign of signs) {
        const h = heading + sign * turn;
        // Kompass: 0 = Nord (y), 90 = Ost (x)
        const q = { x: p.x + Math.sin(h) * lens[i], y: p.y + Math.cos(h) * lens[i] };
        if (legOk(p, q)) { pts.push(q); heading = h; ok = true; break; }
      }
    }
    if (!ok) continue;
    const clear = Math.min(...sample(pts, 4).map(p => edgeDist(p, poly)));
    // Ohne Zufahrt: möglichst weit weg vom Rand. Mit Zufahrt: Abgang möglichst nah dran.
    const score = access ? -Math.hypot(start.x - access.x, start.y - access.y) + Math.min(clear, 30) / 10 : clear;
    if (best && score <= best.score) continue;
    const cornerSteps: number[] = [];
    let acc = 0;
    for (let i = 1; i < pts.length - 1; i++) { acc += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y); cornerSteps.push(metersToSteps(acc)); }
    if (cornerSteps.some((c, i) => c - (i ? cornerSteps[i - 1] : 0) < EXAM_MIN_STEPS_BETWEEN_CORNERS)) continue;
    const articleSteps = placeArticles(t, cornerSteps, totalSteps, rand);
    if (!articleSteps) continue;
    best = { pts, clear, score, cornerSteps, articleSteps };
  }
  if (!best) return null;

  return {
    points: best.pts.map(f.from), articles: best.articleSteps.map(st => f.from(pointAt(best!.pts, stepsToMeters(st)))),
    cornerSteps: best.cornerSteps, articleSteps: best.articleSteps, lengthSteps: totalSteps, edgeClearanceM: Math.round(best.clear),
  };
}
