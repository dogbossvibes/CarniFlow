// Agility – Datenmodell und reine Logik (Läufe messen, Fehler zählen, Auswertung).
// Kein React, kein Netz, kein Speicher.
//
// Grundsatz (wie Zughundesport/Mantrailing): eigener Sitzungstyp
// training_sessions.type = 'agility'. Fährten (type = 'track'), Mantrails und
// Zughund-Läufe werden nie berührt; ihre Abfragen filtern auf ihren eigenen Typ.
// Alle Angaben liegen in der bestehenden Spalte track_data.agility (lokal:
// payload_json.agility) – keine neue Tabelle, keine Migration.

export const AGILITY_SESSION_TYPE = 'agility' as const;
export const AGILITY_CATEGORY = 'Agility' as const;          // = Sparten-Label
export const AGILITY_DISCIPLINE_KEY = 'agility' as const;    // = Sparten-Key
export const AGILITY_DATA_VERSION = 1 as const;

/** Was wird geübt: ganzer Parcours, eine Sequenz oder ein einzelnes Gerät. */
export type RunMode = 'course' | 'sequence' | 'obstacle';
export const RUN_MODES: readonly RunMode[] = ['course', 'sequence', 'obstacle'];

/** Wo ist der Fehler passiert? Feste Liste, damit die Auswertung zählen kann. */
export type FaultSpot =
  | 'jump' | 'tire' | 'longJump' | 'wall' | 'tunnel' | 'weave'
  | 'aFrame' | 'dogWalk' | 'seesaw' | 'table' | 'other';
export const FAULT_SPOTS: readonly FaultSpot[] = [
  'jump', 'tire', 'longJump', 'wall', 'tunnel', 'weave', 'aFrame', 'dogWalk', 'seesaw', 'table', 'other',
];

/** Art eines Fehlers. «Fehler» = Stange/Kontaktzone, «Verweigerung» = Stopp/Vorbeilauf. */
export type FaultKind = 'fault' | 'refusal' | 'weave';
export const FAULT_KINDS: readonly FaultKind[] = ['fault', 'refusal', 'weave'];

export interface FaultMark { kind: FaultKind; spot: FaultSpot | null }

export interface AgilityRun {
  id: string;
  mode: RunMode;
  startedAt: string;
  /** Laufzeit in Millisekunden (gerundet auf Hundertstel). */
  timeMs: number;
  faults: number;
  refusals: number;
  weaveFaults: number;
  disqualified: boolean;
  /** Fehlerorte, falls angegeben (für «Wo die Fehler passieren»). */
  marks: FaultMark[];
  note: string | null;
  /** Video im Speicher (training-videos), falls aufgenommen und hochgeladen. */
  videoUrl: string | null;
}

export interface AgilityData {
  v: typeof AGILITY_DATA_VERSION;
  dogId: string;
  startedAt: string;
  endedAt: string | null;
  runs: AgilityRun[];
}

export const MAX_RUNS = 60;
export const MAX_COUNT = 99;
export const MAX_TIME_MS = 30 * 60 * 1000;   // 30 min: alles darüber ist ein vergessener Stopp
export const MAX_NOTE = 500;

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj | null => (v && typeof v === 'object' && !Array.isArray(v) ? v as Obj : null);
const str = (v: unknown): string | null => (typeof v === 'string' && v.length > 0 ? v : null);
const count = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(MAX_COUNT, Math.round(v))) : 0);

export function clampTimeMs(ms: number): number {
  if (!Number.isFinite(ms) || ms <= 0) return 0;
  return Math.min(MAX_TIME_MS, Math.round(ms / 10) * 10);
}

export function parseMark(raw: unknown): FaultMark | null {
  const o = obj(raw);
  if (!o || !FAULT_KINDS.includes(o.kind as FaultKind)) return null;
  return { kind: o.kind as FaultKind, spot: FAULT_SPOTS.includes(o.spot as FaultSpot) ? o.spot as FaultSpot : null };
}

export function parseRun(raw: unknown): AgilityRun | null {
  const o = obj(raw);
  const id = str(o?.id);
  const startedAt = str(o?.startedAt);
  if (!o || !id || !startedAt) return null;
  const timeMs = typeof o.timeMs === 'number' ? clampTimeMs(o.timeMs) : 0;
  const note = typeof o.note === 'string' && o.note.trim() ? o.note.trim().slice(0, MAX_NOTE) : null;
  return {
    id, startedAt, timeMs,
    mode: RUN_MODES.includes(o.mode as RunMode) ? o.mode as RunMode : 'course',
    faults: count(o.faults), refusals: count(o.refusals), weaveFaults: count(o.weaveFaults),
    disqualified: o.disqualified === true,
    marks: Array.isArray(o.marks) ? o.marks.map(parseMark).filter((m): m is FaultMark => !!m).slice(0, MAX_COUNT * 3) : [],
    note,
    videoUrl: str(o.videoUrl),
  };
}

