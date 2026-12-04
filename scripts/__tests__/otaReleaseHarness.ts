// Test-Harness für den Production-OTA-Wrapper (KEINE echte EAS-/Production-Aktion).
//
// • Fixture-Git-Repo (temp): eigene git-common-dir (Lock), kontrollierte Commits für den
//   Ancestry-Guard (base ⊂ release; `other` ist KEIN Vorfahre), immer sauberer Worktree.
// • Falsches `eas` im PATH mit Zustandsdatei: channel:view, update:list, update:view und
//   `update` (simuliert die Veröffentlichung, indem eine neue Group vorne angefügt wird).
//   Jeder Aufruf wird als JSON-argv protokolliert.
import { execFileSync, spawnSync, type SpawnSyncReturns } from 'child_process';
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { createHash } from 'crypto';

// Runtime-Vertrag aus der ECHTEN Production-Konfiguration (app.json, policy appVersion →
// expo.version). Kein fester Wert: eine Versionsanhebung (z. B. 1.0.4) hält die Guard-Tests
// gültig, die Mismatch-Fälle nutzen abgeleitete Nachbar-Runtimes.
const APP_EXPO = JSON.parse(readFileSync('app.json', 'utf8')).expo;
export const RELEASE_RUNTIME: string =
  APP_EXPO.runtimeVersion?.policy === 'appVersion' ? APP_EXPO.version : String(APP_EXPO.runtimeVersion);
const bumpPatch = (v: string, d: number) => { const p = v.split('.').map(Number); p[2] += d; return p.join('.'); };
export const OLDER_RUNTIME = bumpPatch(RELEASE_RUNTIME, -1);
export const NEWER_RUNTIME = bumpPatch(RELEASE_RUNTIME, +1);

export const SECRET = 'SECRETVALUE-do-not-print-123';
export const PROD_URL = 'https://axkkhyqrjrtbkumaulta.supabase.co';
export const FULL_ENV = [
  'EXPO_PUBLIC_BACKEND_ENV=production',
  `EXPO_PUBLIC_SUPABASE_URL=${PROD_URL}`,
  `EXPO_PUBLIC_SUPABASE_ANON_KEY=${SECRET}`,
  'SENTRY_AUTH_TOKEN=' + SECRET,
].join('\n');

export interface FakeEntry { platform: string; id: string; gitCommitHash: string | null; runtimeVersion: string }
export interface FakeGroup { group: string; createdAt?: string; entries: FakeEntry[] }
export interface FakeState {
  groups: FakeGroup[];                 // neueste zuerst
  branches?: string[];                 // Channel production → Branches (Default ['production'])
  channelName?: string;
  paused?: boolean;
  rollout?: boolean;
  raceAtList?: number;                 // beim n-ten update:list erscheint raceGroup (fremder Publish)
  raceGroup?: FakeGroup;
  failUpdate?: boolean;                // `eas update` schlägt fehl
  sleepMs?: number;                    // `eas update` dauert (Parallelstart-/Signal-Tests)
  publishHash?: string;                // simulierte Abweichung des veröffentlichten gitCommitHash
  publishRuntime?: string;
  publishExtraPlatform?: string;       // simulierte fremde Plattform in der neuen Group
  listCalls?: number;
  ignoreListFilters?: boolean;         // update:list ignoriert --platform/--runtime-version (Fail-safe-Test)
  fingerprintHash?: string;
  fingerprintFail?: boolean;
  fingerprintRace?: boolean;
  fingerprintCalls?: number;
  builds?: Record<string, unknown>;    // build:view <id> --json → Eintrag; fehlt → Fehler (Build unbekannt)
  writeDist?: boolean;                 // Publish legt wie die echte CLI dist/_expo/static/js/<plattform>/ an
}

