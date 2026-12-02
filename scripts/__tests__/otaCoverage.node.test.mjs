import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  planChecks, findException, validateExceptions, isBundleRelevant, checkEntry, main, stillMissingAfterLaneHead,
  stillMissingAfterHistory,
} from '../check-ota-coverage.mjs';

const sha = n => String(n).repeat(40).slice(0, 40);
const entry = (o) => ({ branch: 'production', isRollBackToEmbedded: false, platform: 'ios',
  runtimeVersion: 'r1', group: 'g', message: 'm', createdAt: '2026-11-01T00:00:00Z', gitCommitHash: sha('a'), ...o });

test('planChecks orders per lane and uses previous OTA of same runtime as base', () => {
  const plan = planChecks([
    entry({ group: 'g2', createdAt: '2026-11-02T00:00:00Z', gitCommitHash: sha('b') }),
    entry({ group: 'g1', createdAt: '2026-11-01T00:00:00Z', gitCommitHash: sha('a') }),
    entry({ group: 'g3', runtimeVersion: 'r2', createdAt: '2026-11-03T00:00:00Z', gitCommitHash: sha('c') }),
  ]);
  assert.deepEqual(plan.map(p => [p.group, p.base]), [['g1', null], ['g2', sha('a')], ['g3', null]]);
  assert.deepEqual(plan.map(p => p.head), [sha('b'), sha('b'), sha('c')], 'head = neuste OTA der Linie');
});

test('planChecks skips rollbacks, other branches, missing commits and filters platform/since', () => {
  const plan = planChecks([
    entry({ group: 'rb', isRollBackToEmbedded: true }),
    entry({ group: 'pv', branch: 'preview' }),
    entry({ group: 'nc', gitCommitHash: null }),
    entry({ group: 'an', platform: 'android' }),
    entry({ group: 'old', createdAt: '2026-10-01T00:00:00Z', gitCommitHash: sha('d') }),
    entry({ group: 'ok', createdAt: '2026-11-05T00:00:00Z', gitCommitHash: sha('e') }),
  ], { platform: 'ios', since: '2026-11-01' });
  assert.deepEqual(plan.map(p => p.group), ['ok']);
  assert.equal(plan[0].base, sha('d'), 'older OTA still serves as base');
});

test('exceptions match by group, commit or runtime and require a reason', () => {
  const e = entry({ group: 'gx', gitCommitHash: sha('f'), runtimeVersion: 'old-rt' });
  assert.ok(findException([{ group: 'gx' }], e));
  assert.ok(findException([{ commit: sha('f') }], e));
  assert.ok(findException([{ runtimeVersion: 'old-rt', platform: 'ios' }], e));
  assert.equal(findException([{ runtimeVersion: 'old-rt', platform: 'android' }], e), undefined);
  assert.equal(validateExceptions([{ group: 'gx', reason: 'kurz', decidedBy: 'x', date: 'd' }]).length, 1);
  assert.equal(validateExceptions([{ reason: 'ausreichend begründet', decidedBy: 'x', date: 'd' }]).length, 1);
  assert.deepEqual(validateExceptions([{ group: 'gx', reason: 'durch Build 58 ersetzt', decidedBy: 'Nutzer', date: '2026-11-09' }]), []);
});

test('docs, scripts and tests are not bundle relevant', () => {
  assert.equal(isBundleRelevant('docs/agent/X.md'), false);
  assert.equal(isBundleRelevant('scripts/update-production.mjs'), false);
  assert.equal(isBundleRelevant('features/a/__tests__/b.test.ts'), false);
  assert.equal(isBundleRelevant('app/(tabs)/training.tsx'), true);
  assert.equal(isBundleRelevant('locales/de.json'), true);
});