/** Liest gespeicherte Agility-Angaben. Unbekannte Felder werden ignoriert, kaputte Läufe übersprungen. */
export function parseAgilityData(raw: unknown): AgilityData | null {
  const o = obj(raw);
  const dogId = str(o?.dogId);
  const startedAt = str(o?.startedAt);
  if (!o || !dogId || !startedAt) return null;
  return {
    v: AGILITY_DATA_VERSION, dogId, startedAt,
    endedAt: str(o.endedAt),
    runs: Array.isArray(o.runs) ? o.runs.map(parseRun).filter((r): r is AgilityRun => !!r).slice(0, MAX_RUNS) : [],
  };
}

// ── Auswertung ───────────────────────────────────────────────────────────────

export function isClean(run: Pick<AgilityRun, 'faults' | 'refusals' | 'weaveFaults' | 'disqualified'>): boolean {
  return !run.disqualified && run.faults === 0 && run.refusals === 0 && run.weaveFaults === 0;
}

export function totalFaults(run: Pick<AgilityRun, 'faults' | 'refusals' | 'weaveFaults'>): number {
  return run.faults + run.refusals + run.weaveFaults;
}

/** Bestzeit = schnellster gültiger Lauf (nicht disqualifiziert, Zeit > 0). Gleiche Art, falls angegeben. */
export function bestRun(runs: readonly AgilityRun[], mode?: RunMode): AgilityRun | null {
  let best: AgilityRun | null = null;
  for (const r of runs) {
    if (r.disqualified || r.timeMs <= 0 || (mode && r.mode !== mode)) continue;
    if (!best || r.timeMs < best.timeMs) best = r;
  }
  return best;
}

export interface FaultSpotCount { spot: FaultSpot; kind: FaultKind; count: number }

/** Häufigste Fehlerorte (Ort + Art), absteigend. Fehler ohne Ort zählen nicht mit. */
export function faultHotspots(runs: readonly AgilityRun[], limit = 4): FaultSpotCount[] {
  const map = new Map<string, FaultSpotCount>();
  for (const r of runs) for (const m of r.marks) {
    if (!m.spot) continue;
    const key = `${m.spot}:${m.kind}`;
    const cur = map.get(key) ?? { spot: m.spot, kind: m.kind, count: 0 };
    cur.count += 1;
    map.set(key, cur);
  }
  return [...map.values()].sort((a, b) => b.count - a.count || a.spot.localeCompare(b.spot)).slice(0, limit);
}

export interface AgilityStats {
  runs: number;
  clean: number;
  /** Anteil fehlerfreier Läufe 0–100, null ohne Läufe. */
  cleanPct: number | null;
  bestTimeMs: number | null;
  hotspots: FaultSpotCount[];
}

export function statsFor(runs: readonly AgilityRun[]): AgilityStats {
  const clean = runs.filter(isClean).length;
  const best = bestRun(runs, 'course') ?? bestRun(runs);
  return {
    runs: runs.length, clean,
    cleanPct: runs.length ? Math.round((clean / runs.length) * 100) : null,
    bestTimeMs: best?.timeMs ?? null,
    hotspots: faultHotspots(runs),
  };
}

/** Montag 00:00 (lokal) der Woche von `d`. */
export function weekStart(d: Date): Date {
  const x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const day = (x.getDay() + 6) % 7;   // Mo = 0
  x.setDate(x.getDate() - day);
  return x;
}

