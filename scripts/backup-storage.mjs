#!/usr/bin/env node
// Zusatzsicherung für Fotos, Dokumente, Audio und Videos aus Supabase Storage.
//
// Warum: Die täglichen Supabase-Backups (Pro-Plan) sichern nur die Datenbank.
// Dateien in Storage-Buckets sind darin nicht enthalten.
//
// Was das Skript tut:
// - liest alle Buckets und Dateien (nur lesen, ändert in Supabase nichts),
// - lädt neue Dateien in einen lokalen Ordner ausserhalb des Repos,
// - überschreibt nie: ändert sich eine Datei, bleibt die alte Kopie als
//   «<name>.alt-<Zeitstempel>» liegen,
// - löscht nie: verschwindet eine Datei in Supabase, wird die lokale Kopie nur
//   nach «_entfernt/<Datum>/» verschoben (Aufräumen entscheidet ein Mensch),
// - gibt nur Zahlen aus, keine Schlüssel und keine Dateinamen.
//
// Aufruf (Schlüssel nur über Umgebungsvariablen, nie in Dateien im Repo):
//   SUPABASE_URL=… SUPABASE_SERVICE_ROLE_KEY=… \
//     node scripts/backup-storage.mjs --target ~/ANYVO-Sicherung/storage [--dry-run]
// Statt SUPABASE_SERVICE_ROLE_KEY geht auch SUPABASE_SECRET_KEY (neues Format).
import { createClient } from '@supabase/supabase-js';
import { Buffer } from 'node:buffer';
import { existsSync, mkdirSync, readdirSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const PAGE_SIZE = 1000;
export const ALT_MARKER = '.alt-';
export const REMOVED_DIR = '_entfernt';
export const LOG_DIR = '_protokoll';
// Sicherheitsbremse: Liefert Supabase plötzlich viel weniger Dateien als lokal
// vorhanden (z. B. Störung, falscher Schlüssel), wird nichts verschoben.
export const MIN_REMOTE_SHARE = 0.5;

export function parseArgs(argv, home = homedir()) {
  const args = { dryRun: argv.includes('--dry-run'), target: null };
  const i = argv.indexOf('--target');
  if (i >= 0 && argv[i + 1]) {
    const raw = argv[i + 1];
    args.target = resolve(raw === '~' ? home : raw.startsWith('~/') ? join(home, raw.slice(2)) : raw);
  }
  return args;
}

export function isInside(child, parent) {
  const rel = relative(parent, child);
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel));
}

// Baut den lokalen Pfad und verweigert alles, was aus dem Bucket-Ordner hinausführt.
export function localPathFor(target, bucket, name) {
  if (!bucket || /[\\/]/.test(bucket) || bucket.startsWith('.') || bucket === REMOVED_DIR || bucket === LOG_DIR) return null;
  const parts = String(name).split('/');
  if (!name || isAbsolute(name) || parts.some(p => p === '' || p === '.' || p === '..' || p.includes('\\'))) return null;
  const base = join(target, bucket);
  const full = join(base, ...parts);
  return isInside(full, base) && full !== base ? full : null;
}

// Entscheidet je Datei: neu laden, unverändert lassen oder neue Fassung neben der alten ablegen.
export function planAction(local, remote) {
  if (!local) return 'download';
  const remoteSize = Number(remote?.size);
  const remoteTime = Date.parse(remote?.updatedAt ?? '');
  const sameSize = Number.isFinite(remoteSize) ? local.size === remoteSize : true;
  const newer = Number.isFinite(remoteTime) ? remoteTime > local.mtimeMs + 1000 : false;
  return sameSize && !newer ? 'skip' : 'keep-old-and-download';
}

export function altName(path, now = new Date()) {
  return `${path}${ALT_MARKER}${now.toISOString().replace(/[:.]/g, '-')}`;
}

// Listet einen Bucket vollständig (Ordner rekursiv, seitenweise).
export async function listAllObjects(storage, bucket, prefix = '') {
  const files = [];
  for (let offset = 0; ; offset += PAGE_SIZE) {
    const { data, error } = await storage.from(bucket).list(prefix, { limit: PAGE_SIZE, offset, sortBy: { column: 'name', order: 'asc' } });
    if (error) throw new Error(`Liste fehlgeschlagen (${bucket})`);
    const entries = data ?? [];
    for (const entry of entries) {
      const path = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.id === null || entry.id === undefined) {
        files.push(...await listAllObjects(storage, bucket, path));
      } else if (entry.name !== '.emptyFolderPlaceholder') {
        files.push({ name: path, size: entry.metadata?.size, updatedAt: entry.updated_at ?? entry.created_at });
      }
    }
    if (entries.length < PAGE_SIZE) return files;
  }
}

// Alle lokalen Sicherungsdateien eines Buckets (ohne alte Fassungen).
export function listLocalFiles(dir, base = dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) return listLocalFiles(full, base);
    if (!entry.isFile() || entry.name.includes(ALT_MARKER)) return [];
    return [relative(base, full).split(sep).join('/')];
  });
}

