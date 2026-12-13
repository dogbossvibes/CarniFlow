#!/usr/bin/env node
// ANYVO — PRODUCTION EAS Update (abgesichert). Veröffentlicht NICHT automatisch.
//
//   node scripts/update-production.mjs --platform ios --confirm --message "Was wurde geändert"
//   npm run update:production:ios -- --message "Was wurde geändert"
//   npm run update:production:ios -- --message "…" --dry-run      (alle Guards, KEINE Veröffentlichung)
//
//   Erste OTA einer Runtime (nur ohne bestehende Group für Plattform+Runtime):
//   node scripts/update-production.mjs --platform android --initial-runtime-release \
//     --initial-runtime-build-id <EAS-Build-ID> --confirm --message "…"
//
// Do not replace this with a direct production `eas update` command.
// ANYVO production OTA requires --environment production.
//
// Diese Datei ist der EINZIGE kanonische Production-OTA-Entry (siehe AGENTS.md /
// CLAUDE.md, Abschnitt „ANYVO Production OTA — zwingende Regel"). Sie führt
// AUSSCHLIESSLICH aus:
//
//   eas update --channel production --environment production --platform <ios|android> --message "<msg>"
//
// und verweigert alles andere:
//   • keine Message            → Abbruch
//   • keine explizite Plattform (ios|android) → Abbruch (nie versehentlich beide)
//   • kein --confirm           → Abbruch (nur Hinweis)
//   • Staging-Supabase im lokalen Env (guard-prod-supabase.mjs) → Abbruch
//   • der EAS-Environment `production` fehlt EXPO_PUBLIC_BACKEND_ENV,
//     EXPO_PUBLIC_SUPABASE_URL oder EXPO_PUBLIC_SUPABASE_ANON_KEY → Abbruch
//     (lib/supabase.ts wirft beim Start ohne diese Werte → expo-updates fiele auf
//      einen älteren Stand zurück; so geschehen bei 2ddc0d7c/67280672)
// Keine Runtime-/Versionsänderung, keine Secrets in der Ausgabe (nur Variablennamen).
//
// ── Race-Schutz (parallele Sessions/Worktrees) ─────────────────────────────────
// Vorfall 2026-10-04: eine OTA aus einem Worktree überschrieb einen 14 Minuten zuvor
// aus einer anderen Session veröffentlichten Production-Fix. Deshalb zusätzlich:
//   1. Gemeinsamer Release-Lock im git-common-dir (für ALLE Worktrees dieses Repos
//      derselbe Pfad), atomar per mkdir. Zweite Session → HARD STOP. Stale Locks
//      werden nie automatisch gelöscht (nur explizit: --clear-stale-lock, und nur
//      wenn der Halter-Prozess auf diesem Rechner nachweislich beendet ist).
//   2. EAS ist die einzige Quelle für den LIVE-Stand: nach Lock-Erwerb frisch lesen
//      (nie ANYVO_MASTER_STATUS.md, nie Erinnerung, nie ein früherer Preflight).
//   3. Ancestry-Guard: aktiver Production-gitCommitHash MUSS Vorfahre des Release-HEAD
//      sein — sonst würde die OTA Production-Fixes zurückrollen. Kein Auto-Rebase.
//   4. Runtime-/Channel-/Plattform-/Clean-Tree-Guard.
//      Runtime-Isolation (mehrere Production-Runtimes gleichzeitig aktiv, z. B. 1.0.3 + 1.0.4):
//      Ziel-Runtime = --runtime bzw. eindeutig aus app.json (sonst STOP). Baseline ist die
//      neueste Production-Group mit GENAU dieser Plattform UND Runtime — nie die global
//      neueste Group. Fehlt sie → STOP (fail closed). Die erste OTA einer Runtime nur
//      ausdrücklich per
//        --initial-runtime-release --initial-runtime-build-id <EAS-Build-ID> --confirm
//      und nur, solange für Plattform+Runtime noch KEINE Group existiert. Baseline ist dann
//      der native Production-Build DIESER Runtime (frisch per `eas build:view` validiert:
//      FINISHED, Plattform, Runtime, App-Version, Channel/Profil production, gitCommitHash);
//      dessen Commit muss Vorfahre des Release-HEAD sein. Nie die OTA einer fremden Runtime.
//   5. ZWEITER EAS-Check unmittelbar vor `eas update`; Änderung → HARD STOP. Im Initial-Fall:
//      inzwischen eine Group für Plattform+Runtime → HARD STOP (kein Umschalten auf eine
//      OTA-Basis); sonst Build und Ancestry erneut validieren.
//   6. Nachkontrolle: neue Group live, Plattform/Runtime/gitCommitHash exakt, aktive Group
//      der Release-Runtime, nur eine Plattform, neueste Group der anderen Plattform
//      unverändert — sonst Fehler (Exit 2). KEIN automatischer Rollback, KEINE zweite OTA.
//   Zusätzlich direkt nach erfolgreichem `eas update`: Sentry-Sourcemaps hochladen
//   (uploadSourcemapsAfterPublish). Fehlt der Token oder scheitert der Upload → nur Warnung.
// Grenze: der Lock serialisiert nur Releases aus Worktrees DIESES lokalen Repos. Andere
// Rechner, CI oder manuelle `eas update`-Aufrufe erfasst er nicht — dafür bleibt der
// zweite EAS-Check Pflicht (Restfenster: Bundle-Export innerhalb von `eas update`).
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { hostname } from 'node:os';
import { isAbsolute, join, resolve } from 'node:path';
import { assertProductionSupabase, PROD_REF } from './guard-prod-supabase.mjs';
import { validateQualityEvidence } from './release-quality-evidence.mjs';
import { main as checkOtaCoverage } from './check-ota-coverage.mjs';

export const REQUIRED_PRODUCTION_ENV = Object.freeze([
  'EXPO_PUBLIC_BACKEND_ENV',
  'EXPO_PUBLIC_SUPABASE_URL',
  'EXPO_PUBLIC_SUPABASE_ANON_KEY',
]);
// Empfohlen, aber kein Abbruchgrund: ohne Sentry-Adresse ist die Absturz-/Fehler-
// erfassung im OTA-Bundle still aus (eas update liest nur die EAS-Environment,
// nicht den `env`-Block der Build-Profile in eas.json).
export const RECOMMENDED_PRODUCTION_ENV = Object.freeze([
  'EXPO_PUBLIC_SENTRY_DSN',
  // Ohne Geoapify-Schlüssel gibt es Adressvorschläge für DE/AT erst nach «Suchen» (OpenStreetMap).
  'EXPO_PUBLIC_GEOAPIFY_KEY',
]);
const RECOMMENDED_EFFECT = Object.freeze({
  EXPO_PUBLIC_SENTRY_DSN: 'Absturz-/Fehlerberichte sind in diesem Update aus',
  EXPO_PUBLIC_GEOAPIFY_KEY: 'Adressvorschläge für Deutschland/Österreich erst nach «Suchen»',
});
export const ALLOWED_PLATFORMS = Object.freeze(['ios', 'android']);
export const PRODUCTION_CHANNEL = 'production';
export const PRODUCTION_BRANCH = 'production';
export const LOCK_DIR_NAME = 'anyvo-production-ota.lock';
export const PRODUCTION_CHANGED_MESSAGE = 'Production changed during release preparation.';

/** Die einzigen Argumente, mit denen eine Production-OTA je gestartet wird. */
export function buildProductionUpdateArgs({ platform, message }) {
  if (!ALLOWED_PLATFORMS.includes(platform)) throw new Error(`platform muss explizit ios oder android sein (war: ${platform ?? '—'})`);
  if (typeof message !== 'string' || !message.trim()) throw new Error('message darf nicht leer sein');
  return [
    'update',
    '--channel', PRODUCTION_CHANNEL,
    '--environment', 'production',
    '--platform', platform,
    '--message', message,
    '--non-interactive',
  ];
}

/**
 * Parst `eas env:list production --format short` (Zeilen NAME=WERT). Gibt nur
 * Namen/Vorhandensein zurück — Werte verlassen diese Funktion nie.
 */
