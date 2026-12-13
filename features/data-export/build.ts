// Stellt «Meine Daten herunterladen» zusammen: Datenbank → JSON/CSV, Fährten → GPX,
// Dateien aus dem Speicher, nicht synchronisierte Einträge vom Telefon, LIESMICH.html.
// Plattform-Teile (Datei schreiben, Dateien laden, lokale Daten) kommen als Abhängigkeiten
// herein; so läuft derselbe Ablauf in der App, im Browser-Planer und im Test.
import type { HomeZone } from '@/features/home-zone/zones';
import { applyHomeZones } from '@/features/home-zone/zones';
import { buildTrackUserExport, trackExportGpx } from '@/features/tracking/utils/trackUserExport';
import { collectRemote, ExportCancelled, type CollectedData, type CollectIssue, type QueryClient, type Row } from './collect';
import { rowsToCsv } from './csv';
import { scrubHomeZones } from './homeZone';
import { dedupeRefs, refsFromData, safeSegment, zipPathForRef, type MediaRef } from './media';
import { buildReadme, type ReadmeFile, type ReadmeTrack, type Translate } from './readme';
import { SECTIONS } from './tables';
import { ZipWriter, type ZipSink } from './zip';

export { ExportCancelled };

/** Inhalt einer Datei in Stücken; size (falls bekannt) prüft vorab die ZIP-Grenze von 4 GB. */
export interface FileSource { size: number | null; chunks: AsyncIterable<Uint8Array> }

/** Nicht synchronisierte Einträge auf dem Telefon (im Browser leer). */
export interface LocalExport {
  rows: Record<string, Row[]>;
  files: { zipPath: string; open: () => Promise<FileSource | null> }[];
}

export type ExportPhase = 'data' | 'tracks' | 'files' | 'finish';
export interface ExportProgress { phase: ExportPhase; done: number; total: number }

export interface ExportDeps {
  client: QueryClient;
  userId: string;
  email: string | null;
  locale: string;
  t: Translate;
  zones: readonly HomeZone[];
  applyHomeZone: boolean;
  sink: ZipSink;
  /** Lädt eine eigene Datei aus dem Speicher; null = nicht verfügbar. */
  openFile: (ref: MediaRef) => Promise<FileSource | null>;
  /** Listet weitere eigene Dateien (eigener Ordner je Speicherbereich), best-effort. */
  listOwnFiles?: () => Promise<MediaRef[]>;
  local?: () => Promise<LocalExport>;
  now?: Date;
  onProgress?: (p: ExportProgress) => void;
  signal?: AbortSignal;
}

export interface ExportSummary {
  rootName: string;
  bytes: number;
  entries: number;
  files: number;
  missingFiles: number;
  failedTables: string[];
  trackIssues: number;
  truncated: boolean;
  counts: { dogs: number; trainings: number; tracks: number };
}

/** CSV-Tabellen: Datei-Name → Bereich und Schlüssel in den Daten. */
const CSV: readonly [string, keyof CollectedData, string][] = [
  ['trainings.csv', 'trainings', 'trainings'],
  ['trainingseinheiten.csv', 'trainings', 'trainingseinheiten'],
  ['impfungen.csv', 'gesundheit', 'impfungen'],
  ['medikamente.csv', 'gesundheit', 'medikamente'],
  ['entwurmungen.csv', 'gesundheit', 'entwurmungen'],
  ['gesundheit-eintraege.csv', 'gesundheit', 'eintraege'],
  ['tierarzttermine.csv', 'gesundheit', 'tierarzttermine'],
  ['pruefungen.csv', 'pruefungsbuch', 'pruefungen'],
  ['termine.csv', 'ziele-termine', 'termine'],
];

const pad = (n: number) => String(n).padStart(2, '0');
const isoDay = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const json = (value: unknown) => JSON.stringify(value, null, 2);

export function exportRootName(now: Date): string { return `ANYVO-Daten-${isoDay(now)}`; }