const FAKE_EAS = `#!/usr/bin/env node
const fs = require('fs');
const a = process.argv.slice(2);
fs.appendFileSync(process.env.FAKE_EAS_LOG, JSON.stringify(a) + '\\n');
const load = () => JSON.parse(fs.readFileSync(process.env.FAKE_EAS_STATE, 'utf8'));
const save = s => fs.writeFileSync(process.env.FAKE_EAS_STATE, JSON.stringify(s));
const out = o => process.stdout.write(JSON.stringify(o));
if (a[0] === 'env:list') process.stdout.write(fs.readFileSync(process.env.FAKE_ENV_FILE, 'utf8'));
else if (a[0] === 'env:exec') {
  // Wie die echte CLI: Plain-text- und Sensitive-Werte nur in den Kindprozess, Secret nie.
  const vars = {};
  for (const line of fs.readFileSync(process.env.FAKE_ENV_FILE, 'utf8').split('\\n')) {
    const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (!m || !m[2]) continue;
    if (/secret env variable/.test(m[2])) continue;
    vars[m[1]] = /sensitive env variable/.test(m[2]) ? 'FAKE-SENSITIVE-VALUE' : m[2];
  }
  const r = require('child_process').spawnSync(a[2], { shell: true, stdio: 'inherit', env: Object.assign({}, process.env, vars) });
  process.exit(r.status == null ? 1 : r.status);
}
else if (a[0] === 'channel:view') {
  const s = load();
  out({ currentPage: {
    name: s.channelName || 'production', isPaused: !!s.paused,
    branchMapping: { version: 0, data: s.rollout ? [{ branchId: 'b1', branchMappingLogic: 'x' }, { branchId: 'b2' }] : [{ branchId: 'b1', branchMappingLogic: 'true' }] },
    updateBranches: (s.branches || ['production']).map(n => ({ name: n, updateGroups: [] })),
  } });
} else if (a[0] === 'update:list') {
  const s = load();
  s.listCalls = (s.listCalls || 0) + 1;
  if (s.raceAtList && s.listCalls === s.raceAtList && s.raceGroup) s.groups.unshift(s.raceGroup);
  save(s);
  // Wie die echte CLI: optionale Serverfilter --platform / --runtime-version (neueste zuerst).
  const pf = a.includes('--platform') ? a[a.indexOf('--platform') + 1] : null;
  const rv = a.includes('--runtime-version') ? a[a.indexOf('--runtime-version') + 1] : null;
  const rows = [];
  for (const g of s.groups) {
    const match = s.ignoreListFilters ? g.entries : g.entries.filter(e => (!pf || e.platform === pf) && (!rv || e.runtimeVersion === rv));
    if (!match.length) continue;
    rows.push({ group: g.group, platforms: g.entries.map(e => e.platform).join(', '), runtimeVersion: match[0].runtimeVersion });
  }
  out({ name: 'production', currentPage: rows });
} else if (a[0] === 'build:view') {
  const b = (load().builds || {})[a[1]];
  if (!b) { process.stderr.write('Build not found'); process.exit(1); }
  out(b);
} else if (a[0] === 'fingerprint:generate') {
  const s = load();
  s.fingerprintCalls = (s.fingerprintCalls || 0) + 1; save(s);
  if (s.fingerprintFail) process.exit(1);
  out({hash: s.fingerprintRace && s.fingerprintCalls > 1 ? 'f'.repeat(40) : s.fingerprintHash});
} else if (a[0] === 'update:view') {
  const s = load();
  const g = s.groups.find(x => x.group === a[1]);
  out((g ? g.entries : []).map(e => Object.assign({}, e, { group: g.group, branch: 'production', createdAt: g.createdAt || '2026-10-04T00:00:00.000Z' })));
} else if (a[0] === 'update') {
  let s = load();
  // Test-owned barrier: keep the first publisher inside update until the
  // parallel-start assertion has finished, independent of machine speed.
  const barrier = process.env.FAKE_UPDATE_RELEASE_FILE;
  const barrierStart = Date.now();
  while (barrier && !fs.existsSync(barrier)) {
    if (Date.now() - barrierStart > 120000) process.exit(2);
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 25);
  }
  if (s.sleepMs) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, s.sleepMs);
  if (s.failUpdate) process.exit(1);
  s = load();
  const p = a[a.indexOf('--platform') + 1];
  const hash = s.publishHash || process.env.EXPO_PUBLIC_RELEASE_GIT_COMMIT || null;
  const rt = s.publishRuntime || process.env.FAKE_RELEASE_RUNTIME;
  const entries = [{ platform: p, id: 'u-new-' + p, gitCommitHash: hash, runtimeVersion: rt }];
  if (s.publishExtraPlatform) entries.push({ platform: s.publishExtraPlatform, id: 'u-new-x', gitCommitHash: hash, runtimeVersion: rt });
  s.groups.unshift({ group: 'g-new-' + (s.groups.length + 1), entries });
  save(s);
  if (s.writeDist) {
    const d = require('path').join('dist', '_expo', 'static', 'js', p);
    fs.mkdirSync(d, { recursive: true });
    fs.writeFileSync(require('path').join(d, 'index-test.hbc'), 'bytecode');
    fs.writeFileSync(require('path').join(d, 'index-test.hbc.map'), JSON.stringify({ version: 3, debugId: '00000000-0000-4000-8000-000000000000' }));
  }
}
`;

