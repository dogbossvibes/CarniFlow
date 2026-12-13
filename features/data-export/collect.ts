// Lädt alle eigenen Zeilen aus der Datenbank (seitenweise, je 1000 Zeilen).
// Läuft mit dem Login der Person; zusätzlich filtert jede Abfrage ausdrücklich auf das eigene
// Konto (siehe tables.ts). Fehler einer Tabelle brechen den Export nicht ab, sondern werden
// gesammelt und in LIESMICH.html sowie auf dem Bildschirm genannt.
import { SECTIONS, TABLES, type ExportSection, type OwnFilter, type TableSpec } from './tables';

export type Row = Record<string, unknown>;
export type SectionData = Record<string, Row[]>;
export type CollectedData = Record<ExportSection, SectionData>;

/** Kleinster Teil des Supabase-Clients, den der Export braucht (für Tests ersetzbar). */
export interface QueryClient { from(table: string): any }

export interface CollectIssue { table: string; key: string; kind: 'missing' | 'failed'; code?: string }
export interface CollectResult {
  data: CollectedData;
  issues: CollectIssue[];
  dogIds: string[];
  sessionIds: string[];
}

export const PAGE_SIZE = 1000;
const ID_CHUNK = 100;
/** Schutz gegen Endlosschleifen bei einem fehlerhaften Server: höchstens so viele Seiten je Abfrage. */
const MAX_PAGES = 2000;

/** Tabelle fehlt auf diesem Server (ältere Datenbank): kein Fehler, nur ein technischer Hinweis. */
const MISSING_CODES = new Set(['PGRST205', '42P01', 'PGRST200']);

export class ExportCancelled extends Error { constructor() { super('export-cancelled'); } }

function emptyData(): CollectedData {
  return Object.fromEntries(SECTIONS.map(s => [s, {}])) as CollectedData;
}

