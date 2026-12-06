import type { GeoPoint, GroundField } from '@/features/tracking-exchange/groups/groundService';
import { checkField, frame, isTime } from './groundLogic';

// Übersicht und Druckblatt des Fährtengeländes (Planer im Browser). Reine Funktionen ohne UI.

const FIELD_COLORS = ['#00FFCC', '#FFB800', '#7AA2FF', '#FF7AC8', '#9BE15D', '#FF8A5B'];
/** Farbe eines Feldes nach seiner Reihenfolge; Karte, Tabelle und Druckblatt nutzen dieselbe. */
export const fieldColor = (i: number) => FIELD_COLORS[((i % FIELD_COLORS.length) + FIELD_COLORS.length) % FIELD_COLORS.length];

/** Mindestabstand zwischen zwei Legezeiten derselben Leger:in (Minuten). */
export const LAYER_GAP_MIN = 30;

const minutes = (v: string | null) => (v && isTime(v) ? Number(v.slice(0, 2)) * 60 + Number(v.slice(3, 5)) : null);

export interface LayerLoad { layerUserId: string; labels: string[]; gapMin: number | null; ok: boolean }

/**
 * Leger:innen mit mehr als einem Feld. gapMin = kürzester Abstand zwischen ihren Legezeiten
 * (null, wenn weniger als zwei Zeiten gesetzt sind). ok = Abstand reicht oder ist nicht bestimmbar.
 */
export function layerLoads(fields: readonly GroundField[], minGap = LAYER_GAP_MIN): LayerLoad[] {
  const by = new Map<string, GroundField[]>();
  for (const f of fields) {
    if (!f.layerUserId) continue;
    by.set(f.layerUserId, [...(by.get(f.layerUserId) ?? []), f]);
  }
  const out: LayerLoad[] = [];
  for (const [layerUserId, list] of by) {
    if (list.length < 2) continue;
    const times = list.map(f => minutes(f.layAt)).filter((m): m is number => m != null).sort((a, b) => a - b);
    let gap: number | null = null;
    for (let i = 1; i < times.length; i++) gap = gap == null ? times[i] - times[i - 1] : Math.min(gap, times[i] - times[i - 1]);
    out.push({ layerUserId, labels: list.map(f => f.label), gapMin: gap, ok: gap == null || gap >= minGap });
  }
  return out;
}

export interface EntryKind { examType: string; examLevel: string | null }
export interface PlanCheck {
  /** Felder mit Start und bekannter Vorlage. */
  sized: number;
  /** Davon gross genug. */
  sizedOk: number;
  /** Felder ohne Start bzw. ohne Leger:in. */
  noEntry: number; noLayer: number;
  /** Starts (Fährte), die noch keinem Feld zugeteilt sind. */
  openEntries: number;
  layers: LayerLoad[];
  permissionOk: boolean;
}

/** Prüfpunkte vor dem Speichern. Warnen nur; Speichern bleibt möglich (der Server prüft selbst). */
export function planCheck(
  fields: readonly GroundField[], entryOf: (id: string | null) => EntryKind | null, trackEntryIds: readonly string[], permissionOk: boolean,
): PlanCheck {
  let sized = 0, sizedOk = 0;
  for (const f of fields) {
    const e = entryOf(f.entryId);
    const c = checkField(f.polygon, e?.examType ?? null, e?.examLevel ?? null);
    if (c.check === 'unknown') continue;
    sized++;
    if (c.check === 'ok') sizedOk++;
  }
  const used = new Set(fields.map(f => f.entryId).filter(Boolean));
  return {
    sized, sizedOk,
    noEntry: fields.filter(f => !f.entryId).length,
    noLayer: fields.filter(f => !f.layerUserId).length,
    openEntries: trackEntryIds.filter(id => !used.has(id)).length,
    layers: layerLoads(fields),
    permissionOk,
  };
}

export const escapeHtml = (s: string) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

/** Projiziert Flächen in ein SVG-Rechteck (Norden oben, Seitenverhältnis bleibt). */
export function projectToBox(all: readonly GeoPoint[], width: number, height: number, pad = 16) {
  const f = frame(all.length ? all : [{ lat: 0, lng: 0 }]);
  const pts = all.map(f.to);
  const xs = pts.map(p => p.x), ys = pts.map(p => p.y);
  const minX = Math.min(...xs, 0), maxX = Math.max(...xs, 0), minY = Math.min(...ys, 0), maxY = Math.max(...ys, 0);
  const spanX = Math.max(maxX - minX, 1), spanY = Math.max(maxY - minY, 1);
  const k = Math.min((width - 2 * pad) / spanX, (height - 2 * pad) / spanY);
  const offX = (width - spanX * k) / 2, offY = (height - spanY * k) / 2;
  return (p: GeoPoint) => {
    const q = f.to(p);
    return { x: Math.round((offX + (q.x - minX) * k) * 10) / 10, y: Math.round((offY + (maxY - q.y) * k) * 10) / 10 };
  };
}