export function checkProductionEnv(listOutput) {
  const values = new Map();
  for (const line of String(listOutput).split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)=(.*)$/);
    if (m) values.set(m[1], m[2].trim());
  }
  const missing = REQUIRED_PRODUCTION_ENV.filter(k => !values.get(k));
  const problems = [];
  if (values.get('EXPO_PUBLIC_BACKEND_ENV') && values.get('EXPO_PUBLIC_BACKEND_ENV') !== 'production') {
    problems.push('EXPO_PUBLIC_BACKEND_ENV ist nicht "production"');
  }
  const url = values.get('EXPO_PUBLIC_SUPABASE_URL');
  if (url && !url.includes(PROD_REF)) problems.push('EXPO_PUBLIC_SUPABASE_URL zeigt nicht auf das Production-Projekt');
  const warnings = RECOMMENDED_PRODUCTION_ENV.filter(k => !values.get(k))
    .map(k => `${k} fehlt — ${RECOMMENDED_EFFECT[k] ?? 'empfohlen'}`);
  return { ok: missing.length === 0 && problems.length === 0, missing, problems, warnings, present: REQUIRED_PRODUCTION_ENV.filter(k => values.get(k)) };
}

/** Env für `eas update`: setzt EXPO_PUBLIC_RELEASE_GIT_COMMIT auf den geprüften HEAD (nur gültige SHA). */
export function buildPublishEnv(baseEnv, head) {
  const env = { ...baseEnv };
  if (/^[0-9a-f]{40}$/.test(head ?? '')) env.EXPO_PUBLIC_RELEASE_GIT_COMMIT = head;
  else delete env.EXPO_PUBLIC_RELEASE_GIT_COMMIT;
  return env;
}

// ── Sentry-Sourcemaps nach dem Publish (nie blockierend) ──────────────────────
// Nach einem erfolgreichen `eas update` lädt der Wrapper die Sourcemaps des eben
// exportierten Bundles zu Sentry hoch (Expo-Doku „Using Sentry" → Usage with Expo Update:
// `npx sentry-expo-upload-sourcemaps dist`). Zuordnung über Debug-IDs (metro.config.js:
// getSentryExpoConfig), deshalb braucht es keine Release-/Dist-Angabe. Jeder Fehler hier
// ist nur eine Warnung: der Publish ist dann schon live und wird nie blockiert.
// Der Token-Wert wird nie gelesen oder ausgegeben, nur sein Name und seine Sichtbarkeit.

/** Ausgabeordner von `eas update` (Standard von --input-dir). */
export const EAS_UPDATE_EXPORT_DIR = 'dist';
export const SENTRY_UPLOAD_SCRIPT = 'node_modules/@sentry/react-native/scripts/expo-upload-sourcemaps.js';
export const SENTRY_UPLOAD_TIMEOUT_MS = 10 * 60 * 1000;
export const SENTRY_SOURCEMAP_DOC = 'docs/agent/SENTRY_SOURCEMAPS.md';

/** Ordner mit Bundle und Sourcemap genau dieser Plattform im eas-update-Export. */
export function sourcemapDirFor(platform) {
  if (!ALLOWED_PLATFORMS.includes(platform)) throw new Error(`platform muss ios oder android sein (war: ${platform ?? '—'})`);
  return `${EAS_UPDATE_EXPORT_DIR}/_expo/static/js/${platform}`;
}

/**
 * Woher kommt SENTRY_AUTH_TOKEN? 'local' (Umgebung des Wrappers) vor 'eas' (EAS-Environment
 * production, Sichtbarkeit Plain text oder Sensitive → über `eas env:exec` lesbar).
 * Sichtbarkeit Secret ist nur auf EAS-Build-Servern lesbar → kein Upload von diesem Rechner.
 */
export function sentryTokenSource({ localToken, envListing }) {
  if (typeof localToken === 'string' && localToken.trim()) return { source: 'local' };
  let value = null;
  for (const line of String(envListing ?? '').split(/\r?\n/)) {
    const m = line.match(/^\s*SENTRY_AUTH_TOKEN=(.*)$/);
    if (m) value = m[1].trim();
  }
  if (!value) return { source: 'none', reason: 'missing' };
  if (/secret env variable/i.test(value)) return { source: 'none', reason: 'secret' };
  return { source: 'eas' };
}

/** Sentry-API-Adresse zur Region der DSN (z. B. ingest.de.sentry.io → https://de.sentry.io/). */
export function sentryUrlFromDsn(dsn) {
  try {
    const host = new URL(String(dsn)).hostname;
    const m = host.match(/\.ingest\.([a-z]{2})\.sentry\.io$/);
    if (m) return m[1] === 'us' ? 'https://sentry.io/' : `https://${m[1]}.sentry.io/`;
    if (/(^|\.)sentry\.io$/.test(host)) return 'https://sentry.io/';
  } catch { /* keine gültige DSN */ }
  return null;
}

/**
 * Org/Projekt/URL aus dem Production-Build-Profil in eas.json (dieselben Werte nutzt der
 * native Build). Das Sentry-Plugin in app.json hat keine Optionen. Keine Secrets.
 */
export function sentryProjectFromEasJson(easJson) {
  const env = easJson?.build?.production?.env ?? {};
  const url = sentryUrlFromDsn(env.EXPO_PUBLIC_SENTRY_DSN);
  if (typeof env.SENTRY_ORG !== 'string' || !env.SENTRY_ORG.trim()
    || typeof env.SENTRY_PROJECT !== 'string' || !env.SENTRY_PROJECT.trim() || !url) return null;
  return { SENTRY_ORG: env.SENTRY_ORG.trim(), SENTRY_PROJECT: env.SENTRY_PROJECT.trim(), SENTRY_URL: url };
}

/** Vorab-Bewertung (auch im Dry-Run): wird nach dem Publish hochgeladen? Nur Warnungen, nie Abbruch. */
export function planSourcemapUpload({ tokenSource, sentryProject, hasUploadScript }) {
  const warnings = [];
  if (!sentryProject) warnings.push('Sentry-Org/-Projekt nicht bestimmbar (eas.json build.production.env: SENTRY_ORG, SENTRY_PROJECT, EXPO_PUBLIC_SENTRY_DSN)');
  if (tokenSource?.source === 'none') {
    warnings.push(tokenSource.reason === 'secret'
      ? 'SENTRY_AUTH_TOKEN ist in EAS production als «Secret» hinterlegt und nur auf EAS-Build-Servern lesbar — für den OTA-Upload als «Sensitive» hinterlegen oder lokal setzen'
      : 'SENTRY_AUTH_TOKEN fehlt (weder lokal noch in EAS production)');
  }
  if (!hasUploadScript) warnings.push(`Upload-Skript fehlt (${SENTRY_UPLOAD_SCRIPT}; npm ci?)`);
  return { upload: warnings.length === 0, via: tokenSource?.source ?? 'none', warnings };
}

/** Frische Sourcemaps dieses Publishs (nicht älter als publishStartedAtMs) im Plattformordner. */
export function findFreshSourcemaps(dir, publishStartedAtMs) {
  let names;
  try { names = readdirSync(dir); } catch { return { maps: [], stale: 0, withDebugId: 0 }; }
  const maps = [];
  let stale = 0, withDebugId = 0;
  for (const name of names.filter(n => n.endsWith('.map'))) {
    const file = join(dir, name);
    if (statSync(file).mtimeMs + 2000 < publishStartedAtMs) { stale++; continue; }
    maps.push(file);
    try {
      const map = JSON.parse(readFileSync(file, 'utf8'));
      if (map.debugId || map.debug_id) withDebugId++;
    } catch { /* unlesbar → zählt nicht als Debug-ID */ }
  }
  return { maps, stale, withDebugId };
}

/**
 * Upload nach erfolgreichem Publish. Wirft nie; Rückgabe 'uploaded' | 'skipped' | 'failed'.
 * Token lokal → Skript direkt; Token in EAS → `eas env:exec production` (lädt Plain-text- und
 * Sensitive-Variablen nur in den Kindprozess, ohne sie auszugeben).
 */
