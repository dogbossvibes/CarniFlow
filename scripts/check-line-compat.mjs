#!/usr/bin/env node
/**
 * Passt ein Commit auf die Kunden-Linien? (Nutzerinnen-Auftrag 2026-12-11)
 *
 * Anlass: #506 wurde als «einzelner Cherry-Pick auf iOS 60 und Android 53/54» übergeben. Auf der
 * iOS-60-Linie fehlte aber ein importiertes Modul (searchKeepalive gibt es dort nicht), das Bundle
 * wäre nicht baubar gewesen. Erst die Pflichtprüfung vor der OTA hat es gezeigt.
 *
 * Dieses Skript prüft das früh, bevor eine Übergabe «OTA reicht: ja» schreibt:
 *  1. Live-Stand je Plattform und Runtime aus docs/agent/ota-ledger.json (mit --live frisch aus EAS,
 *     nur lesend; das Verzeichnis wird dabei nicht geschrieben).
 *  2. Je Linie: Ist der Commit schon enthalten? Sonst in einem temporären Worktree auf den Live-Stand
 *     cherry-picken (ohne Commit) und `tsc --noEmit` laufen lassen, optional die zugehörigen Tests.
 *  3. Ergebnis je Linie: enthalten / passt / KONFLIKT / TYPFEHLER / TESTS ROT. Exit 1, wenn eine Linie
 *     nicht passt.
 *
 * Es wird nichts veröffentlicht, nichts gepusht und kein Branch angelegt; der temporäre Worktree wird
 * am Ende wieder entfernt.
 *
 * Aufruf:
 *   node scripts/check-line-compat.mjs --commit <sha> [--commit <sha2> …] [--live]
 *        [--platform ios|android] [--runtime <rv>] [--days 60] [--tests] [--node-modules <pfad>]
 *        [--line <plattform>:<runtime>:<sha> …]   (Linie direkt angeben statt aus dem Verzeichnis)
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { LEDGER_PATH, refreshLedger } from './check-ota-coverage.mjs';

/** Rein, testbar: aktuelle Linien = neueste OTA je Plattform+Runtime, deren letzte OTA höchstens `days` alt ist. */
export function activeLines(ledger, { now = Date.now(), days = 60, platform, runtime } = {}) {
  const latest = new Map();
  for (const e of ledger) {
    if (e.branch && e.branch !== 'production') continue;
    if (e.isRollBackToEmbedded || !e.gitCommitHash) continue;
    if (platform && e.platform !== platform) continue;
    if (runtime && e.runtimeVersion !== runtime) continue;
    const key = `${e.platform}|${e.runtimeVersion}`;
    const prev = latest.get(key);
    if (!prev || e.createdAt > prev.createdAt) latest.set(key, e);
  }
  const cutoff = now - days * 86_400_000;
  return [...latest.values()]
    .filter(e => Date.parse(e.createdAt) >= cutoff)
    .map(e => ({ platform: e.platform, runtime: e.runtimeVersion, base: e.gitCommitHash, createdAt: e.createdAt, group: e.group }))
    .sort((a, b) => a.platform.localeCompare(b.platform) || a.runtime.localeCompare(b.runtime));
}

/** Rein, testbar: Gesamturteil. */
export function verdict(results) {
  return results.every(r => r.status === 'enthalten' || r.status === 'passt') ? 0 : 1;
}

export function parseArgs(argv) {
  const o = { commits: [], lines: [], live: false, tests: false, days: 60 };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i], next = () => {
      const v = argv[++i];
      if (v === undefined || v.startsWith('--')) throw new Error(`${a} braucht einen Wert`);
      return v;
    };
    if (a === '--commit') o.commits.push(next());
    else if (a === '--live') o.live = true;
    else if (a === '--tests') o.tests = true;
    else if (a === '--platform') o.platform = next();
    else if (a === '--runtime') o.runtime = next();
    else if (a === '--days') o.days = Number(next());
    else if (a === '--node-modules') o.nodeModules = next();
    else if (a === '--line') {
      const [platform, runtime, base] = next().split(':');
      if (!['ios', 'android'].includes(platform) || !runtime || !/^[0-9a-f]{7,40}$/.test(base ?? '')) throw new Error('--line erwartet <ios|android>:<runtime>:<sha>');
      o.lines.push({ platform, runtime, base });
    }
    else throw new Error(`Unbekannte Option: ${a}`);
  }
  if (!o.commits.length) throw new Error('Mindestens ein --commit <sha> angeben.');
  if (o.platform && !['ios', 'android'].includes(o.platform)) throw new Error('--platform muss ios oder android sein.');
  if (!Number.isFinite(o.days) || o.days <= 0) throw new Error('--days muss eine positive Zahl sein.');
  return o;
}

function git(repo, args, opts = {}) {
  return execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], ...opts }).trim();
}
const isAncestor = (repo, a, b) => spawnSync('git', ['-C', repo, 'merge-base', '--is-ancestor', a, b]).status === 0;
const tail = (s, n = 12) => String(s ?? '').trim().split('\n').filter(Boolean).slice(-n).join('\n');