function chunks<T>(items: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

class QueryFailed extends Error {
  constructor(readonly code: string | undefined) { super('query-failed'); }
}

/** Liest alle Seiten einer Abfrage. `build` erzeugt für jede Seite eine frische Abfrage. */
async function readPages(build: () => any, order: readonly string[], signal?: AbortSignal, singlePage = false): Promise<Row[]> {
  const rows: Row[] = [];
  for (let page = 0; page < MAX_PAGES; page++) {
    if (signal?.aborted) throw new ExportCancelled();
    let q = build();
    for (const column of order) q = q.order(column, { ascending: true });
    const { data, error } = await q.range(page * PAGE_SIZE, page * PAGE_SIZE + PAGE_SIZE - 1);
    if (error) throw new QueryFailed((error as { code?: string }).code);
    const batch = Array.isArray(data) ? data as Row[] : [];
    rows.push(...batch);
    if (batch.length < PAGE_SIZE) return rows;
    if (singlePage) throw new QueryFailed('unordered-too-large');
  }
  throw new QueryFailed('too-many-pages');
}

/**
 * Spalten, die auf eine Person zeigen. Steht dort eine andere Person als ich, wird die ID durch
 * ein Kürzel wie «person-1» ersetzt: Man sieht, dass es dieselbe Person ist, aber nicht wer.
 */
export const PERSON_COLUMNS: ReadonlySet<string> = new Set([
  'user_id', 'owner_id', 'owner_user_id', 'connected_user_id', 'handler_id', 'layer_id', 'trainer_id',
  'trainer_user_id', 'grantee_user_id', 'from_user_id', 'to_user_id', 'requester_user_id', 'addressee_user_id',
  'reported_user_id', 'reporter_id', 'sender_id', 'author_id', 'author_user_id', 'created_by', 'hidden_by',
  'marked_by', 'entered_by', 'invited_by', 'decided_by', 'resolved_by',
]);

export class Pseudonyms {
  private map = new Map<string, string>();
  constructor(private me: string) {}
  label(value: unknown): unknown {
    if (typeof value !== 'string' || !value || value === this.me) return value;
    let label = this.map.get(value);
    if (!label) { label = `person-${this.map.size + 1}`; this.map.set(value, label); }
    return label;
  }
}

/** Spalten anderer Personen entfernen bzw. kürzen, eingebettete Hilfsdaten weglassen. */
function clean(rows: Row[], spec: TableSpec, people: Pseudonyms): Row[] {
  const omit = new Set(spec.omit ?? []);
  if (spec.filter.by === 'inner') omit.add(spec.filter.relation);
  return rows.map(row => {
    const out: Row = {};
    for (const [k, v] of Object.entries(row)) {
      if (omit.has(k)) continue;
      out[k] = PERSON_COLUMNS.has(k) ? people.label(v) : v;
    }
    return out;
  });
}

interface Ids { me: string; dogs: string[]; sessions: string[]; examEntries: string[] }

/** Unbekannte Spalte (z. B. keine id-Spalte für die Sortierung). */
const UNKNOWN_COLUMN = '42703';

async function readSpec(client: QueryClient, spec: TableSpec, ids: Ids, signal?: AbortSignal): Promise<Row[]> {
  try {
    return await readSpecOrdered(client, spec, ids, spec.order ?? ['id'], signal);
  } catch (error) {
    // Fehlt die Sortierspalte, einmal ohne Sortierung lesen. Ohne Sortierung ist nur EINE Seite
    // verlässlich; sind es mehr Zeilen, gilt die Tabelle als nicht vollständig geladen.
    if (!(error instanceof QueryFailed) || error.code !== UNKNOWN_COLUMN || spec.order) throw error;
    const rows = await readSpecOrdered(client, spec, ids, [], signal, true);
    return rows;
  }
}

async function readSpecOrdered(client: QueryClient, spec: TableSpec, ids: Ids, order: readonly string[], signal?: AbortSignal, singlePage = false): Promise<Row[]> {
  const f: OwnFilter = spec.filter;
  const readAll = (build: () => any, o: readonly string[], s?: AbortSignal) => readPages(build, o, s, singlePage);
  if (f.by === 'me') {
    return readAll(() => client.from(spec.table).select('*').eq(f.column, ids.me), order, signal);
  }
  if (f.by === 'inner') {
    return readAll(() => client.from(spec.table).select(`*, ${f.relation}!inner(${f.column})`).eq(`${f.relation}.${f.column}`, ids.me), order, signal);
  }
  const list = f.by === 'dogs' ? ids.dogs : f.by === 'sessions' ? ids.sessions : ids.examEntries;
  const rows: Row[] = [];
  for (const part of chunks(list, ID_CHUNK)) {
    rows.push(...await readAll(() => client.from(spec.table).select('*').in(f.column, part), order, signal));
  }
  return rows;
}

const idsOf = (rows: Row[] | undefined, column = 'id'): string[] =>
  [...new Set((rows ?? []).map(r => r[column]).filter((v): v is string => typeof v === 'string' && v.length > 0))];

/**
 * Lädt alle Tabellen aus tables.ts. Reihenfolge: zuerst Hunde, Trainings und Prüfungsmeldungen,
 * weil andere Tabellen über deren IDs gefiltert werden.
 */
export async function collectRemote(
  client: QueryClient, userId: string,
  onTable?: (done: number, total: number) => void, signal?: AbortSignal,
): Promise<CollectResult> {
  if (!userId) throw new Error('not-signed-in');
  const data = emptyData();
  const issues: CollectIssue[] = [];
  const ids: Ids = { me: userId, dogs: [], sessions: [], examEntries: [] };
  const people = new Pseudonyms(userId);
  const first = ['dogs', 'training_sessions', 'training_private_exam_entries'];
  const ordered = [...TABLES].sort((a, b) => Number(!first.includes(a.table)) - Number(!first.includes(b.table)));
  let done = 0;
  for (const spec of ordered) {
    if (signal?.aborted) throw new ExportCancelled();
    try {
      const raw = await readSpec(client, spec, ids, signal);
      if (spec.table === 'dogs') ids.dogs = idsOf(raw);
      if (spec.table === 'training_sessions') ids.sessions = idsOf(raw);
      if (spec.table === 'training_private_exam_entries') ids.examEntries = idsOf(raw);
      data[spec.section][spec.key] = clean(raw, spec, people);
    } catch (error) {
      if (error instanceof ExportCancelled) throw error;
      const code = error instanceof QueryFailed ? error.code : undefined;
      issues.push({ table: spec.table, key: spec.key, kind: code && MISSING_CODES.has(code) ? 'missing' : 'failed', code });
    }
    onTable?.(++done, ordered.length);
  }
  return { data, issues, dogIds: ids.dogs, sessionIds: ids.sessions };
}