function trackDetails(data: CollectedData): { detail: Row; date: string | null; dog: string | null }[] {
  const dogName = new Map((data.hunde.hunde ?? []).map(d => [String(d.id), typeof d.name === 'string' ? d.name : null]));
  const bySession = (rows: Row[] | undefined) => {
    const map = new Map<string, Row[]>();
    for (const r of rows ?? []) { const k = String(r.session_id); map.set(k, [...(map.get(k) ?? []), r]); }
    return map;
  };
  const points = bySession(data.faehrten.punkte), markers = bySession(data.faehrten.marker), runs = bySession(data.faehrten.absuchen);
  return (data.trainings.trainings ?? [])
    .filter(s => s.type === 'track' || points.has(String(s.id)))
    .map(s => {
      const id = String(s.id), dog = dogName.get(String(s.dog_id)) ?? null;
      return {
        detail: { ...s, dog: { name: dog }, points: points.get(id) ?? [], markers: markers.get(id) ?? [], runs: runs.get(id) ?? [] },
        date: typeof s.session_date === 'string' ? s.session_date : typeof s.started_at === 'string' ? s.started_at.slice(0, 10) : null,
        dog,
      };
    })
    .sort((a, b) => String(a.date ?? '').localeCompare(String(b.date ?? '')));
}