export function uploadSourcemapsAfterPublish({ platform, plan, sentryProject, publishStartedAtMs, run = execFileSync, log = console.log }) {
  const warn = msg => log(`⚠️  Sentry-Sourcemaps: ${msg}. Die OTA ist trotzdem veröffentlicht. Anleitung: ${SENTRY_SOURCEMAP_DOC}`);
  try {
    if (!plan?.upload) {
      for (const w of plan?.warnings ?? ['nicht vorbereitet']) warn(`${w} — kein Upload`);
      return 'skipped';
    }
    const dir = sourcemapDirFor(platform);
    const found = findFreshSourcemaps(dir, publishStartedAtMs);
    if (!found.maps.length) {
      warn(`keine frischen Sourcemaps in ${dir} gefunden${found.stale ? ` (${found.stale} ältere ignoriert)` : ''} — kein Upload`);
      return 'skipped';
    }
    if (found.withDebugId < found.maps.length) {
      log('⚠️  Sentry-Sourcemaps: mindestens eine Sourcemap ohne Debug-ID (metro.config.js nutzt getSentryExpoConfig?) — Zuordnung in Sentry unsicher.');
    }
    log(`\n── Sentry-Sourcemaps (${platform}, ${dir}) → ${sentryProject.SENTRY_ORG}/${sentryProject.SENTRY_PROJECT} ──`);
    const env = { ...process.env, ...sentryProject };
    const opts = { stdio: 'inherit', env, timeout: SENTRY_UPLOAD_TIMEOUT_MS };
    if (plan.via === 'local') run(process.execPath, [SENTRY_UPLOAD_SCRIPT, dir], opts);
    else run('eas', ['env:exec', 'production', `node ${SENTRY_UPLOAD_SCRIPT} ${dir}`, '--non-interactive'], opts);
    log('✅ Sentry-Sourcemaps hochgeladen.');
    return 'uploaded';
  } catch {
    warn('Upload fehlgeschlagen (siehe Ausgabe oben; Token-Rechte/Netz?)');
    return 'failed';
  }
}

// ── Reine Guard-Logik (testbar, ohne I/O) ─────────────────────────────────────

/** Plattformgenaue Bundle-Runtime; mehrdeutige oder ungültige Overrides → STOP. */
export function resolveReleaseRuntime(appJson, platform) {
  const expo = appJson?.expo ?? appJson ?? {};
  if (platform !== undefined && !ALLOWED_PLATFORMS.includes(platform)) return null;
  const hasOverride = p => Object.hasOwn(expo[p] ?? {}, 'runtimeVersion');
  if (platform === undefined && ALLOWED_PLATFORMS.some(hasOverride)) return null;
  const rv = platform && hasOverride(platform) ? expo[platform].runtimeVersion : expo.runtimeVersion;
  if (typeof rv === 'string' && rv.trim()) return rv.trim();
  const version = (platform && expo[platform]?.version) ?? expo.version;
  if (rv && typeof rv === 'object' && rv.policy === 'appVersion' && typeof version === 'string' && version.trim()) return version.trim();
  return null;   // andere Policies (fingerprint/nativeVersion) → nicht sicher vorab bestimmbar → STOP
}

function parseJsonOutput(raw) {
  const s = String(raw ?? '');
  const starts = [s.indexOf('{'), s.indexOf('[')].filter(i => i >= 0);
  if (!starts.length) throw new Error('keine JSON-Ausgabe');
  return JSON.parse(s.slice(Math.min(...starts)));
}

/** Channel → Branch: genau ein Branch `production`, 100 % (kein Rollout), nicht pausiert. */
export function checkChannelMapping(channelJson) {
  const cp = channelJson?.currentPage;
  const problems = [];
  if (!cp) return { ok: false, problems: ['Channel production nicht lesbar'] };
  if (cp.name !== PRODUCTION_CHANNEL) problems.push(`Channel ist "${cp.name}", erwartet "${PRODUCTION_CHANNEL}"`);
  if (cp.isPaused) problems.push('Channel production ist pausiert');
  const branches = (cp.updateBranches ?? []).map(b => b.name);
  if (branches.length !== 1 || branches[0] !== PRODUCTION_BRANCH) problems.push(`Channel production zeigt auf Branch(es) ${JSON.stringify(branches)}, erwartet ["${PRODUCTION_BRANCH}"]`);
  let mapping = cp.branchMapping;
  if (typeof mapping === 'string') { try { mapping = JSON.parse(mapping); } catch { mapping = null; } }
  const rules = mapping?.data ?? [];
  if (rules.length !== 1 || String(rules[0]?.branchMappingLogic) !== 'true') problems.push('Channel production hat ein Rollout-/Mehrfach-Mapping');
  return { ok: problems.length === 0, problems };
}

const groupPlatforms = g => String(g?.platforms ?? '').split(',').map(s => s.trim()).filter(Boolean);

/**
 * Neueste Update-Group des Branches, die die Zielplattform enthält (aus `eas update:list --json`,
 * neueste zuerst). NUR für --initial-runtime-release; sonst selectBaselineGroupId (runtime-genau).
 */
export function pickActiveGroupId(updateListJson, platform) {
  const page = updateListJson?.currentPage ?? [];
  for (const g of page) {
    if (groupPlatforms(g).includes(platform)) return g.group ?? null;
  }
  return null;
}

/**
 * Baseline-Group für (Plattform, Ziel-Runtime): die neueste Group (Liste ist neueste zuerst),
 * die die Plattform enthält UND exakt diese runtimeVersion trägt. Andere Plattformen und
 * andere Runtimes werden nie gewählt — auch wenn sie global neuer sind. Keine → null.
 */
export function selectBaselineGroupId(updateListJson, { platform, runtime }) {
  if (!ALLOWED_PLATFORMS.includes(platform) || typeof runtime !== 'string' || !runtime) return null;
  const page = updateListJson?.currentPage ?? [];
  for (const g of page) {
    if (groupPlatforms(g).includes(platform) && g.runtimeVersion === runtime) return g.group ?? null;
  }
  return null;
}

/**
 * Ziel-Runtime des Releases. Die Bundle-Runtime kommt aus app.json (resolveReleaseRuntime);
 * --runtime darf sie nur bestätigen, nie ersetzen. Nicht bestimmbar oder widersprüchlich
 * → problems (fail closed) — nie die global neueste Runtime raten.
 */
export function resolveTargetRuntime({ runtimeFlag, releaseRuntime }) {
  const problems = [];
  if (!releaseRuntime) problems.push('Release-Runtime nicht bestimmbar (app.json runtimeVersion) — Ziel-Runtime unklar');
  if (runtimeFlag != null && (typeof runtimeFlag !== 'string' || !runtimeFlag.trim())) problems.push('--runtime ohne Wert');
  else if (runtimeFlag != null && releaseRuntime && runtimeFlag.trim() !== releaseRuntime) {
    problems.push(`Runtime-Mismatch: Release ${releaseRuntime}, erwartet ${runtimeFlag.trim()}`);
  }
  return { runtime: problems.length ? null : releaseRuntime, source: runtimeFlag != null ? '--runtime' : 'app.json', problems };
}

/** Plattform-Eintrag einer Group (aus `eas update:view <group> --json`). */
export function parseActiveFromView(viewJson, platform) {
  const list = Array.isArray(viewJson) ? viewJson : [viewJson];
  const u = list.find(x => x?.platform === platform);
  if (!u) return null;
  return {
    group: u.group ?? null, id: u.id ?? null, platform: u.platform,
    gitCommitHash: u.gitCommitHash ?? null, runtimeVersion: u.runtimeVersion ?? null,
    createdAt: u.createdAt ?? null, branch: u.branch ?? null,
    platforms: [...new Set(list.map(x => x?.platform).filter(Boolean))].sort(),
  };
}

/** Hat sich Production (bzw. die native Basis) zwischen zwei frischen EAS-Lesungen geändert? */
export function productionChanged(before, after) {
  if (!before || !after) return true;
  return before.group !== after.group || before.gitCommitHash !== after.gitCommitHash || before.runtimeVersion !== after.runtimeVersion
    || (before.buildId ?? null) !== (after.buildId ?? null);
}

// ── Erste OTA einer Runtime: native Build-Basis ───────────────────────────────

/** Initial-Modus: Schalter und Build-ID nur gemeinsam; vor jeder EAS-Abfrage geprüft. */
export function evaluateInitialRuntimeRequest({ initialRuntimeRelease, buildId }) {
  const problems = [];
  const hasId = typeof buildId === 'string' && buildId.trim() !== '';
  if (initialRuntimeRelease && !hasId) problems.push('--initial-runtime-release verlangt --initial-runtime-build-id <EAS-Build-ID> (native Basis dieser Runtime)');
  if (!initialRuntimeRelease && buildId !== undefined) problems.push('--initial-runtime-build-id nur zusammen mit --initial-runtime-release');
  return problems;
}

