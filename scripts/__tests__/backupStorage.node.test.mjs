import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, readdirSync, utimesSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  backupBucket, listAllObjects, localPathFor, parseArgs, planAction, planRemoved, runBackup, PAGE_SIZE,
} from '../backup-storage.mjs';

// Nachbau der Supabase-Storage-API: files = { bucket: { 'ordner/datei.jpg': { body, updatedAt } } }
function fakeStorage(files, { failDownload = [] } = {}) {
  const calls = { list: 0, download: 0, writes: 0 };
  return {
    calls,
    async listBuckets() { return { data: Object.keys(files).map(name => ({ id: name, name })), error: null }; },
    from(bucket) {
      return {
        async list(prefix, { limit, offset }) {
          calls.list += 1;
          const names = Object.keys(files[bucket] ?? {});
          const level = new Map();
          for (const name of names) {
            if (prefix && !name.startsWith(`${prefix}/`)) continue;
            const rest = prefix ? name.slice(prefix.length + 1) : name;
            const [head, ...tail] = rest.split('/');
            if (tail.length) level.set(head, { name: head, id: null });
            else level.set(head, { name: head, id: `id-${name}`, updated_at: files[bucket][name].updatedAt, metadata: { size: files[bucket][name].body.length } });
          }
          const sorted = [...level.values()].sort((a, b) => a.name.localeCompare(b.name));
          return { data: sorted.slice(offset, offset + limit), error: null };
        },
        async download(name) {
          calls.download += 1;
          if (failDownload.includes(name)) return { data: null, error: new Error('x') };
          const body = files[bucket][name].body;
          return { data: { arrayBuffer: async () => new TextEncoder().encode(body).buffer }, error: null };
        },
        async remove() { throw new Error('darf nie aufgerufen werden'); },
        async upload() { throw new Error('darf nie aufgerufen werden'); },
      };
    },
  };
}

const T0 = '2026-12-01T10:00:00.000Z';
const tmp = () => mkdtempSync(join(tmpdir(), 'anyvo-backup-'));
const quiet = { log() {} };

test('lädt alle Dateien aus allen Buckets, auch in Unterordnern', async () => {
  const target = tmp();
  const storage = fakeStorage({
    'dog-documents': { 'u1/d1/impfpass.pdf': { body: 'PDF', updatedAt: T0 }, 'u2/x.jpg': { body: 'JPG', updatedAt: T0 } },
    'profile-photos': { 'u1.jpg': { body: 'P', updatedAt: T0 } },
  });
  const results = await runBackup({ storage, target, dryRun: false, log: quiet });
  assert.deepEqual(results.map(r => [r.bucket, r.files, r.downloaded, r.failed]), [['dog-documents', 2, 2, 0], ['profile-photos', 1, 1, 0]]);
  assert.equal(readFileSync(join(target, 'dog-documents/u1/d1/impfpass.pdf'), 'utf8'), 'PDF');
  assert.equal(readFileSync(join(target, 'profile-photos/u1.jpg'), 'utf8'), 'P');
});

test('zweiter Lauf lädt nichts erneut', async () => {
  const target = tmp();
  const files = { b: { 'a.jpg': { body: 'A', updatedAt: T0 } } };
  await runBackup({ storage: fakeStorage(files), target, dryRun: false, log: quiet });
  const storage = fakeStorage(files);
  const [r] = await runBackup({ storage, target, dryRun: false, log: quiet });
  assert.equal(r.unchanged, 1);
  assert.equal(storage.calls.download, 0);
});

test('geänderte Datei: alte Kopie bleibt als .alt-Fassung erhalten', async () => {
  const target = tmp();
  await runBackup({ storage: fakeStorage({ b: { 'a.jpg': { body: 'ALT', updatedAt: T0 } } }), target, dryRun: false, log: quiet });
  const later = new Date(Date.now() + 60_000).toISOString();
  const [r] = await runBackup({ storage: fakeStorage({ b: { 'a.jpg': { body: 'NEU!', updatedAt: later } } }), target, dryRun: false, log: quiet });
  assert.equal(r.updated, 1);
  const names = readdirSync(join(target, 'b'));
  const alt = names.find(n => n.startsWith('a.jpg.alt-'));
  assert.ok(alt, 'alte Fassung fehlt');
  assert.equal(readFileSync(join(target, 'b', alt), 'utf8'), 'ALT');
  assert.equal(readFileSync(join(target, 'b/a.jpg'), 'utf8'), 'NEU!');
});