export interface PrintRow { label: string; color: string; start: string; layer: string; layAt: string; searchAt: string; note: string }
export interface PrintSheet {
  lang: string; title: string; subtitle: string;
  outline: GeoPoint[]; fields: { label: string; color: string; polygon: GeoPoint[]; start: GeoPoint | null }[];
  rows: PrintRow[];
  labels: { field: string; start: string; layer: string; layAt: string; searchAt: string; note: string; permission: string; footer: string };
}

/** Druckblatt (HTML) für die Leitung: Skizze der Felder ohne Kartenhintergrund und die Zuteilung. */
export function groundPrintHtml(s: PrintSheet): string {
  const W = 720, H = 420;
  const all = [...s.outline, ...s.fields.flatMap(f => f.polygon)];
  const at = projectToBox(all, W, H);
  const poly = (ps: readonly GeoPoint[]) => ps.map(p => { const q = at(p); return `${q.x},${q.y}`; }).join(' ');
  const center = (ps: readonly GeoPoint[]) => {
    const q = ps.map(at);
    return { x: q.reduce((a, b) => a + b.x, 0) / q.length, y: q.reduce((a, b) => a + b.y, 0) / q.length };
  };
  const shapes = [
    s.outline.length >= 3 ? `<polygon points="${poly(s.outline)}" fill="none" stroke="#333" stroke-width="2" stroke-dasharray="8 5"/>` : '',
    ...s.fields.filter(f => f.polygon.length >= 3).map(f => {
      const c = center(f.polygon);
      const start = f.start ? at(f.start) : null;
      return `<polygon points="${poly(f.polygon)}" fill="${f.color}" fill-opacity="0.22" stroke="${f.color}" stroke-width="2"/>`
        + `<text x="${c.x}" y="${c.y}" text-anchor="middle" dominant-baseline="middle" font-size="16" font-weight="700">${escapeHtml(f.label)}</text>`
        + (start ? `<circle cx="${start.x}" cy="${start.y}" r="5" fill="#fff" stroke="#000" stroke-width="2"/>` : '');
    }),
  ].join('');
  const svg = all.length >= 3
    ? `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="${escapeHtml(s.title)}">${shapes}<text x="${W - 20}" y="26" font-size="14" font-weight="700" text-anchor="middle">N ↑</text></svg>`
    : '';
  const l = s.labels;
  const rows = s.rows.map(r => `<tr><td><span class="sw" style="background:${r.color}"></span>${escapeHtml(r.label)}</td><td>${escapeHtml(r.start)}</td>`
    + `<td>${escapeHtml(r.layer)}</td><td>${escapeHtml(r.layAt)}</td><td>${escapeHtml(r.searchAt)}</td><td>${escapeHtml(r.note)}</td></tr>`).join('');
  return `<!doctype html><html lang="${escapeHtml(s.lang)}"><head><meta charset="utf-8"><title>${escapeHtml(s.title)}</title><style>
body{font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:#111;margin:24px}h1{font-size:20px;margin:0}p{margin:4px 0 12px;color:#444}
svg{border:1px solid #ccc;border-radius:8px;margin:8px 0 16px}table{width:100%;border-collapse:collapse;font-size:13px}
th{text-align:left;border-bottom:2px solid #333;padding:6px}td{border-bottom:1px solid #ccc;padding:6px;vertical-align:top}
.sw{display:inline-block;width:10px;height:10px;border-radius:2px;margin-right:6px;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.f{margin-top:16px;font-size:11px;color:#555}@media print{body{margin:10mm}}
</style></head><body><h1>${escapeHtml(s.title)}</h1><p>${escapeHtml(s.subtitle)}</p>${svg}
<table><thead><tr><th>${escapeHtml(l.field)}</th><th>${escapeHtml(l.start)}</th><th>${escapeHtml(l.layer)}</th><th>${escapeHtml(l.layAt)}</th><th>${escapeHtml(l.searchAt)}</th><th>${escapeHtml(l.note)}</th></tr></thead>
<tbody>${rows}</tbody></table><p>${escapeHtml(l.permission)}</p><p class="f">${escapeHtml(l.footer)}</p></body></html>`;
}
