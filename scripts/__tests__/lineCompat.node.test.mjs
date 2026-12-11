import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { activeLines, verdict, parseArgs, main } from '../check-line-compat.mjs';

const NOW = Date.parse('2026-12-11T12:00:00Z');
const entry = (platform, runtimeVersion, createdAt, gitCommitHash, extra = {}) =>
  ({ group: `${platform}-${createdAt}`, platform, runtimeVersion, branch: 'production', createdAt, gitCommitHash, isRollBackToEmbedded: false, ...extra });

test('activeLines: neueste OTA je Plattform+Runtime, alte Runtimes fallen weg', () => {
  const ledger = [
    entry('ios', '1.0.8-sdk58-v1', '2026-12-09T14:00:00Z', 'a'.repeat(40)),
    entry('ios', '1.0.8-sdk58-v1', '2026-12-11T06:00:00Z', 'b'.repeat(40)),
    entry('ios', '1.0.9-sdk58-v1', '2026-12-11T07:00:00Z', 'c'.repeat(40)),
    entry('android', '1.0.8-sdk58-android-v1', '2026-12-11T06:10:00Z', 'd'.repeat(40)),
    entry('ios', '1.0.5', '2026-08-01T00:00:00Z', 'e'.repeat(40)),
  ];
  assert.deepEqual(activeLines(ledger, { now: NOW, days: 60 }).map(l => `${l.platform} ${l.runtime} ${l.base[0]}`), [
    'android 1.0.8-sdk58-android-v1 d', 'ios 1.0.8-sdk58-v1 b', 'ios 1.0.9-sdk58-v1 c',
  ]);
  assert.deepEqual(activeLines(ledger, { now: NOW, platform: 'ios', runtime: '1.0.8-sdk58-v1' }).map(l => l.base[0]), ['b']);
});

test('activeLines: Rollback, fehlender Commit und andere Branches zählen nicht', () => {
  const ledger = [
    entry('ios', '1.0.9-sdk58-v1', '2026-12-10T00:00:00Z', 'a'.repeat(40)),
    entry('ios', '1.0.9-sdk58-v1', '2026-12-11T00:00:00Z', null),
    entry('ios', '1.0.9-sdk58-v1', '2026-12-11T01:00:00Z', 'b'.repeat(40), { isRollBackToEmbedded: true }),
    entry('ios', '1.0.9-sdk58-v1', '2026-12-11T02:00:00Z', 'c'.repeat(40), { branch: 'preview' }),
  ];
  assert.deepEqual(activeLines(ledger, { now: NOW }).map(l => l.base[0]), ['a']);
});

test('verdict und parseArgs', () => {
  assert.equal(verdict([{ status: 'enthalten' }, { status: 'passt' }]), 0);
  assert.equal(verdict([{ status: 'passt' }, { status: 'TYPFEHLER' }]), 1);
  assert.deepEqual(parseArgs(['--commit', 'x', '--commit', 'y', '--live', '--tests', '--platform', 'ios']).commits, ['x', 'y']);
  assert.throws(() => parseArgs([]), /--commit/);
  assert.throws(() => parseArgs(['--commit']), /Wert/);
  assert.throws(() => parseArgs(['--commit', 'x', '--platform', 'web']), /ios oder android/);
  assert.throws(() => parseArgs(['--commit', 'x', '--egal']), /Unbekannte/);
  assert.deepEqual(parseArgs(['--commit', 'x', '--line', 'ios:1.0.8-sdk58-v1:2ec6426e']).lines, [{ platform: 'ios', runtime: '1.0.8-sdk58-v1', base: '2ec6426e' }]);
  assert.throws(() => parseArgs(['--commit', 'x', '--line', 'ios:2ec6426e']), /--line/);
});

function repoWithLines() {
  const dir = mkdtempSync(join(tmpdir(), 'line-compat-test-'));
  const g = (...a) => execFileSync('git', ['-C', dir, ...a], { encoding: 'utf8' }).trim();
  g('init', '-q', '-b', 'main');
  g('config', 'user.email', 't@example.invalid'); g('config', 'user.name', 'T');
  writeFileSync(join(dir, 'a.ts'), 'export const a = 1;\n');
  g('add', '.'); g('commit', '-q', '-m', 'base');
  const base = g('rev-parse', 'HEAD');
  // Linie: eigene Änderung an a.ts
  g('checkout', '-q', '-b', 'line');
  writeFileSync(join(dir, 'a.ts'), 'export const a = 2;\n');
  g('commit', '-qam', 'line'); const line = g('rev-parse', 'HEAD');
  // main: andere Änderung an derselben Zeile → Konflikt beim Cherry-Pick auf die Linie
  g('checkout', '-q', 'main');
  writeFileSync(join(dir, 'a.ts'), 'export const a = 3;\n');
  g('commit', '-qam', 'main fix'); const fix = g('rev-parse', 'HEAD');
  mkdirSync(join(dir, 'docs', 'agent'), { recursive: true });
  mkdirSync(join(dir, 'node_modules'));
  return { dir, base, line, fix };
}

test('main: Commit schon enthalten → OK ohne Worktree; Konflikt → STOP', () => {
  const { dir, base, line, fix } = repoWithLines();
  const log = console.log; const out = []; console.log = (...a) => out.push(a.join(' '));
  try {
    writeFileSync(join(dir, 'docs/agent/ota-ledger.json'), JSON.stringify([
      entry('ios', '1.0.9-sdk58-v1', new Date().toISOString(), line),
    ]));
    assert.equal(main(['--commit', base], dir), 0);
    assert.match(out.join('\n'), /enthalten/);
    // Gleiche Änderung schon als Cherry-Pick auf der Linie → enthalten
    execFileSync('git', ['-C', dir, 'checkout', '-q', '-b', 'line2', line]);
    execFileSync('git', ['-C', dir, 'cherry-pick', '--strategy-option', 'theirs', fix]);
    const line2 = execFileSync('git', ['-C', dir, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
    execFileSync('git', ['-C', dir, 'checkout', '-q', 'main']);
    assert.equal(main(['--commit', fix, '--line', `android:1.0.8-sdk58-android-v1:${line2}`], dir), 0);
    assert.match(out.join('\n'), /als Cherry-Pick schon auf der Linie/);
    assert.equal(main(['--commit', fix], dir), 1);
    assert.match(out.join('\n'), /KONFLIKT/);
    assert.equal(execFileSync('git', ['-C', dir, 'worktree', 'list'], { encoding: 'utf8' }).trim().split('\n').length, 1);
  } finally {
    console.log = log;
    rmSync(dir, { recursive: true, force: true });
  }
});