test('in Supabase gelöschte Datei wird lokal nur verschoben, nie gelöscht', async () => {
  const target = tmp();
  await runBackup({ storage: fakeStorage({ b: { 'a.jpg': { body: 'A', updatedAt: T0 }, 'b.jpg': { body: 'B', updatedAt: T0 }, 'c.jpg': { body: 'C', updatedAt: T0 } } }), target, dryRun: false, log: quiet });
  const now = new Date('2026-12-10T08:00:00Z');
  const [r] = await runBackup({ storage: fakeStorage({ b: { 'a.jpg': { body: 'A', updatedAt: T0 }, 'b.jpg': { body: 'B', updatedAt: T0 } } }), target, dryRun: false, now, log: quiet });
  assert.equal(r.removedMoved, 1);
  assert.equal(existsSync(join(target, 'b/c.jpg')), false);
  assert.equal(readFileSync(join(target, '_entfernt/2026-12-10/b/c.jpg'), 'utf8'), 'C');
});

test('Sicherheitsbremse: liefert Supabase viel weniger Dateien, wird nichts verschoben', async () => {
  const target = tmp();
  const many = Object.fromEntries(['a', 'b', 'c', 'd'].map(n => [`${n}.jpg`, { body: n, updatedAt: T0 }]));
  await runBackup({ storage: fakeStorage({ b: many }), target, dryRun: false, log: quiet });
  const [r] = await runBackup({ storage: fakeStorage({ b: { 'a.jpg': many['a.jpg'] } }), target, dryRun: false, log: quiet });
  assert.equal(r.removedBlocked, true);
  assert.equal(r.removedMoved, 0);
  assert.deepEqual(readdirSync(join(target, 'b')).sort(), ['a.jpg', 'b.jpg', 'c.jpg', 'd.jpg']);
});

test('Downloadfehler: nichts wird verschoben, Fehler wird gezählt', async () => {
  const target = tmp();
  mkdirSync(join(target, 'b'), { recursive: true });
  writeFileSync(join(target, 'b/alt.jpg'), 'X');
  const r = await backupBucket({ storage: fakeStorage({ b: { 'a.jpg': { body: 'A', updatedAt: T0 } } }, { failDownload: ['a.jpg'] }), bucket: 'b', target, dryRun: false });
  assert.equal(r.failed, 1);
  assert.equal(r.removedMoved, 0);
  assert.equal(readFileSync(join(target, 'b/alt.jpg'), 'utf8'), 'X');
});

test('Probelauf schreibt nichts', async () => {
  const target = tmp();
  const [r] = await runBackup({ storage: fakeStorage({ b: { 'a.jpg': { body: 'A', updatedAt: T0 } } }), target, dryRun: true, log: quiet });
  assert.equal(r.downloaded, 1);
  assert.deepEqual(readdirSync(target), []);
});

test('unsichere Namen führen nie aus dem Bucket-Ordner hinaus', () => {
  assert.equal(localPathFor('/z', 'b', '../../etc/passwd'), null);
  assert.equal(localPathFor('/z', 'b', '/abs.jpg'), null);
  assert.equal(localPathFor('/z', 'b', 'a//b.jpg'), null);
  assert.equal(localPathFor('/z', '../x', 'a.jpg'), null);
  assert.equal(localPathFor('/z', '_entfernt', 'a.jpg'), null);
  assert.equal(localPathFor('/z', 'b', 'u1/a.jpg'), '/z/b/u1/a.jpg');
});

test('planAction und planRemoved', () => {
  assert.equal(planAction(null, { size: 1 }), 'download');
  assert.equal(planAction({ size: 3, mtimeMs: Date.parse(T0) + 5000 }, { size: 3, updatedAt: T0 }), 'skip');
  assert.equal(planAction({ size: 3, mtimeMs: Date.parse(T0) }, { size: 4, updatedAt: T0 }), 'keep-old-and-download');
  assert.deepEqual(planRemoved(['a', 'b'], ['a', 'b']), { move: [], blocked: false });
  assert.deepEqual(planRemoved(['a', 'b'], ['a']), { move: ['b'], blocked: false });
  assert.deepEqual(planRemoved(['a', 'b', 'c'], ['a']), { move: [], blocked: true });
});

test('listet seitenweise über mehr als eine Seite', async () => {
  const many = Object.fromEntries(Array.from({ length: PAGE_SIZE + 5 }, (_, i) => [`f${String(i).padStart(5, '0')}.jpg`, { body: 'x', updatedAt: T0 }]));
  const storage = fakeStorage({ b: many });
  const files = await listAllObjects(storage, 'b');
  assert.equal(files.length, PAGE_SIZE + 5);
  assert.equal(storage.calls.list, 2);
});

test('parseArgs löst ~ auf', () => {
  assert.equal(parseArgs(['--target', '~/S'], '/home/x').target, '/home/x/S');
  assert.equal(parseArgs(['--dry-run'], '/home/x').dryRun, true);
});

test('mtime-Vergleich toleriert Sekundenrundung', () => {
  const target = tmp();
  const path = join(target, 'f');
  writeFileSync(path, 'abc');
  utimesSync(path, new Date(T0), new Date(T0));
  assert.equal(planAction({ size: 3, mtimeMs: Date.parse(T0) }, { size: 3, updatedAt: T0 }), 'skip');
});