export async function buildDataExport(deps: ExportDeps): Promise<ExportSummary> {
  const now = deps.now ?? new Date();
  const root = exportRootName(now);
  const zip = new ZipWriter(deps.sink, now);
  const check = () => { if (deps.signal?.aborted) throw new ExportCancelled(); };
  const zones = deps.applyHomeZone ? deps.zones : [];
  let homeZoneRemoved = 0;

  // 1) Datenbank
  const collected = await collectRemote(deps.client, deps.userId, (done, total) => deps.onProgress?.({ phase: 'data', done, total }), deps.signal);
  // Dateien VOR der Heimzone suchen (Verweise enthalten keine Koordinaten).
  const refsFromRows = refsFromData(collected.data, deps.userId);
  let data = collected.data;
  if (zones.length) {
    const scrubbed = scrubHomeZones(data, zones);
    data = scrubbed.value; homeZoneRemoved += scrubbed.removed;
  }
  const local = deps.local ? await deps.local().catch(() => null) : null;
  let localRows = local?.rows ?? {};
  if (zones.length) { const s = scrubHomeZones(localRows, zones); localRows = s.value; homeZoneRemoved += s.removed; }
  const localCount = Object.values(localRows).reduce((n, rows) => n + rows.length, 0);
  check();

  const dataFiles: string[] = [];
  const meta = { format: 'anyvo-data-export', version: 1, exportedAt: now.toISOString(), homeZoneApplied: zones.length > 0 };
  for (const section of SECTIONS) {
    const path = `daten/${section}.json`;
    await zip.addText(`${root}/${path}`, json({ ...meta, section, tables: data[section] }));
    dataFiles.push(path);
  }
  if (localCount) {
    await zip.addText(`${root}/daten/nicht-synchronisiert.json`, json({ ...meta, section: 'nicht-synchronisiert', tables: localRows }));
    dataFiles.push('daten/nicht-synchronisiert.json');
  }
  const csvFiles: string[] = [];
  for (const [file, section, key] of CSV) {
    const rows = data[section][key] ?? [];
    if (!rows.length) continue;
    const dogName = new Map((data.hunde.hunde ?? []).map(d => [String(d.id), d.name]));
    const withDog = rows.map(r => ('dog_id' in r ? { hund: dogName.get(String(r.dog_id)) ?? null, ...r } : r));
    await zip.addText(`${root}/tabellen/${file}`, rowsToCsv(withDog, 'dog_id' in rows[0] ? ['hund'] : []));
    csvFiles.push(`tabellen/${file}`);
  }
  check();

  // 2) Fährten als GPX + ANYVO-Fährtendatei (gleiches Format wie der Export einer einzelnen Fährte)
  const details = trackDetails(collected.data);
  const tracks: ReadmeTrack[] = [];
  const usedNames = new Set<string>();
  let trackIssues = 0;
  for (let i = 0; i < details.length; i++) {
    check();
    deps.onProgress?.({ phase: 'tracks', done: i, total: details.length });
    const { detail, date, dog } = details[i];
    try {
      const built = buildTrackUserExport(detail, now.toISOString(), true);
      const { data: snapshot, effect } = zones.length ? applyHomeZones(built, zones) : { data: built, effect: null };
      if (effect) homeZoneRemoved += effect.removedPoints + effect.removedMarkers;
      let base = safeSegment([date ?? 'ohne-datum', dog ?? '', typeof detail.title === 'string' ? detail.title : ''].filter(Boolean).join('-')).replace(/\s+/g, '-').toLowerCase();
      while (usedNames.has(base)) base = `${base}-${String(detail.id).slice(0, 6)}`;
      usedNames.add(base);
      const jsonPath = `faehrten/${base}.anyvo-track.json`;
      await zip.addText(`${root}/${jsonPath}`, json(snapshot));
      const hasGeometry = snapshot.reference.length + snapshot.search.length + snapshot.markers.length > 0;
      let gpxPath: string | null = null;
      if (hasGeometry) { gpxPath = `faehrten/${base}.gpx`; await zip.addText(`${root}/${gpxPath}`, trackExportGpx(snapshot)); }
      tracks.push({ date, dog, title: snapshot.title, gpx: gpxPath, json: jsonPath });
    } catch (error) {
      if (error instanceof ExportCancelled) throw error;
      trackIssues++;
    }
  }

  // 3) Dateien
  let listed: MediaRef[] = [];
  if (deps.listOwnFiles) { try { listed = await deps.listOwnFiles(); } catch { listed = []; } }
  const refs = dedupeRefs([...refsFromRows, ...listed]);
  const files: ReadmeFile[] = [];
  const missingFiles: string[] = [];
  let truncated = false;
  const usedPaths = new Set<string>();
  const uniquePath = (p: string) => {
    let candidate = p, n = 2;
    while (usedPaths.has(candidate)) { const dot = p.lastIndexOf('.'); candidate = dot > p.lastIndexOf('/') ? `${p.slice(0, dot)}-${n}${p.slice(dot)}` : `${p}-${n}`; n++; }
    usedPaths.add(candidate); return candidate;
  };
  // Ordner mit Hunde-ID (z. B. Dokumente) nach dem Hundenamen benennen.
  const dogFolder = new Map<string, string>();
  const takenDogNames = new Set<string>();
  for (const d of collected.data.hunde.hunde ?? []) {
    let name = safeSegment(typeof d.name === 'string' && d.name.trim() ? d.name : String(d.id));
    if (takenDogNames.has(name)) name = `${name}-${String(d.id).slice(0, 6)}`;
    takenDogNames.add(name); dogFolder.set(String(d.id), name);
  }
  const readablePath = (p: string) => p.split('/').map(seg => dogFolder.get(seg) ?? seg).join('/');
  const all = [
    ...refs.map(ref => ({ zipPath: readablePath(zipPathForRef(ref)), open: () => deps.openFile(ref) })),
    ...(local?.files ?? []),
  ];
  for (let i = 0; i < all.length; i++) {
    check();
    deps.onProgress?.({ phase: 'files', done: i, total: all.length });
    const item = all[i];
    const zipPath = uniquePath(item.zipPath);
    if (!zip.fits(0)) { truncated = true; missingFiles.push(zipPath); continue; }
    let source: FileSource | null = null;
    try { source = await item.open(); } catch (error) { if (error instanceof ExportCancelled) throw error; source = null; }
    if (!source) { missingFiles.push(zipPath); continue; }
    if (source.size != null && !zip.fits(source.size)) { truncated = true; missingFiles.push(zipPath); continue; }
    try {
      const bytes = await zip.addChunks(`${root}/${zipPath}`, source.chunks);
      files.push({ zipPath, bytes });
    } catch (error) {
      if (error instanceof ExportCancelled) throw error;
      missingFiles.push(zipPath);
    }
  }
  deps.onProgress?.({ phase: 'files', done: all.length, total: all.length });

  // 4) Übersicht
  check();
  deps.onProgress?.({ phase: 'finish', done: 0, total: 1 });
  const issues: CollectIssue[] = collected.issues;
  const readme = buildReadme({
    data, createdAt: now, locale: deps.locale, email: deps.email, tracks, files, missingFiles, issues, trackIssues,
    homeZone: !deps.zones.length ? 'none' : zones.length ? 'applied' : 'off', homeZoneRemoved, localCount,
    dataFiles, csvFiles, truncated,
  }, deps.t);
  await zip.addText(`${root}/LIESMICH.html`, readme);
  await zip.finish();
  deps.onProgress?.({ phase: 'finish', done: 1, total: 1 });
  const sessions = data.trainings.trainings ?? [];
  return {
    rootName: root, bytes: zip.bytes, entries: zip.entries, files: files.length, missingFiles: missingFiles.length,
    failedTables: issues.filter(i => i.kind === 'failed').map(i => i.table), trackIssues, truncated,
    counts: { dogs: (data.hunde.hunde ?? []).length, trainings: sessions.filter(s => s.type !== 'track').length + (data.trainings.trainingseinheiten ?? []).length, tracks: tracks.length },
  };
}