function repoFixture() {
  const dir = mkdtempSync(join(tmpdir(), 'ota-cov-test-'));
  const g = (...a) => execFileSync('git', ['-C', dir, ...a], { encoding: 'utf8' }).trim();
  g('init', '-q', '-b', 'main');
  g('config', 'user.email', 't@example.invalid'); g('config', 'user.name', 't');
  mkdirSync(join(dir, 'app'));
  writeFileSync(join(dir, 'app/a.ts'), 'line1\nline2\nline3\n');
  writeFileSync(join(dir, 'app/b.ts'), 'b1\n');
  g('add', '.'); g('commit', '-qm', 'base');
  const base = g('rev-parse', 'HEAD');
  return { dir, g, base, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}

function gitFor(dir) {
  const git = (args, opts = {}) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'], ...opts });
  git.repo = dir;
  return git;
}

test('checkEntry: ancestor, ported content and missing OTA', () => {
  const { dir, g, base, cleanup } = repoFixture();
  try {
    // OTA on a release branch
    g('switch', '-qc', 'release');
    writeFileSync(join(dir, 'app/a.ts'), 'line1\nline2 OTA\nline3\n');
    g('commit', '-qam', 'ota fix');
    const ota = g('rev-parse', 'HEAD');
    // Candidate 1: descends from OTA
    writeFileSync(join(dir, 'app/b.ts'), 'b2\n'); g('commit', '-qam', 'later');
    const desc = g('rev-parse', 'HEAD');
    // Candidate 2: separate line that ported the change (cherry-pick style) plus more edits
    g('switch', '-q', 'main');
    writeFileSync(join(dir, 'app/a.ts'), 'line0\nline1\nline2 OTA\nline3\n'); g('commit', '-qam', 'ported');
    const ported = g('rev-parse', 'HEAD');
    // Candidate 3: separate line without the change
    g('switch', '-qc', 'other', base);
    writeFileSync(join(dir, 'app/b.ts'), 'b3\n'); g('commit', '-qam', 'unrelated');
    const missing = g('rev-parse', 'HEAD');

    const git = gitFor(dir);
    const idx = join(dir, '.git', 'tmp-index');
    const e = entry({ gitCommitHash: ota, base });
    assert.equal(checkEntry(git, e, desc, idx).via, 'Vorfahre');
    assert.equal(checkEntry(git, e, ported, idx).status, 'ENTHALTEN');
    const r = checkEntry(git, e, missing, idx);
    assert.equal(r.status, 'FEHLT');
    assert.deepEqual(r.files, ['app/a.ts']);
    assert.equal(g('status', '--porcelain'), '', 'worktree untouched');
  } finally { cleanup(); }
});

test('main: exit 1 for missing OTA, exit 0 once excepted, exit 2 without ledger', () => {
  const { dir, g, base, cleanup } = repoFixture();
  try {
    g('switch', '-qc', 'release');
    writeFileSync(join(dir, 'app/a.ts'), 'changed\n'); g('commit', '-qam', 'ota');
    const ota = g('rev-parse', 'HEAD');
    g('switch', '-q', 'main');
    const log = console.log; const err = console.error; console.log = () => {}; console.error = () => {};
    try {
      assert.equal(main(['--candidate', 'main'], dir), 2);
      mkdirSync(join(dir, 'docs/agent'), { recursive: true });
      writeFileSync(join(dir, 'docs/agent/ota-ledger.json'), JSON.stringify([entry({ gitCommitHash: ota, base })]));
      assert.equal(main(['--candidate', 'main'], dir), 1);
      writeFileSync(join(dir, 'docs/agent/ota-coverage-exceptions.json'),
        JSON.stringify([{ commit: ota, reason: 'Test: bewusst nicht übernommen', decidedBy: 'Test', date: '2026-11-09' }]));
      assert.equal(main(['--candidate', 'main'], dir), 0);
      assert.equal(main(['--bogus'], dir), 2);
    } finally { console.log = log; console.error = err; }
  } finally { cleanup(); }
});

test('checkEntry: OTA superseded by the lane head or by later candidate work counts as contained, real gaps stay open', () => {
  const { dir, g, base, cleanup } = repoFixture();
  try {
    // main entwickelt a.ts in zwei Schritten; die Release-Linie übernimmt main per Merge.
    writeFileSync(join(dir, 'app/a.ts'), 'line1\nline2 v1\nline3\n'); g('commit', '-qam', 'main v1');
    g('switch', '-qc', 'release');
    g('commit', '-q', '--allow-empty', '-m', 'release source 1');
    const ota1 = g('rev-parse', 'HEAD');                     // OTA 1: a.ts = v1
    g('switch', '-q', 'main');
    writeFileSync(join(dir, 'app/a.ts'), 'line1\nline2 v2 umgebaut\nline3\n'); g('commit', '-qam', 'main v2');
    g('switch', '-q', 'release'); g('merge', '-q', '--no-ff', '-m', 'merge main', 'main');
    const ota2 = g('rev-parse', 'HEAD');                     // OTA 2 (Linienkopf): a.ts = v2
    g('switch', '-q', 'main');
    writeFileSync(join(dir, 'app/b.ts'), 'b neuer auf main\n'); g('commit', '-qam', 'main later');
    const candidate = g('rev-parse', 'HEAD');

    const git = gitFor(dir);
    const idx = join(dir, '.git', 'tmp-index');
    const e1 = entry({ gitCommitHash: ota1, base });
    // Ohne Linienkopf greift die Verlaufs-Regel: main hatte a.ts einmal genau im Stand von OTA 1.
    const viaHistory = checkEntry(git, e1, candidate, idx);
    assert.equal(viaHistory.status, 'ENTHALTEN');
    assert.match(viaHistory.via, /weiterentwickelt/);
    assert.deepEqual(stillMissingAfterHistory(git, ['app/a.ts'], ota1, candidate), []);
    // Ein Kandidat VOR diesem Stand hatte ihn nie → Verlaufs-Regel greift nicht.
    assert.deepEqual(stillMissingAfterHistory(git, ['app/a.ts'], ota1, base), ['app/a.ts']);
    // Datei, die es in der OTA nicht gibt → Regel greift nicht.
    assert.deepEqual(stillMissingAfterHistory(git, ['app/gibtsnicht.ts'], ota1, candidate), ['app/gibtsnicht.ts']);
    const r = checkEntry(git, { ...e1, head: ota2 }, candidate, idx);
    assert.equal(r.status, 'ENTHALTEN');
    assert.match(r.via, /abgelöst/);

    // Linienkopf mit eigener Änderung, die main nicht hat → bleibt offen.
    g('switch', '-q', 'release');
    writeFileSync(join(dir, 'app/a.ts'), 'line1\nline2 v2 umgebaut\nline3\nnur auf der Linie\n'); g('commit', '-qam', 'release only');
    const ota3 = g('rev-parse', 'HEAD');
    assert.deepEqual(stillMissingAfterLaneHead(git, ['app/a.ts'], ota3, candidate), ['app/a.ts'], 'Linienkopf-Regel greift nicht');
    // OTA 1 selbst gilt trotzdem als enthalten: ihr Stand von a.ts stand einmal auf main.
    assert.match(checkEntry(git, { ...e1, head: ota3 }, candidate, idx).via, /weiterentwickelt/);
    // Der Linienkopf mit der Änderung, die main nie hatte, bleibt offen.
    const open = checkEntry(git, entry({ gitCommitHash: ota3, base: ota2, head: ota3 }), candidate, idx);
    assert.equal(open.status, 'FEHLT');
    assert.deepEqual(open.files, ['app/a.ts']);

    // Datei, die die Linie nie angefasst hat, main aber weiterentwickelt hat → kein Fehlen.
    assert.deepEqual(stillMissingAfterLaneHead(git, ['app/b.ts'], ota3, candidate), []);
    // Unbekannter Linienkopf → Regel greift nicht.
    assert.deepEqual(stillMissingAfterLaneHead(git, ['app/a.ts'], sha('9'), candidate), ['app/a.ts']);
    // Rücknahme: main fällt bei a.ts auf den Stand VOR OTA 1 zurück → Verlaufs-Regel darf nicht greifen.
    g('switch', '-q', 'main');
    assert.match(checkEntry(git, e1, g('rev-parse', 'HEAD'), idx).via, /weiterentwickelt/);
    assert.deepEqual(checkEntry(git, e1, g('rev-parse', 'HEAD'), idx).review, ['app/a.ts'], 'Hinweisliste nennt die Datei');
    g('checkout', '-q', base, '--', 'app/a.ts'); g('commit', '-qm', 'main: a.ts versehentlich auf alten Stand');
    const reverted = g('rev-parse', 'HEAD');
    assert.deepEqual(stillMissingAfterHistory(git, ['app/a.ts'], ota1, reverted), ['app/a.ts']);
    assert.equal(checkEntry(git, e1, reverted, idx).status, 'FEHLT');
    assert.equal(g('status', '--porcelain'), '', 'worktree untouched');
  } finally { cleanup(); }
});