const GIT_ENV = { GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' };
const git = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8', env: { ...process.env, ...GIT_ENV } }).trim();

/** Was das falsche Sentry-Upload-Skript sah (nie der Token-Wert selbst). */
export interface FakeUploadCall { argv: string[]; hasToken: boolean; tokenIsFixtureSecret: boolean; org?: string; project?: string; url?: string }

const fakeUploadScript = (exitCode: number) => `#!/usr/bin/env node
const fs = require('fs');
const t = process.env.SENTRY_AUTH_TOKEN || '';
fs.appendFileSync(process.env.FAKE_UPLOAD_LOG, JSON.stringify({ argv: process.argv.slice(2), hasToken: !!t,
  tokenIsFixtureSecret: t === process.env.FAKE_SECRET_MARKER, org: process.env.SENTRY_ORG,
  project: process.env.SENTRY_PROJECT, url: process.env.SENTRY_URL }) + '\\n');
process.exit(${exitCode});
`;

export interface Harness {
  dir: string;
  repo: string;
  base: string;      // aktiver Production-Commit (Vorfahre von release)
  release: string;   // HEAD des Fixture-Repos
  other: string;     // KEIN Vorfahre von release
  lockPath: string;
  fullEnvFile: string;
  qualityEvidenceFile: string;
  envFileWith(content: string): string;
  setState(s: FakeState): void;
  state(): FakeState;
  calls(): string[][];
  updateCalls(): string[][];
  resetCalls(): void;
  installFakeUpload(exitCode?: number): void;
  removeFakeUpload(): void;
  uploadCalls(): FakeUploadCall[];
  run(args: string[], opts?: { envFile?: string; cmd?: string[]; env?: Record<string, string>; qualityEvidence?: boolean }): { code: number | null; out: string };
  baseEnv(extra?: Record<string, string>): NodeJS.ProcessEnv;
  defaultState(): FakeState;
}

/**
 * Baut Fixture-Repo + falsches `eas`. Quelle: die echten Wrapper-Dateien dieses Repos.
 * `appVersion`: Release-Runtime des Fixture-Repos überschreiben (policy appVersion → version),
 * z. B. um einen Hotfix für eine ältere, parallel aktive Runtime zu modellieren.
 * `appJson`: komplett eigene app.json (z. B. nicht bestimmbare Runtime).
 */
export function createHarness(opts: { appVersion?: string; appJson?: unknown; easJson?: unknown } = {}): Harness {
  const dir = mkdtempSync(join(tmpdir(), 'anyvo-ota-test-'));
  const repo = join(dir, 'repo');
  mkdirSync(join(repo, 'scripts'), { recursive: true });
  for (const f of ['scripts/update-production.mjs', 'scripts/guard-prod-supabase.mjs', 'scripts/release-quality-evidence.mjs', 'package.json', 'app.json']) copyFileSync(f, join(repo, f));
  // OTA-Abdeckung ist separat in otaCoverage.node.test.mjs getestet; hier steuerbarer Stub.
  // Fixture-only module, never copied back to an application/release checkout.
  writeFileSync(join(repo, 'scripts/check-ota-coverage.mjs'),
    "export function main() { console.log('STUB OTA-Abdeckung'); return Number(process.env.FAKE_OTA_COVERAGE_EXIT ?? 0); }\n");
  if (opts.easJson !== undefined) writeFileSync(join(repo, 'eas.json'), JSON.stringify(opts.easJson, null, 2));
  if (opts.appJson !== undefined) writeFileSync(join(repo, 'app.json'), JSON.stringify(opts.appJson, null, 2));
  else {
    const app = JSON.parse(readFileSync('app.json', 'utf8'));
    // Standard-Fixtures modellieren eine gemeinsame appVersion-Runtime.
    // Plattform-Overrides nur über explizites appJson in den Test aufnehmen.
    if (opts.appVersion) app.expo.version = opts.appVersion;
    delete app.expo.ios?.runtimeVersion;
    delete app.expo.ios?.version;
    delete app.expo.android?.runtimeVersion;
    delete app.expo.android?.version;
    writeFileSync(join(repo, 'app.json'), JSON.stringify(app, null, 2));
  }
  const releaseRuntime = opts.appVersion ?? RELEASE_RUNTIME;
  writeFileSync(join(repo, '.gitignore'), 'node_modules/\ndist/\n');
  git(repo, 'init', '-q', '-b', 'main');
  git(repo, 'add', '-A');
  git(repo, 'commit', '-q', '-m', 'base');
  const base = git(repo, 'rev-parse', 'HEAD');
  writeFileSync(join(repo, 'RELEASE.txt'), 'release\n');
  git(repo, 'add', 'RELEASE.txt');
  git(repo, 'commit', '-q', '-m', 'release');
  const release = git(repo, 'rev-parse', 'HEAD');
  const other = git(repo, 'commit-tree', `${base}^{tree}`, '-p', base, '-m', 'other');   // Seitenzweig ohne Checkout

  // Synthetic offline attestations only; these are never production QA receipts.
  const proof = join(dir, 'quality-fixture.log');
  writeFileSync(proof, 'synthetic offline fixture evidence\n');
  const artifact = { path: proof, sha256: createHash('sha256').update(readFileSync(proof)).digest('hex') };
  const fixtureApp = JSON.parse(readFileSync(join(repo, 'app.json'), 'utf8')).expo;
  const qualityPaths: Record<string, string> = {};
  for (const platform of ['ios', 'android']) {
    const rv = fixtureApp[platform]?.runtimeVersion ?? fixtureApp.runtimeVersion;
    const runtime = typeof rv === 'string' ? rv : rv?.policy === 'appVersion' ? (fixtureApp[platform]?.version ?? fixtureApp.version) : 'UNRESOLVED';
    const path = join(dir, `quality-${platform}.json`);
    writeFileSync(path, JSON.stringify({ schemaVersion: 1, source: { commit: release, tree: git(repo, 'rev-parse', 'HEAD^{tree}') }, target: { platform, runtime }, producer: 'fixture-writer',
      checks: { typecheck: { exitCode: 0, evidence: artifact }, eslint: { exitCode: 0, errors: 0, warnings: 0, evidence: artifact }, tests: { exitCode: 0, passed: 1, failed: 0, skipped: 0, evidence: artifact }, diff: { exitCode: 0, evidence: artifact } },
      review: { status: 'PASS', sourceCommit: release, reviewer: 'fixture-reviewer', evidence: artifact } }));
    qualityPaths[platform] = path;
  }

  const callLog = join(dir, 'eas-calls.jsonl');
  const uploadLog = join(dir, 'upload-calls.jsonl');
  const uploadScript = join(repo, 'node_modules', '@sentry', 'react-native', 'scripts', 'expo-upload-sourcemaps.js');
  const stateFile = join(dir, 'eas-state.json');
  const fakeEas = join(dir, 'eas');
  writeFileSync(fakeEas, FAKE_EAS);
  chmodSync(fakeEas, 0o755);

  let n = 0;
  const envFileWith = (content: string) => { const f = join(dir, `env-${++n}.txt`); writeFileSync(f, content); return f; };
  const fullEnvFile = envFileWith(FULL_ENV);
  const defaultState = (): FakeState => ({
    groups: [{ group: 'g-prod', createdAt: '2026-10-04T14:20:03.537Z', entries: [
      { platform: 'ios', id: 'u-ios', gitCommitHash: base, runtimeVersion: releaseRuntime },
      { platform: 'android', id: 'u-android', gitCommitHash: base, runtimeVersion: releaseRuntime },
    ] }],
  });
  const setState = (s: FakeState) => writeFileSync(stateFile, JSON.stringify(s));
  setState(defaultState());

  const calls = (): string[][] => (existsSync(callLog) ? readFileSync(callLog, 'utf8').trim().split('\n').filter(Boolean).map(l => JSON.parse(l)) : []);
  const baseEnv = (extra: Record<string, string> = {}) => ({
    ...process.env, PATH: `${dir}:${process.env.PATH}`,
    FAKE_ENV_FILE: fullEnvFile, FAKE_EAS_LOG: callLog, FAKE_EAS_STATE: stateFile, FAKE_RELEASE_RUNTIME: releaseRuntime,
    // Nie einen echten Token der Entwicklungsumgebung in Tests mitnehmen.
    FAKE_UPLOAD_LOG: uploadLog, FAKE_SECRET_MARKER: SECRET, SENTRY_AUTH_TOKEN: '', ...extra,
  });
  const run: Harness['run'] = (args, opts = {}) => {
    const cmd = opts.cmd ?? ['node', 'scripts/update-production.mjs'];
    const a = [...cmd.slice(1), ...args];
    if (opts.qualityEvidence !== false && !args.includes('--quality-evidence')) a.push('--quality-evidence', qualityPaths[args[args.indexOf('--platform') + 1]] ?? qualityPaths.ios);
    if (opts.envFile) a.push('--env-list-file', opts.envFile);
    const r: SpawnSyncReturns<string> = spawnSync(cmd[0], a, { cwd: repo, encoding: 'utf8', env: baseEnv(opts.env) });
    return { code: r.status, out: `${r.stdout}${r.stderr}` };
  };
  return {
    dir, repo, base, release, other,
    lockPath: join(repo, '.git', 'anyvo-production-ota.lock'),
    fullEnvFile, qualityEvidenceFile: qualityPaths.ios, envFileWith, setState,
    state: () => JSON.parse(readFileSync(stateFile, 'utf8')),
    calls, updateCalls: () => calls().filter(a => a[0] === 'update'),
    resetCalls: () => { rmSync(callLog, { force: true }); rmSync(uploadLog, { force: true }); },
    installFakeUpload: (exitCode = 0) => {
      mkdirSync(join(uploadScript, '..'), { recursive: true });
      writeFileSync(uploadScript, fakeUploadScript(exitCode));
    },
    removeFakeUpload: () => rmSync(join(repo, 'node_modules'), { recursive: true, force: true }),
    uploadCalls: () => (existsSync(uploadLog) ? readFileSync(uploadLog, 'utf8').trim().split('\n').filter(Boolean).map(l => JSON.parse(l)) : []),
    run, baseEnv, defaultState,
  };
}

export function destroyHarness(h: Harness) {
  rmSync(h.dir, { recursive: true, force: true });
}