/** Relevante Felder aus `eas build:view <id> --json` (Werte normalisiert). */
export function parseNativeBuild(buildJson) {
  if (!buildJson || typeof buildJson !== 'object' || !buildJson.id) return null;
  return {
    id: buildJson.id,
    status: buildJson.status ?? null,
    platform: typeof buildJson.platform === 'string' ? buildJson.platform.toLowerCase() : null,
    runtimeVersion: buildJson.runtime?.version ?? buildJson.runtimeVersion ?? null,
    appVersion: buildJson.appVersion ?? null,
    appBuildVersion: buildJson.appBuildVersion ?? null,
    channel: buildJson.updateChannel?.name ?? buildJson.channel ?? null,
    buildProfile: buildJson.buildProfile ?? null,
    gitCommitHash: buildJson.gitCommitHash ?? null,
    fingerprintHash: buildJson.fingerprint?.hash ?? null,
  };
}

/** Nur nachweisbare Production-Vererbung; Plattform-Overrides bleiben wirksam. */
export function resolveProductionBuildProfile(easJson, name, platform) {
  const profiles = easJson?.build;
  if (!profiles || !ALLOWED_PLATFORMS.includes(platform)) return null;
  const chain = [], seen = new Set();
  while (name != null) {
    if (typeof name !== 'string' || seen.has(name) || chain.length >= 5 || !Object.hasOwn(profiles, name)) return null;
    const profile = profiles[name];
    if (!profile || typeof profile !== 'object' || Array.isArray(profile)) return null;
    seen.add(name);
    chain.unshift(profile);
    name = profile.extends;
  }
  if (!seen.has('production')) return null;
  let merged = {}, platformConfig = {};
  for (const profile of chain) {
    const override = profile[platform];
    if (override != null && (typeof override !== 'object' || Array.isArray(override))) return null;
    merged = { ...merged, ...profile };
    platformConfig = { ...platformConfig, ...override };
  }
  const effective = { ...merged, ...platformConfig };
  if (effective.channel !== PRODUCTION_CHANNEL || effective.environment !== 'production'
    || effective.distribution !== 'store'
    || (effective.developmentClient !== undefined && effective.developmentClient !== false)
    || (effective.simulator !== undefined && effective.simulator !== false)
    || (effective.buildConfiguration && effective.buildConfiguration !== 'Release')
    || effective.config || effective.gradleCommand) return null;
  return effective;
}

const appVersionFrom = (config, platform) => config?.expo?.[platform]?.version ?? config?.expo?.version ?? null;

/** Validierung des nativen Basis-Builds (Initial-Modus). Leere Liste = gültige Basis.
 * Override proof: immutable build config OR fresh exact native fingerprint.
 * Both paths retain all platform/runtime/channel/profile/ancestry guards.
 */
export function evaluateNativeBaseBuild({ build, buildId, platform, runtime, nativeConfig, releaseAppVersion, nativeFingerprint }) {
  if (!build) return [`EAS-Build ${buildId ?? '—'} nicht gefunden/lesbar`];
  const problems = [];
  if (build.id !== buildId) problems.push(`EAS-Build-ID ${build.id} ≠ angefragt ${buildId}`);
  if (build.status !== 'FINISHED') problems.push(`Basis-Build ${build.id}: Status ${build.status ?? '—'} ≠ FINISHED`);
  if (build.platform !== platform) problems.push(`Basis-Build ${build.id}: Plattform ${build.platform ?? '—'} ≠ Ziel ${platform}`);
  if (build.runtimeVersion !== runtime) problems.push(`Basis-Build ${build.id}: Runtime ${build.runtimeVersion ?? '—'} ≠ Ziel-Runtime ${runtime}`);
  const needsConfig = build.appVersion !== runtime || build.buildProfile !== 'production';
  const configMatches = !!nativeConfig && typeof build.appVersion === 'string' && !!build.appVersion.trim()
    && resolveReleaseRuntime(nativeConfig.appJson, platform) === runtime
    && appVersionFrom(nativeConfig.appJson, platform) === build.appVersion
    && releaseAppVersion === build.appVersion;
  const fingerprintMatches = !!nativeFingerprint
    && /^[0-9a-f]{40}$/.test(build.fingerprintHash ?? '')
    && nativeFingerprint.hash === build.fingerprintHash
    && nativeFingerprint.buildId === build.id
    && nativeFingerprint.platform === platform
    && nativeFingerprint.runtime === runtime
    && nativeFingerprint.buildProfile === build.buildProfile
    && !!releaseAppVersion && nativeFingerprint.releaseAppVersion === releaseAppVersion;
  if (build.appVersion !== runtime && !configMatches && !fingerprintMatches) problems.push(`Basis-Build ${build.id}: App-Version ${build.appVersion ?? '—'} passt nicht zur Ziel-Runtime ${runtime} (policy appVersion oder belegter Override)`);
  if (build.channel !== PRODUCTION_CHANNEL) problems.push(`Basis-Build ${build.id}: Channel ${build.channel ?? '—'} ≠ ${PRODUCTION_CHANNEL}`);
  if (needsConfig && !configMatches && !fingerprintMatches) problems.push(`Basis-Build ${build.id}: App-Version/Runtime nicht durch Build-Commit-Konfiguration und Release-App-Version belegt`);
  if (needsConfig && !resolveProductionBuildProfile(nativeConfig?.easJson, build.buildProfile, platform))
    problems.push(`Basis-Build ${build.id}: Profil ${build.buildProfile ?? '—'} ist kein belegtes Production-Store-Profil`);
  if (!/^[0-9a-f]{40}$/.test(build.gitCommitHash ?? '')) problems.push(`Basis-Build ${build.id}: kein gültiger gitCommitHash`);
  return problems;
}

/** Native Basis als Baseline-Objekt (gleiche Form wie eine OTA-Baseline, ohne Group). */
export function nativeBaseline(build) {
  return {
    group: null, id: null, buildId: build.id, source: 'native-build', platform: build.platform,
    gitCommitHash: build.gitCommitHash ?? null, runtimeVersion: build.runtimeVersion ?? null,
    createdAt: null, branch: null, platforms: build.platform ? [build.platform] : [],
  };
}

/** Alle Publish-Guards auf einen Blick. Leere Liste = Publish erlaubt. */
export function evaluatePublishGuards({ platform, active, releaseHead, releaseRuntime, expectedRuntime, isAncestor, dirty, initialRuntimeRelease = false }) {
  const problems = [];
  if (!ALLOWED_PLATFORMS.includes(platform)) problems.push('Plattform nicht explizit ios/android');
  if (!/^[0-9a-f]{40}$/.test(releaseHead ?? '')) problems.push('Release-HEAD unbekannt');
  if (dirty) problems.push('Worktree nicht sauber (uncommittete Änderungen würden ins Bundle gelangen; gitCommitHash wäre falsch)');
  if (!releaseRuntime) problems.push('Release-Runtime nicht bestimmbar (app.json runtimeVersion)');
  if (!active) {
    problems.push(initialRuntimeRelease
      ? `Kein gültiger nativer Basis-Build für die erste OTA von ${platform} / Runtime ${expectedRuntime ?? '—'} (fail closed; nie die OTA einer fremden Runtime/Plattform)`
      : `Kein aktiver Production-Stand für ${platform} / Runtime ${expectedRuntime ?? '—'} in EAS gefunden — keine Baseline (fail closed; erste OTA einer Runtime nur bewusst mit --initial-runtime-release --initial-runtime-build-id <EAS-Build-ID>)`);
  } else {
    if (!active.gitCommitHash) problems.push('Aktiver Production-Stand hat keinen gitCommitHash');
    if (active.platform !== platform) problems.push(`Aktiver Stand gehört zu Plattform ${active.platform}, erwartet ${platform}`);
    // Normal UND initial: die Basis gehört exakt zur Ziel-Runtime (OTA-Group bzw. nativer Build).
    if (expectedRuntime && active.runtimeVersion !== expectedRuntime) {
      problems.push(`Baseline-Runtime ${active.runtimeVersion ?? '—'} ≠ Ziel-Runtime ${expectedRuntime}`);
    }
    // Erste OTA: die Basis ist ausschliesslich der native Build — nie eine OTA-Group.
    if (initialRuntimeRelease && active.source !== 'native-build') {
      problems.push(`--initial-runtime-release unzulässig: Basis ist eine OTA-Group (${active.group ?? '—'}), kein nativer Build der Ziel-Runtime`);
    }
    if (isAncestor === false) {
      problems.push(`Release basiert NICHT auf aktuellem Production: aktiver Production-Commit ${active.gitCommitHash} ist kein Vorfahre von ${releaseHead}. Veröffentlichung würde bestehende Production-Fixes zurücksetzen.`);
    } else if (isAncestor == null) problems.push(`Aktiver Production-Commit ${active.gitCommitHash ?? '—'} ist lokal nicht vorhanden (git fetch?) — Ancestry nicht prüfbar`);
  }
  if (releaseRuntime && expectedRuntime && releaseRuntime !== expectedRuntime) {
    problems.push(`Runtime-Mismatch: Release ${releaseRuntime}, erwartet ${expectedRuntime}`);
  }
  return problems;
}