/** ISO-Kalenderwoche (für die Achsenbeschriftung). */
export function isoWeek(d: Date): number {
  const x = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  const day = x.getUTCDay() || 7;
  x.setUTCDate(x.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(x.getUTCFullYear(), 0, 1));
  return Math.ceil(((x.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
}

export interface WeekBest { weekStart: string; week: number; bestMs: number }

/** Bestzeit je Woche (nur ganze Parcours, sonst alle Arten), älteste zuerst, höchstens `weeks` Wochen. */
export function bestPerWeek(runs: readonly AgilityRun[], weeks = 6): WeekBest[] {
  const pool = runs.some(r => r.mode === 'course' && !r.disqualified && r.timeMs > 0) ? runs.filter(r => r.mode === 'course') : runs;
  const map = new Map<string, WeekBest>();
  for (const r of pool) {
    if (r.disqualified || r.timeMs <= 0) continue;
    const d = new Date(r.startedAt);
    if (Number.isNaN(d.getTime())) continue;
    const ws = weekStart(d);
    const key = ws.toISOString();
    const cur = map.get(key);
    if (!cur || r.timeMs < cur.bestMs) map.set(key, { weekStart: key, week: isoWeek(ws), bestMs: r.timeMs });
  }
  return [...map.values()].sort((a, b) => a.weekStart.localeCompare(b.weekStart)).slice(-weeks);
}

/** Läufe der letzten `days` Tage (bezogen auf `now`). */
export function runsSince(runs: readonly AgilityRun[], days: number, now = Date.now()): AgilityRun[] {
  const from = now - days * 86400000;
  return runs.filter(r => { const t = Date.parse(r.startedAt); return Number.isFinite(t) && t >= from; });
}

/** Zeit «32,48» (Sekunden mit Hundertsteln, Komma nach Sprache). Über 60 s: «1:02,30». */
export function formatRunTime(ms: number, locale = 'de'): string {
  const total = Math.max(0, Math.round(ms / 10));   // Hundertstel
  const cs = total % 100;
  const sec = Math.floor(total / 100);
  const sep = locale.startsWith('en') ? '.' : ',';
  const pad = (n: number) => String(n).padStart(2, '0');
  if (sec >= 60) return `${Math.floor(sec / 60)}:${pad(sec % 60)}${sep}${pad(cs)}`;
  return `${sec}${sep}${pad(cs)}`;
}

/** Kurzform mit Zehnteln, z. B. «35,8» (Diagramm-Beschriftung). */
export function formatTenths(ms: number, locale = 'de'): string {
  const v = Math.round(Math.max(0, ms) / 100) / 10;
  const txt = v.toFixed(1);
  return locale.startsWith('en') ? txt : txt.replace('.', ',');
}

/** Trainingsdauer in Sekunden (Start der Sitzung bis Ende/jetzt). */
export function sessionDurationS(data: Pick<AgilityData, 'startedAt' | 'endedAt'>, now = Date.now()): number {
  const start = Date.parse(data.startedAt);
  const end = data.endedAt ? Date.parse(data.endedAt) : now;
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return 0;
  return Math.round((end - start) / 1000);
}

/** Leerer Lauf für die Stoppuhr. */
export function newRun(id: string, mode: RunMode, startedAt: string): AgilityRun {
  return { id, mode, startedAt, timeMs: 0, faults: 0, refusals: 0, weaveFaults: 0, disqualified: false, marks: [], note: null, videoUrl: null };
}

/** Einen Fehler zählen (mit optionalem Ort). */
export function addFault(run: AgilityRun, kind: FaultKind, spot: FaultSpot | null = null): AgilityRun {
  const field = kind === 'fault' ? 'faults' : kind === 'refusal' ? 'refusals' : 'weaveFaults';
  if (run[field] >= MAX_COUNT) return run;
  return { ...run, [field]: run[field] + 1, marks: [...run.marks, { kind, spot: kind === 'weave' ? (spot ?? 'weave') : spot }] };
}

/** Den zuletzt gezählten Fehler dieser Art zurücknehmen (Vertipper). */
export function removeFault(run: AgilityRun, kind: FaultKind): AgilityRun {
  const field = kind === 'fault' ? 'faults' : kind === 'refusal' ? 'refusals' : 'weaveFaults';
  if (run[field] <= 0) return run;
  const idx = run.marks.map(m => m.kind).lastIndexOf(kind);
  const marks = idx >= 0 ? [...run.marks.slice(0, idx), ...run.marks.slice(idx + 1)] : run.marks;
  return { ...run, [field]: run[field] - 1, marks };
}

/** Kurze Zusammenfassung für die Trainingsdoku (Text, sprachneutral über `t`). */
export function summaryLines(
  runs: readonly AgilityRun[],
  t: (key: string, params?: Record<string, string | number>) => string,
  locale = 'de',
): string {
  if (!runs.length) return '';
  const best = bestRun(runs);
  const clean = runs.filter(isClean).length;
  const head = t('summaryHead', { count: runs.length, clean, best: best ? formatRunTime(best.timeMs, locale) : '–' });
  const lines = runs.map((r, i) => {
    const parts: string[] = [];
    if (r.disqualified) parts.push(t('dq'));
    if (r.faults) parts.push(t('faultsN', { count: r.faults }));
    if (r.refusals) parts.push(t('refusalsN', { count: r.refusals }));
    if (r.weaveFaults) parts.push(t('weaveN', { count: r.weaveFaults }));
    const spots = [...new Set(r.marks.map(m => m.spot).filter((s): s is FaultSpot => !!s))].map(s => t(`spot.${s}`));
    const detail = parts.length ? `${parts.join(', ')}${spots.length ? ` (${spots.join(', ')})` : ''}` : t('clean');
    return `${i + 1}. ${formatRunTime(r.timeMs, locale)} s · ${t(`mode.${r.mode}`)} · ${detail}${r.note ? ` · ${r.note}` : ''}`;
  });
  return [head, ...lines].join('\n');
}