// Welche lokalen Kopien gibt es in Supabase nicht mehr? Nur wenn die Liste plausibel ist.
export function planRemoved(localNames, remoteNames, minShare = MIN_REMOTE_SHARE) {
  const remote = new Set(remoteNames);
  const missing = localNames.filter(name => !remote.has(name));
  if (!missing.length) return { move: [], blocked: false };
  if (remote.size < localNames.length * minShare) return { move: [], blocked: true };
  return { move: missing, blocked: false };
}

function moveAside(from, to) {
  mkdirSync(dirname(to), { recursive: true });
  renameSync(from, to);
}

export async function backupBucket({ storage, bucket, target, dryRun, now = new Date() }) {
  const stats = { bucket, files: 0, downloaded: 0, updated: 0, unchanged: 0, removedMoved: 0, skippedUnsafe: 0, failed: 0, removedBlocked: false };
  const remote = await listAllObjects(storage, bucket);
  stats.files = remote.length;
  const safeRemote = [];
  for (const object of remote) {
    const path = localPathFor(target, bucket, object.name);
    if (!path) { stats.skippedUnsafe += 1; continue; }
    safeRemote.push(object.name);
    const local = existsSync(path) ? statSync(path) : null;
    const action = planAction(local && { size: local.size, mtimeMs: local.mtimeMs }, object);
    if (action === 'skip') { stats.unchanged += 1; continue; }
    if (dryRun) { stats[action === 'download' ? 'downloaded' : 'updated'] += 1; continue; }
    try {
      const { data, error } = await storage.from(bucket).download(object.name);
      if (error || !data) throw new Error('download');
      const bytes = Buffer.from(await data.arrayBuffer());
      if (action === 'keep-old-and-download') moveAside(path, altName(path, now));
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, bytes, { flag: 'wx' });
      stats[action === 'download' ? 'downloaded' : 'updated'] += 1;
    } catch {
      stats.failed += 1;
    }
  }
  // Nur nach vollständiger, fehlerfreier Liste prüfen, was in Supabase verschwunden ist.
  if (stats.failed === 0) {
    const { move, blocked } = planRemoved(listLocalFiles(join(target, bucket)), safeRemote);
    stats.removedBlocked = blocked;
    const day = now.toISOString().slice(0, 10);
    for (const name of move) {
      if (!dryRun) moveAside(join(target, bucket, ...name.split('/')), join(target, REMOVED_DIR, day, bucket, ...name.split('/')));
      stats.removedMoved += 1;
    }
  }
  return stats;
}

export async function runBackup({ storage, target, dryRun, now = new Date(), log = console }) {
  const { data: buckets, error } = await storage.listBuckets();
  if (error || !Array.isArray(buckets)) throw new Error('Buckets konnten nicht gelesen werden (Schlüssel oder Verbindung prüfen).');
  const results = [];
  for (const bucket of buckets.map(b => b.name ?? b.id).sort()) {
    try {
      results.push(await backupBucket({ storage, bucket, target, dryRun, now }));
    } catch {
      results.push({ bucket, error: true });
    }
  }
  for (const r of results) {
    if (r.error) { log.log(`${r.bucket}: FEHLER beim Lesen, nichts verschoben`); continue; }
    log.log(`${r.bucket}: ${r.files} Dateien, neu ${r.downloaded}, neue Fassung ${r.updated}, unverändert ${r.unchanged}, nach ${REMOVED_DIR} ${r.removedMoved}, Fehler ${r.failed}${r.skippedUnsafe ? `, unsichere Namen übersprungen ${r.skippedUnsafe}` : ''}${r.removedBlocked ? ' (Verschieben gestoppt: Supabase lieferte viel weniger Dateien als lokal vorhanden)' : ''}`);
  }
  return results;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!args.target) { console.error('STOP: --target <Ordner> fehlt (z. B. ~/ANYVO-Sicherung/storage).'); process.exit(1); }
  if (isInside(args.target, REPO_ROOT)) { console.error('STOP: Der Zielordner liegt im Repo. Kundendaten dürfen nie ins Repo.'); process.exit(1); }
  if (!url || !key) { console.error('STOP: SUPABASE_URL und SUPABASE_SERVICE_ROLE_KEY (oder SUPABASE_SECRET_KEY) setzen.'); process.exit(1); }
  const project = new URL(url).hostname.split('.')[0];
  console.log(`Storage-Sicherung ${args.dryRun ? '(Probelauf, schreibt nichts) ' : ''}für Projekt ${project} nach ${args.target}`);
  const storage = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } }).storage;
  const now = new Date();
  const results = await runBackup({ storage, target: args.target, dryRun: args.dryRun, now });
  const failed = results.some(r => r.error || r.failed > 0);
  if (!args.dryRun) {
    mkdirSync(join(args.target, LOG_DIR), { recursive: true });
    writeFileSync(join(args.target, LOG_DIR, `${now.toISOString().replace(/[:.]/g, '-')}.json`), JSON.stringify({ project, at: now.toISOString(), results }, null, 2));
  }
  console.log(failed ? 'Ergebnis: mit Fehlern. Beim nächsten Lauf wird es erneut versucht.' : 'Ergebnis: vollständig.');
  process.exit(failed ? 2 : 0);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(error => { console.error(`STOP: ${error.message}`); process.exit(1); });
}