/**
 * Unübersehbarer Hinweis für die erste OTA einer Runtime (--initial-runtime-release):
 * Ziel und der native Basis-Build derselben Plattform+Runtime, gegen den die Ancestry geprüft wird.
 */
export function formatFirstRuntimeBanner({ platform, targetRuntime, targetCommit, baseline }) {
  const bar = '='.repeat(66);
  return [
    bar,
    'FIRST OTA FOR RUNTIME',
    `Platform: ${platform}`,
    `Target Runtime: ${targetRuntime}`,
    `Target Commit: ${targetCommit}`,
    `No existing production group for ${platform} / runtime ${targetRuntime}.`,
    'Ancestry baseline (native production build of the SAME platform and runtime):',
    `  Build: ${baseline?.buildId ?? '—'}`,
    `  Runtime: ${baseline?.runtimeVersion ?? '—'}`,
    `  Commit: ${baseline?.gitCommitHash ?? '—'}`,
    bar,
  ].join('\n');
}

/**
 * Nachkontrolle nach dem Publish. Leere Liste = verifiziert. `afterForRuntime`: aktive Group
 * für (Plattform, Release-Runtime) frisch aus EAS — muss GENAU die neue Group sein
 * (Production-Zuordnung, auch für die erste OTA einer Runtime).
 */
export function verifyPostPublish({ before, after, platform, releaseHead, releaseRuntime, afterForRuntime, otherBefore, otherAfter }) {
  const problems = [];
  if (!after) return ['Kein aktiver Production-Stand nach dem Publish lesbar'];
  if (before?.group && after.group === before.group) problems.push('Keine neue Update-Group auf production aktiv');
  if (after.platform !== platform) problems.push(`Plattform ${after.platform} ≠ ${platform}`);
  if ((after.platforms ?? []).some(p => p !== platform)) problems.push(`Neue Group enthält weitere Plattformen: ${after.platforms.join(', ')}`);
  if (after.runtimeVersion !== releaseRuntime) problems.push(`Runtime ${after.runtimeVersion} ≠ ${releaseRuntime}`);
  if (after.gitCommitHash !== releaseHead) problems.push(`gitCommitHash ${after.gitCommitHash} ≠ Release-HEAD ${releaseHead}`);
  if (afterForRuntime !== undefined && afterForRuntime?.group !== after.group) {
    problems.push(`Neue Group ${after.group} ist nicht die aktive Production-Group für ${platform} / Runtime ${releaseRuntime} (gefunden: ${afterForRuntime?.group ?? '—'})`);
  }
  if (otherBefore !== undefined && otherAfter !== undefined && (otherBefore?.group ?? null) !== (otherAfter?.group ?? null)) {
    problems.push(`Neueste Group der anderen Plattform hat sich geändert (${otherBefore?.group ?? '—'} → ${otherAfter?.group ?? '—'}) — prüfen`);
  }
  return problems;
}

// ── Gemeinsamer Release-Lock (git-common-dir, atomar per mkdir) ───────────────

export function lockPathFor(gitCommonDir) {
  return join(gitCommonDir, LOCK_DIR_NAME);
}

export function isPidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try { process.kill(pid, 0); return true; } catch (e) { return e?.code === 'EPERM'; }
}

export function readLockMeta(lockPath) {
  try { return JSON.parse(readFileSync(join(lockPath, 'owner.json'), 'utf8')); } catch { return null; }
}

/**
 * Zustand eines vorhandenen Locks: 'free' | 'held' (Halter lebt oder nicht prüfbar) |
 * 'stale' (gleicher Rechner, Halter-PID nachweislich beendet). Unklare Fälle gelten als 'held'.
 */
export function inspectLock(lockPath, { host = hostname(), alive = isPidAlive } = {}) {
  if (!existsSync(lockPath)) return { state: 'free', meta: null };
  const meta = readLockMeta(lockPath);
  if (meta && meta.host === host && Number.isInteger(meta.pid) && !alive(meta.pid)) return { state: 'stale', meta };
  return { state: 'held', meta };
}

/** Atomarer Erwerb: mkdir schlägt fehl, wenn der Lock existiert (EEXIST). */
export function acquireReleaseLock(lockPath, meta) {
  try {
    mkdirSync(lockPath);
  } catch (e) {
    if (e?.code === 'EEXIST') return { ok: false, ...inspectLock(lockPath) };
    throw e;
  }
  try { writeFileSync(join(lockPath, 'owner.json'), JSON.stringify(meta, null, 2)); } catch { /* Lock gehalten, Metadaten best-effort */ }
  let released = false;
  return {
    ok: true,
    release() {
      if (released) return;
      released = true;
      // Nur den EIGENEN Lock entfernen (Schutz, falls jemand ihn manuell ersetzt hat).
      const current = readLockMeta(lockPath);
      if (!current || (current.pid === meta.pid && current.startedAt === meta.startedAt)) {
        try { rmSync(lockPath, { recursive: true, force: true }); } catch { /* best-effort */ }
      }
    },
  };
}

function describeLock(meta) {
  if (!meta) return '(keine lesbaren Metadaten)';
  return `PID ${meta.pid} auf ${meta.host} · seit ${meta.startedAt} · Worktree ${meta.worktree} · Branch ${meta.branch} · HEAD ${meta.head}`;
}

// ── I/O ───────────────────────────────────────────────────────────────────────

function argValue(args, flag) {
  const i = args.indexOf(flag);
  return i >= 0 ? args[i + 1] : undefined;
}

function argValues(args, flag) {
  return args.flatMap((a, i) => (a === flag ? [args[i + 1]] : []));
}

function sh(cmd, args) {
  return execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
}

function gitCommonDir() {
  const out = sh('git', ['rev-parse', '--path-format=absolute', '--git-common-dir']).trim();
  return isAbsolute(out) ? out : resolve(process.cwd(), out);
}

function gitIsAncestor(ancestor, head) {
  try { sh('git', ['cat-file', '-e', `${ancestor}^{commit}`]); } catch { return null; }   // lokal unbekannt
  try { sh('git', ['merge-base', '--is-ancestor', ancestor, head]); return true; } catch { return false; }
}

function viewActive(group, platform) {
  const view = parseJsonOutput(sh('eas', ['update:view', group, '--json']));
  return parseActiveFromView(view, platform);
}

/**
 * Frisch aus EAS: aktiver Production-Stand für GENAU (Plattform, Runtime) — nie aus
 * Doku/Erinnerung, nie die global neueste Group. EAS filtert serverseitig (--platform,
 * --runtime-version, damit ältere Runtimes nicht aus der 50er-Seite fallen); zusätzlich
 * wird clientseitig gefiltert und der Plattform-Eintrag der Group nachgeprüft.
 */
function readActiveProduction(platform, runtime) {
  const list = parseJsonOutput(sh('eas', ['update:list', '--branch', PRODUCTION_BRANCH, '--platform', platform, '--runtime-version', runtime, '--limit', '50', '--json', '--non-interactive']));
  // Fail closed: liefert EAS Zeilen ausserhalb des Filters, ist der Serverfilter unwirksam —
  // eine ältere passende Group könnte aus der 50er-Seite gefallen sein (fälschlich „keine OTA“).
  for (const g of list?.currentPage ?? []) {
    if (!groupPlatforms(g).includes(platform) || g.runtimeVersion !== runtime) {
      throw new Error(`EAS-Filter nicht wirksam (Zeile ${g.group ?? '—'}: ${g.platforms ?? '—'} / ${g.runtimeVersion ?? '—'})`);
    }
  }
  const group = selectBaselineGroupId(list, { platform, runtime });
  if (!group) return null;
  const active = viewActive(group, platform);
  return active && active.platform === platform && active.runtimeVersion === runtime ? active : null;
}