function checkLine(repo, line, commits, opts) {
  const missing = commits.filter(c => !isAncestor(repo, c, line.base));
  if (!missing.length) return { ...line, status: 'enthalten' };
  const dir = mkdtempSync(join(tmpdir(), 'anyvo-line-compat-'));
  const wt = join(dir, 'wt');
  try {
    git(repo, ['worktree', 'add', '--detach', '--quiet', wt, line.base]);
    symlinkSync(opts.nodeModules, join(wt, 'node_modules'));
    for (const c of missing) {
      const pick = spawnSync('git', ['-C', wt, 'cherry-pick', '--no-commit', '-x', c], { encoding: 'utf8' });
      if (pick.status !== 0) return { ...line, status: 'KONFLIKT', detail: tail(pick.stderr || pick.stdout) };
    }
    // Nichts mehr zu übernehmen: schon als (gleicher) Cherry-Pick auf der Linie.
    if (spawnSync('git', ['-C', wt, 'diff', '--cached', '--quiet']).status === 0) return { ...line, status: 'enthalten', detail: 'als Cherry-Pick schon auf der Linie' };
    const tsc = spawnSync('npx', ['tsc', '--noEmit', '-p', '.'], { cwd: wt, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
    if (tsc.status !== 0) return { ...line, status: 'TYPFEHLER', detail: tail(tsc.stdout || tsc.stderr) };
    if (opts.tests) {
      const changed = git(wt, ['diff', '--cached', '--name-only', '--diff-filter=ACMR']).split('\n')
        .filter(f => /\.(ts|tsx|js|mjs)$/.test(f) && !f.startsWith('supabase/functions/'));
      if (changed.length) {
        const jest = spawnSync('npx', ['jest', '--findRelatedTests', ...changed, '--passWithNoTests', '--maxWorkers=2'],
          { cwd: wt, encoding: 'utf8', env: { ...process.env, TZ: 'Europe/Zurich' }, maxBuffer: 64 * 1024 * 1024 });
        if (jest.status !== 0) return { ...line, status: 'TESTS ROT', detail: tail(jest.stderr || jest.stdout, 20) };
      }
    }
    return { ...line, status: 'passt' };
  } finally {
    spawnSync('git', ['-C', repo, 'worktree', 'remove', '--force', wt]);
    rmSync(dir, { recursive: true, force: true });
  }
}

export function main(argv = process.argv.slice(2), repo = process.cwd()) {
  let opts;
  try { opts = parseArgs(argv); } catch (e) { console.error(`FEHLER: ${e.message}`); return 2; }
  const ledgerFile = resolve(repo, LEDGER_PATH);
  const ledger = existsSync(ledgerFile) ? JSON.parse(readFileSync(ledgerFile, 'utf8')) : [];
  if (opts.lines.length) {
    console.log('Linien direkt angegeben (--line); OTA-Verzeichnis nicht verwendet.');
  } else if (opts.live) {
    try {
      const added = refreshLedger(repo, ledger);
      console.log(`OTA-Verzeichnis frisch aus EAS gelesen (nicht gespeichert): ${added} neue Einträge.`);
    } catch (e) { console.error(`FEHLER: EAS nicht lesbar: ${e.message}`); return 2; }
  } else {
    console.log('Hinweis: ohne --live gilt der Stand von docs/agent/ota-ledger.json (kann neuere OTAs nicht kennen).');
  }
  const commits = opts.commits.map(c => {
    try { return git(repo, ['rev-parse', '--verify', `${c}^{commit}`]); } catch { throw new Error(`Commit ${c} unbekannt (git fetch?)`); }
  });
  const nm = opts.nodeModules ?? join(repo, 'node_modules');
  if (!existsSync(nm)) { console.error(`FEHLER: node_modules fehlt (${nm}); --node-modules <pfad> angeben.`); return 2; }
  opts.nodeModules = realpathSync(nm);
  const lines = opts.lines.length
    ? opts.lines.map(l => ({ ...l, base: git(repo, ['rev-parse', '--verify', `${l.base}^{commit}`]) }))
    : activeLines(ledger, { days: opts.days, platform: opts.platform, runtime: opts.runtime });
  if (!lines.length) { console.error('FEHLER: keine aktuelle Linie gefunden (--days/--platform/--runtime prüfen, ggf. --live).'); return 2; }
  const results = [];
  for (const line of lines) {
    const missingBase = spawnSync('git', ['-C', repo, 'cat-file', '-e', `${line.base}^{commit}`]).status !== 0;
    const r = missingBase ? { ...line, status: 'BASIS FEHLT', detail: 'Live-Commit lokal unbekannt (git fetch --all?)' } : checkLine(repo, line, commits, opts);
    results.push(r);
    console.log(`${r.status === 'enthalten' || r.status === 'passt' ? '✅' : '❌'} ${r.platform} ${r.runtime} (live ${r.base.slice(0, 8)}): ${r.status}`);
    if (r.detail) console.log(r.detail.split('\n').map(l => `     ${l}`).join('\n'));
  }
  const code = verdict(results);
  console.log(code === 0
    ? 'OK: passt auf alle geprüften Linien (Typprüfung' + (opts.tests ? ' und zugehörige Tests' : '') + ').'
    : 'STOP: nicht als einzelner Cherry-Pick auslieferbar. Linie anpassen oder in der Übergabe ausnehmen.');
  return code;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { process.exit(main()); } catch (e) { console.error(`FEHLER: ${e.message}`); process.exit(2); }
}