/** Neueste Production-Group der Plattform (beliebige Runtime) — nur Nachkontrolle / andere Plattform. */
function readNewestPlatformProduction(platform) {
  const list = parseJsonOutput(sh('eas', ['update:list', '--branch', PRODUCTION_BRANCH, '--platform', platform, '--limit', '50', '--json', '--non-interactive']));
  const group = pickActiveGroupId(list, platform);
  return group ? viewActive(group, platform) : null;
}

/** Frisch aus EAS: nativer Build (read-only). Unbekannt/nicht lesbar → null (fail closed). */
function readNativeBuild(buildId) {
  try { return parseNativeBuild(parseJsonOutput(sh('eas', ['build:view', buildId, '--json']))); }
  catch { return null; }
}

function readNativeBuildConfig(commit) {
  if (!/^[0-9a-f]{40}$/.test(commit ?? '')) return null;
  try {
    // Dynamische Konfiguration kann app.json verändern; ohne Auswertung kein Beleg.
    const files = sh('git', ['ls-tree', '--name-only', commit]).split('\n');
    if (files.some(f => /^app\.config\.(js|ts|mjs|cjs)$/.test(f))) return null;
    return {
      appJson: JSON.parse(sh('git', ['show', `${commit}:app.json`])),
      easJson: JSON.parse(sh('git', ['show', `${commit}:eas.json`])),
    };
  } catch { return null; }
}

/**
 * Baseline für den Release. Normal: OTA-Group genau (Plattform, Runtime).
 * Initial: nur zulässig, solange für (Plattform, Runtime) KEINE Group existiert — dann der
 * validierte native Basis-Build dieser Runtime. Nie die OTA einer fremden Runtime/Plattform.
 */
function readBaseline(platform, runtime, initial, buildId) {
  const own = readActiveProduction(platform, runtime);
  if (!initial) return { active: own, ownOta: own, problems: [] };
  if (own) {
    return { active: null, ownOta: own, problems: [`--initial-runtime-release unzulässig: für ${platform} / Runtime ${runtime} existiert bereits Production-Group ${own.group} — normalen Release ohne Initial-Flags verwenden`] };
  }
  const build = readNativeBuild(buildId);
  const needsConfig = build && (build.appVersion !== runtime || build.buildProfile !== 'production');
  const nativeConfig = needsConfig ? readNativeBuildConfig(build.gitCommitHash) : undefined;
  const releaseAppVersion = needsConfig && existsSync('app.json')
    ? appVersionFrom(JSON.parse(readFileSync('app.json', 'utf8')), platform) : undefined;
  const input = { build, buildId, platform, runtime, nativeConfig, releaseAppVersion };
  const nativeFingerprint = evaluateNativeBaseBuild(input).length
    ? readLocalNativeFingerprint(build, platform, runtime, releaseAppVersion) : null;
  if (nativeFingerprint) console.log(`Native Fingerprint (fresh build/profile comparison): PASS ${nativeFingerprint.hash}`);
  const problems = evaluateNativeBaseBuild({ ...input, nativeFingerprint });
  return { active: build?.gitCommitHash ? nativeBaseline(build) : null, ownOta: null, problems };
}

/** Fresh native contract proof, never a user-supplied hash or relaxed version check.
 * EAS computes this from the current dependency tree/config under the exact
 * production store build profile. The second initial-baseline read reruns it.
 * Capture stdout only: fingerprints include source/env contents, never log them.
 */
export function readLocalNativeFingerprint(build, platform, runtime, releaseAppVersion) {
  try {
    if (!build || build.status !== 'FINISHED' || build.platform !== platform
      || build.channel !== PRODUCTION_CHANNEL || build.runtimeVersion !== runtime
      || !/^[0-9a-f]{40}$/.test(build.fingerprintHash ?? '')
      || !/^[0-9a-f]{40}$/.test(build.gitCommitHash ?? '') || !releaseAppVersion) return null;
    const appJson = JSON.parse(readFileSync('app.json', 'utf8'));
    const easJson = JSON.parse(readFileSync('eas.json', 'utf8'));
    if (resolveReleaseRuntime(appJson, platform) !== runtime
      || appVersionFrom(appJson, platform) !== releaseAppVersion
      || !resolveProductionBuildProfile(easJson, build.buildProfile, platform)) return null;
    const local = parseJsonOutput(execFileSync('eas', ['fingerprint:generate', '--platform', platform,
      '--build-profile', build.buildProfile, '--json', '--non-interactive'],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 16 * 1024 * 1024, timeout: 180000 }));
    if (!/^[0-9a-f]{40}$/.test(local.hash ?? '') || local.hash !== build.fingerprintHash) return null;
    return { hash: local.hash, buildId: build.id, platform, runtime,
      releaseAppVersion, buildProfile: build.buildProfile };
  } catch { return null; }
}

function readChannel() {
  return checkChannelMapping(parseJsonOutput(sh('eas', ['channel:view', PRODUCTION_CHANNEL, '--json', '--non-interactive'])));
}

function printActive(label, a) {
  if (!a) { console.log(`${label}: — (kein Stand gefunden)`); return; }
  if (a.source === 'native-build') { console.log(`${label}: NATIVER BUILD ${a.buildId} · ${a.platform} · gitCommitHash ${a.gitCommitHash} · Runtime ${a.runtimeVersion}`); return; }
  console.log(`${label}: Group ${a.group} · ${a.platform} Update ${a.id} · gitCommitHash ${a.gitCommitHash} · Runtime ${a.runtimeVersion} · ${a.createdAt}`);
}

function main() {
  const args = process.argv.slice(2);
  const confirmed = args.includes('--confirm');
  const dryRun = args.includes('--dry-run');
  const clearStale = args.includes('--clear-stale-lock');
  const message = argValue(args, '--message') ?? '';
  const platform = argValue(args, '--platform');
  const runtimeFlag = argValue(args, '--runtime');
  const initialRuntimeRelease = args.includes('--initial-runtime-release');
  const initialBuildId = argValue(args, '--initial-runtime-build-id');
  const platforms = argValues(args, '--platform');
  // Nur für Tests/Dry-Run: Env-Liste aus Datei statt aus EAS. Nie zusammen mit einer echten Veröffentlichung.
  const envListFile = argValue(args, '--env-list-file');

  if (clearStale) {
    // Konservativ: nur ein Lock dieses Rechners, dessen Halter-PID nachweislich beendet ist.
    const lockPath = lockPathFor(gitCommonDir());
    const st = inspectLock(lockPath);
    if (st.state === 'free') { console.log(`Kein Release-Lock vorhanden (${lockPath}).`); process.exit(0); }
    if (st.state !== 'stale') {
      console.log(`❌ Lock wird NICHT entfernt — Halter lebt oder ist nicht prüfbar: ${describeLock(st.meta)}`);
      process.exit(1);
    }
    rmSync(lockPath, { recursive: true, force: true });
    console.log(`Stale Release-Lock entfernt (${describeLock(st.meta)}). Release bitte neu starten.`);
    process.exit(0);
  }

  console.log('\n⚠️  PRODUCTION EAS UPDATE (Channel: production, Environment: production)\n');

  const pkg = existsSync('package.json') ? JSON.parse(readFileSync('package.json', 'utf8')) : {};
  const hasUpdates = !!(pkg.dependencies?.['expo-updates'] || pkg.devDependencies?.['expo-updates']);
  if (!hasUpdates) {
    console.log('❌ expo-updates ist NICHT installiert. OTA-Updates sind aktuell nicht möglich. Abbruch.');
    process.exit(1);
  }

  if (!message.trim()) { console.log('❌ --message fehlt oder ist leer. Kein Update veröffentlicht.'); process.exit(1); }
  if (!ALLOWED_PLATFORMS.includes(platform)) {
    console.log(`❌ --platform muss explizit "ios" oder "android" sein (war: ${platform ?? '—'}). Nie beide Plattformen unbeabsichtigt. Kein Update veröffentlicht.`);
    process.exit(1);
  }
  if (envListFile && !dryRun) { console.log('❌ --env-list-file ist nur mit --dry-run erlaubt. Kein Update veröffentlicht.'); process.exit(1); }
  if (!confirmed && !dryRun) {
    if (args.includes('--initial-runtime-release')) {
      // Erste OTA einer Runtime: nie durch bloßes Setzen des Schalters — nur mit --confirm.
      console.log('❌ STOP: --initial-runtime-release ohne --confirm. Kein Update veröffentlicht.');
      console.log('Vorab prüfen:  … --initial-runtime-release --dry-run   ·   Veröffentlichen nur mit:  … --initial-runtime-release --confirm');
      process.exit(1);
    }
    console.log('Kein Update veröffentlicht.');
    console.log('Bewusst bestätigen mit:  node scripts/update-production.mjs --platform ios --confirm --message "…"');
    process.exit(0);
  }
  if (platforms.length !== 1) {
    console.log(`❌ --platform genau EINMAL angeben (war: ${platforms.join(', ')}). Nie beide Plattformen in einem Lauf. Kein Update veröffentlicht.`);
    process.exit(1);
  }
  const initialProblems = evaluateInitialRuntimeRequest({ initialRuntimeRelease, buildId: initialBuildId });
  if (initialProblems.length) {
    for (const p of initialProblems) console.log(`❌ ${p}`);
    console.log('Kein Update veröffentlicht.');
    process.exit(1);
  }
  // Erste OTA einer neuen Runtime: alle früheren Production-OTAs (alle Runtimes)
  // müssen im Release-HEAD enthalten oder begründet ausgenommen sein (Build-59-Lehre).
  if (initialRuntimeRelease) {
    console.log('\n🔎 OTA-Abdeckung: frühere Production-OTAs im Release-HEAD?');
    const coverage = checkOtaCoverage(['--live', '--platform', platforms[0]], process.cwd());
    if (coverage !== 0) {
      console.log('❌ STOP: OTA-Abdeckung nicht bestätigt (siehe oben). Kein Update veröffentlicht.');
      process.exit(1);
    }
  }

  // 1. Release-Commit sichtbar machen (der Agent prüft, dass es der gewünschte ist).
  let head = '(unbekannt)', dirty = '', branch = '';
  try {
    head = sh('git', ['rev-parse', 'HEAD']).trim();
    dirty = sh('git', ['status', '--short']).trim();
    branch = sh('git', ['branch', '--show-current']).trim();
  } catch { /* best-effort */ }
  console.log(`git HEAD: ${head}`);
  console.log(`git status --short: ${dirty ? '\n' + dirty : '(sauber)'}`);

  const qualityFiles = argValues(args, '--quality-evidence');
  const qualityInput = () => ({
    receiptPath: qualityFiles.length === 1 ? qualityFiles[0] : undefined,
    head: sh('git', ['rev-parse', 'HEAD']).trim(),
    tree: sh('git', ['rev-parse', 'HEAD^{tree}']).trim(),
    platform,
    runtime: resolveReleaseRuntime(JSON.parse(readFileSync('app.json', 'utf8')), platform),
    repositoryRoot: sh('git', ['rev-parse', '--show-toplevel']).trim(),
  });

  // 2. Staging-Leak-Guard (lokale Env-Quellen).
  if (!assertProductionSupabase()) {
    console.log('Abbruch: Production-Guard fehlgeschlagen. Kein Update veröffentlicht.');
    process.exit(1);
  }

  // 3. Die EAS-Environment `production` muss die Pflichtvariablen enthalten (nur Namen prüfen/ausgeben).
  let listing;
  try {
    listing = envListFile ? readFileSync(envListFile, 'utf8') : sh('eas', ['env:list', 'production', '--format', 'short']);
  } catch {
    console.log('❌ EAS-Environment `production` konnte nicht gelesen werden (eas login / Netz?). Kein Update veröffentlicht.');
    process.exit(1);
  }
  const envCheck = checkProductionEnv(listing);
  console.log(`EAS-Environment production — vorhanden: ${envCheck.present.join(', ') || '—'}`);
  for (const w of envCheck.warnings) console.log(`⚠️  ${w}`);
  if (!envCheck.ok) {
    if (envCheck.missing.length) console.log(`❌ Fehlend: ${envCheck.missing.join(', ')}`);
    for (const p of envCheck.problems) console.log(`❌ ${p}`);
    console.log('Abbruch: Ohne vollständige Production-Environment darf keine OTA veröffentlicht werden.');
    process.exit(1);
  }
  // Sentry-Sourcemaps nach dem Publish: nur vorbereiten und melden, nie Abbruchgrund.
  let sourcemapPlan, sentryProject = null;
  try {
    sentryProject = existsSync('eas.json') ? sentryProjectFromEasJson(JSON.parse(readFileSync('eas.json', 'utf8'))) : null;
    sourcemapPlan = planSourcemapUpload({
      tokenSource: sentryTokenSource({ localToken: process.env.SENTRY_AUTH_TOKEN, envListing: listing }),
      sentryProject,
      hasUploadScript: existsSync(SENTRY_UPLOAD_SCRIPT),
    });
  } catch {
    sourcemapPlan = { upload: false, via: 'none', warnings: ['Vorbereitung nicht lesbar'] };
  }
  if (sourcemapPlan.upload) console.log(`Sentry-Sourcemaps nach dem Publish: bereit (Token ${sourcemapPlan.via === 'local' ? 'lokal' : 'aus EAS production'})`);
  else for (const w of sourcemapPlan.warnings) console.log(`⚠️  Sentry-Sourcemaps nach dem Publish: ${w} — Publish läuft trotzdem, ohne Upload`);

  // 4. Gemeinsamer Release-Lock (alle Worktrees dieses Repos). Dry-Run prüft nur die Verfügbarkeit.
  let lockPath;
  try { lockPath = lockPathFor(gitCommonDir()); } catch {
    console.log('❌ git-common-dir nicht bestimmbar — kein Release-Lock möglich. Kein Update veröffentlicht.');
    process.exit(1);
  }
  if (dryRun) {
    const st = inspectLock(lockPath);
    console.log(`Release-Lock (${lockPath}): ${st.state === 'free' ? 'frei' : st.state === 'stale' ? `STALE — ${describeLock(st.meta)}` : `GESPERRT — ${describeLock(st.meta)}`}`);
    if (st.state !== 'free') { console.log('Publish würde VERWEIGERT (Lock). --dry-run: nichts veröffentlicht.'); process.exit(1); }
  } else {
    const startedAt = new Date().toISOString();
    const meta = { pid: process.pid, host: hostname(), startedAt, worktree: process.cwd(), branch, head, platform };
    const got = acquireReleaseLock(lockPath, meta);
    if (!got.ok) {
      console.log(`❌ HARD STOP: Release-Lock ist ${got.state === 'stale' ? 'STALE' : 'belegt'} — ${describeLock(got.meta)}`);
      if (got.state === 'stale') console.log('   Der Halter-Prozess ist beendet. Erst prüfen, dann bewusst: node scripts/update-production.mjs --clear-stale-lock');
      else console.log('   Eine andere Production-OTA-Session läuft. Warten, bis sie beendet ist.');
      console.log('Kein Update veröffentlicht.');
      process.exit(1);
    }
    // Lock bei JEDEM Ende freigeben: normales Ende, Fehler (process.exit), Abbruchsignal.
    process.on('exit', () => got.release());
    for (const [sig, code] of [['SIGINT', 130], ['SIGTERM', 143], ['SIGHUP', 129]]) {
      process.on(sig, () => { got.release(); process.exit(code); });
    }
    console.log(`Release-Lock erworben: ${lockPath}`);
  }

  // 5. Ziel-Runtime (fail closed) + EAS = Source of Truth: frischer Live-Stand nach Lock-Erwerb,
  //    runtime-genau für (Plattform, Ziel-Runtime).
  const releaseRuntime = resolveReleaseRuntime(existsSync('app.json') ? JSON.parse(readFileSync('app.json', 'utf8')) : null, platform);
  const target = resolveTargetRuntime({ runtimeFlag, releaseRuntime });
  if (!target.runtime) {
    for (const p of target.problems) console.log(`❌ ${p}`);
    console.log(dryRun ? 'Publish würde VERWEIGERT. --dry-run: nichts veröffentlicht.' : 'HARD STOP. Kein Update veröffentlicht.');
    process.exit(1);
  }
  const otherPlatform = ALLOWED_PLATFORMS.find(p => p !== platform);
  let channel, baseline, otherBefore;
  try {
    channel = readChannel();
    baseline = readBaseline(platform, target.runtime, initialRuntimeRelease, initialBuildId);
    otherBefore = readNewestPlatformProduction(otherPlatform);
  } catch (e) {
    console.log(`❌ Aktiver Production-Stand konnte nicht aus EAS gelesen werden (eas login / Netz? ${e?.message ?? ''}). Kein Update veröffentlicht.`);
    process.exit(1);
  }
  const active = baseline.active;
  console.log(`Ziel: ${platform} · Runtime ${target.runtime} (${target.source})${initialRuntimeRelease ? ` · ERSTE OTA dieser Runtime (--initial-runtime-release, Basis-Build ${initialBuildId})` : ''}`);
  console.log(initialRuntimeRelease
    ? `Baseline-Auswahl: nativer Production-Build ${initialBuildId} (Plattform ${platform}, Runtime ${target.runtime}) — keine OTA einer anderen Runtime`
    : `Baseline-Auswahl: neueste Production-Group mit Plattform ${platform} UND Runtime ${target.runtime}`);
  if (initialRuntimeRelease) printActive(`Bestehende Production-OTA für ${platform} / ${target.runtime} (EAS, frisch)`, baseline.ownOta);
  printActive('ACTIVE PRODUCTION (EAS, frisch)', active);
  printActive(`Andere Plattform (${otherPlatform}), neueste Group — bleibt unberührt`, otherBefore);
  if (initialRuntimeRelease && active && !baseline.problems.length) {
    console.log(`\n${formatFirstRuntimeBanner({ platform, targetRuntime: target.runtime, targetCommit: head, baseline: active })}\n`);
  }
  const expectedRuntime = target.runtime;
  const isAncestor = active?.gitCommitHash ? gitIsAncestor(active.gitCommitHash, head) : null;
  const problems = [
    ...channel.problems,
    ...baseline.problems,
    ...evaluatePublishGuards({ platform, active, releaseHead: head, releaseRuntime, expectedRuntime, isAncestor, dirty: !!dirty, initialRuntimeRelease }),
  ];
  console.log(`RELEASE HEAD: ${head}`);
  console.log(`Ancestry (${active?.source === 'native-build' ? 'nativer Basis-Build-Commit' : 'aktiver Production-Commit'} ⊆ Release-HEAD): ${isAncestor === true ? 'PASS' : isAncestor === false ? 'FAIL' : 'NICHT PRÜFBAR'}`);
  console.log(`Runtime: Release ${releaseRuntime ?? '—'} · erwartet ${expectedRuntime ?? '—'} (${target.source})`);
  console.log(`Platform: ${platform} only · Channel/Branch: ${PRODUCTION_CHANNEL}/${PRODUCTION_BRANCH} · Environment: production`);

  const easArgs = buildProductionUpdateArgs({ platform, message });
  // EINE Argumentliste für Anzeige, Dry-Run und echte Ausführung — keine getrennte Darstellung.
  console.log(`\nCommand: eas ${easArgs.map(a => (/\s/.test(a) ? JSON.stringify(a) : a)).join(' ')}`);
  console.log(`argv: ${JSON.stringify(easArgs)}\n`);

  if (problems.length) {
    for (const p of problems) console.log(`❌ ${p}`);
    console.log(dryRun ? 'Publish würde VERWEIGERT. --dry-run: nichts veröffentlicht.' : 'HARD STOP. Kein Update veröffentlicht. (Kein Auto-Rebase/-Merge — bewusst integrieren.)');
    process.exit(1);
  }
  let quality;
  try { quality = validateQualityEvidence(qualityInput()); }
  catch { quality = { ok: false, problems: ['Quality-Quellenbindung nicht bestimmbar.'] }; }
  if (!quality.ok) {
    for (const problem of quality.problems) console.log(`❌ ${problem}`);
    console.log('STOP: Keine vollständigen Quality-/Reviewbelege am exakten Release-Commit.');
    process.exit(1);
  }
  if (dryRun) { console.log('Publish würde ERLAUBT.'); console.log('--dry-run: nichts veröffentlicht.'); process.exit(0); }

  // 6. Zweiter EAS-Check DIREKT vor dem Publish — Production darf sich nicht verändert haben.
  //    Initial-Fall: inzwischen eine Group für Plattform+Runtime → STOP (nie auf eine OTA-Basis
  //    umschalten); sonst denselben nativen Basis-Build und die Ancestry erneut validieren.
  let recheck;
  try {
    const rb = readBaseline(platform, target.runtime, initialRuntimeRelease, initialBuildId);
    const ok = rb.problems.length === 0 && !!rb.active?.gitCommitHash && gitIsAncestor(rb.active.gitCommitHash, head) === true;
    recheck = ok ? rb.active : (rb.ownOta ?? null);
  } catch { recheck = null; }
  if (productionChanged(active, recheck)) {
    console.log(`❌ HARD STOP: ${PRODUCTION_CHANGED_MESSAGE}`);
    printActive('   vorher', active);
    printActive('   jetzt ', recheck);
    console.log('Kein Update veröffentlicht.');
    process.exit(1);
  }
  console.log('Zweiter EAS-Check: Production unverändert.');

  // Rebind source AND evidence after the live preflight, before bundle export.
  try {
    if (sh('git', ['rev-parse', 'HEAD']).trim() !== head || sh('git', ['status', '--short']).trim()
      || !validateQualityEvidence(qualityInput()).ok) throw new Error();
  } catch {
    console.log('STOP: Quelle oder Quality-Belege haben sich während der Vorbereitung verändert.');
    process.exit(1);
  }

  console.log(`Bestätigt. Veröffentliche Production-Update (${platform}): "${message}"`);
  // Release-Commit als NICHT geheimer Build-Metadatenwert ins OTA-Bundle (nur Anzeige in der Fährten-Diagnose).
  const publishStartedAtMs = Date.now();
  try {
    execFileSync('eas', easArgs, { stdio: 'inherit', env: buildPublishEnv(process.env, head) });
  } catch {
    console.log('❌ `eas update` ist fehlgeschlagen. Kein automatischer Neuversuch.');
    process.exit(1);
  }

  // Sourcemaps zu Sentry (nur nach erfolgreichem Publish; wirft nie, ändert den Exit-Code nicht).
  uploadSourcemapsAfterPublish({ platform, plan: sourcemapPlan, sentryProject, publishStartedAtMs });

  // 7. Nachkontrolle: frisch aus EAS. Bei Abweichung Fehler — KEIN automatischer Rollback, KEINE zweite OTA.
  let after = null;
  // Bewusst die neueste Group der PLATTFORM (jede Runtime): genau das, was eben veröffentlicht
  // wurde — so fällt auch eine falsche Runtime der neuen Group explizit auf.
  let afterForRuntime = null;
  try { after = readNewestPlatformProduction(platform); } catch { /* unten als Fehler gemeldet */ }
  try { afterForRuntime = readActiveProduction(platform, target.runtime); } catch { /* unten als Fehler gemeldet */ }
  let otherAfter = null;
  try { otherAfter = readNewestPlatformProduction(otherPlatform); } catch { otherAfter = { group: '(nicht lesbar)' }; }
  console.log('\n── Verifikation ──');
  console.log(`Channel: ${PRODUCTION_CHANNEL}   Branch: ${PRODUCTION_BRANCH}   Environment: production`);
  if (after) {
    console.log(`Platform: ${after.platform}   Runtime: ${after.runtimeVersion}`);
    console.log(`Update Group ID: ${after.group}   Platform Update ID: ${after.id}`);
    console.log(`gitCommitHash: ${after.gitCommitHash}   Message: ${message}`);
  }
  const post = verifyPostPublish({ before: active, after, platform, releaseHead: head, releaseRuntime, afterForRuntime, otherBefore, otherAfter });
  if (post.length) {
    for (const p of post) console.log(`❌ POST-PUBLISH: ${p}`);
    console.log('❌ Nachkontrolle FEHLGESCHLAGEN. Kein automatischer Rollback und keine zweite OTA — Rollback ist eine bewusste Freigabeentscheidung.');
    process.exit(2);
  }
  console.log(`✅ Nachkontrolle: neue Group live, Plattform/Runtime/gitCommitHash exakt; ${otherPlatform} unverändert.`);
}

if (import.meta.url === `file://${process.argv[1]}`) main();
