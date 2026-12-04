#!/usr/bin/env node
// ANYVO Ablauf-Prüfung: alle Maestro-Abläufe nacheinander auf iOS und Android, danach
// ein Bericht auf Deutsch (was geht, was kaputt ist, bei welchem Schritt, Bildschirmfoto).
// Läuft nur lokal auf dem Mac gegen Staging (Voraussetzungen: docs/agent/MAESTRO.md).
// Keine Kosten, kein Build, keine OTA, keine Cloud.
//
//   npm run test:ablaeufe                      # iOS, dann Android
//   npm run test:ablaeufe -- --platform ios    # nur eine Plattform
//   npm run test:ablaeufe -- --include-tags smoke
//
// Ergebnis: .maestro/.output/bericht/bericht.md (lesbar) und bericht.json (für
// `npm run release:check`). Exit 0 = alle Abläufe auf allen Plattformen grün.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const REPORT_DIR = join('.maestro', '.output', 'bericht');
export const REPORT_JSON = 'bericht.json';
export const PLATFORMS = ['ios', 'android'];
const PLATFORM_LABEL = { ios: 'iOS', android: 'Android' };

const decode = (s) => s
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
  .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n))).replace(/&amp;/g, '&');

/** Liest Maestros JUnit-Ausgabe. Gibt je Ablauf Name, Ergebnis, Fehlertext und Dauer zurück. */
export function parseJunit(xml) {
  const flows = [];
  const re = /<testcase\b([^>]*?)(\/>|>([\s\S]*?)<\/testcase>)/g;
  let m;
  while ((m = re.exec(String(xml)))) {
    const attrs = Object.fromEntries([...m[1].matchAll(/([\w:-]+)="([^"]*)"/g)].map(a => [a[1], decode(a[2])]));
    const body = m[3] ?? '';
    const failure = body.match(/<(failure|error)\b([^>]*)>([\s\S]*?)<\/\1>|<(failure|error)\b([^>]*)\/>/);
    let message = null;
    if (failure) {
      const inner = failure[3] ? decode(failure[3].replace(/<!\[CDATA\[|\]\]>/g, '')).trim() : '';
      const attrMsg = (failure[2] ?? failure[5] ?? '').match(/message="([^"]*)"/)?.[1];
      message = inner || (attrMsg ? decode(attrMsg) : 'Fehlgeschlagen');
    }
    const status = (attrs.status ?? '').toUpperCase();
    const ok = !failure && status !== 'ERROR' && status !== 'FAILURE';
    flows.push({
      name: attrs.name ?? attrs.id ?? '(ohne Namen)',
      ok,
      message: ok ? null : (message ?? 'Fehlgeschlagen'),
      seconds: attrs.time ? Math.round(Number(attrs.time)) : null,
    });
  }
  return flows;
}

/** Zusammenfassung einer Plattform. exitCode ≠ 0 ohne Abläufe = Werkzeug-/Gerätefehler. */
export function summarizePlatform({ flows, exitCode, toolError = null }) {
  const passed = flows.filter(f => f.ok).length;
  const failed = flows.length - passed;
  const ok = exitCode === 0 && flows.length > 0 && failed === 0;
  return { ok, passed, failed, total: flows.length, exitCode, toolError: ok ? null : toolError, flows };
}

const minutes = (s) => (s == null ? '' : s < 60 ? `${s} s` : `${Math.round(s / 60)} min`);

/** Baut den lesbaren Bericht (Markdown). */
export function buildMarkdown(report) {
  const lines = [];
  const allOk = report.ok;
  lines.push(`# ANYVO Ablauf-Prüfung: ${allOk ? 'alles in Ordnung ✅' : 'Fehler gefunden ❌'}`);
  lines.push('');
  lines.push(`- Stand: \`${report.commit.slice(0, 12)}\`${report.dirty ? ' (mit ungesicherten Änderungen)' : ''}`);
  lines.push(`- Geprüft: ${report.finishedAt.replace('T', ' ').slice(0, 16)} UTC`);
  lines.push('- Umgebung: Staging, Simulator/Emulator (kein echtes Gerät)');
  lines.push('');
  for (const [platform, r] of Object.entries(report.platforms)) {
    const label = PLATFORM_LABEL[platform] ?? platform;
    if (r.total === 0) {
      lines.push(`## ${label}: nicht gelaufen ⚠️`);
      lines.push('');
      lines.push(r.toolError ?? `Maestro hat keine Abläufe gemeldet (Exit ${r.exitCode}). Gerät, App und Metro prüfen.`);
      lines.push('');
      continue;
    }
    lines.push(`## ${label}: ${r.passed} von ${r.total} Abläufen in Ordnung ${r.ok ? '✅' : '❌'}`);
    lines.push('');
    const broken = r.flows.filter(f => !f.ok);
    if (broken.length) {
      lines.push('**Kaputt:**');
      lines.push('');
      for (const f of broken) {
        lines.push(`- **${f.name}**: ${f.message.split('\n')[0]}`);
        if (f.screenshot) lines.push(`  - Bildschirmfoto: \`${f.screenshot}\``);
      }
      lines.push('');
    }
    lines.push('| Ablauf | Ergebnis | Dauer |');
    lines.push('|---|---|---|');
    for (const f of r.flows) lines.push(`| ${f.name} | ${f.ok ? '✅' : '❌'} | ${minutes(f.seconds)} |`);
    lines.push('');
  }
  lines.push('Nicht abgedeckt: GPS-Aufnahme von Fährten, Abo-Kauf, Kamera, Mitteilungen, Offline. Dafür braucht es weiter das echte Handy.');
  lines.push('');
  return lines.join('\n');
}

/**
 * Bewertet einen Bericht für die Release-Prüfung. Nicht blockierend: gibt Status
 * und einen Satz zurück. maxAgeHours: wie alt ein Bericht höchstens sein darf.
 */
export function reportStatus(report, { commit, platform, now = Date.now(), maxAgeHours = 48 }) {
  if (!report) return { status: 'missing', text: 'kein Bericht gefunden (npm run test:ablaeufe)' };
  const r = report.platforms?.[platform];
  if (!r) return { status: 'missing', text: `Bericht enthält ${platform} nicht` };
  if (report.commit !== commit) return { status: 'other-commit', text: `Bericht gehört zu ${String(report.commit).slice(0, 8)}, geprüft wird ${commit.slice(0, 8)}` };
  if (report.dirty) return { status: 'dirty', text: 'Bericht stammt aus einem Stand mit ungesicherten Änderungen' };
  const ageH = (now - Date.parse(report.finishedAt)) / 3_600_000;
  if (!(ageH <= maxAgeHours)) return { status: 'stale', text: `Bericht ist ${Math.round(ageH)} h alt (höchstens ${maxAgeHours} h)` };
  if (!r.ok) return { status: 'fail', text: `${r.failed} von ${r.total} Abläufen kaputt${r.total === 0 ? ' (nicht gelaufen)' : ''}` };
  return { status: 'pass', text: `${r.passed} von ${r.total} Abläufen in Ordnung` };
}

export function readReport(repo = ROOT) {
  const p = join(repo, REPORT_DIR, REPORT_JSON);
  if (!existsSync(p)) return null;
  try { return JSON.parse(readFileSync(p, 'utf8')); } catch { return null; }
}

/** Neuestes Fehler-Bildschirmfoto eines Ablaufs aus diesem Lauf (Maestro: «…(Ablaufname).png»). */
function findScreenshot(dir, flowName, since) {
  if (!existsSync(dir)) return null;
  const hits = readdirSync(dir)
    .filter(f => f.endsWith('.png') && f.includes(`(${flowName})`))
    .map(f => ({ f, t: statSync(join(dir, f)).mtimeMs }))
    .filter(x => x.t >= since)
    .sort((a, b) => b.t - a.t);
  return hits[0] ? relative(ROOT, join(dir, hits[0].f)) : null;
}

function runPlatform(platform, passThrough) {
  const outDir = join(ROOT, '.maestro', '.output', platform);
  const junit = join(ROOT, REPORT_DIR, `junit-${platform}.xml`);
  const started = Date.now();
  console.log(`\n=== ${PLATFORM_LABEL[platform]} ===`);
  const r = spawnSync(process.execPath, [
    join(ROOT, 'scripts', 'e2e-maestro.mjs'), '--platform', platform,
    '--format=junit', `--output=${junit}`, ...passThrough, join(ROOT, '.maestro'),
  ], { cwd: ROOT, stdio: 'inherit' });
  const exitCode = r.status ?? 2;
  const fresh = existsSync(junit) && statSync(junit).mtimeMs >= started;
  const flows = fresh ? parseJunit(readFileSync(junit, 'utf8')) : [];
  for (const f of flows) if (!f.ok) f.screenshot = findScreenshot(outDir, f.name, started);
  const toolError = flows.length === 0
    ? (exitCode === 2 ? 'Werkzeug oder Gerät fehlt (Meldung oben im Terminal). Simulator/Emulator starten, App öffnen, Metro gegen Staging starten.' : null)
    : null;
  return summarizePlatform({ flows, exitCode, toolError });
}

export function main(argv = process.argv.slice(2)) {
  const args = [...argv];
  const i = args.indexOf('--platform');
  let platforms = PLATFORMS;
  if (i >= 0) {
    const p = args[i + 1];
    if (!PLATFORMS.includes(p)) { console.error('[ablaeufe] --platform ios|android'); return 2; }
    platforms = [p];
    args.splice(i, 2);
  }
  const git = (...a) => spawnSync('git', ['-C', ROOT, ...a], { encoding: 'utf8' }).stdout?.trim() ?? '';
  mkdirSync(join(ROOT, REPORT_DIR), { recursive: true });
  const commit = git('rev-parse', 'HEAD');
  const dirty = git('status', '--porcelain', '--untracked-files=no') !== '';
  const startedAt = new Date().toISOString();

  // Nacheinander, nie gleichzeitig: beide Geräte nutzen dasselbe Testkonto.
  const results = {};
  for (const p of platforms) results[p] = runPlatform(p, args);

  const report = {
    schemaVersion: 1, commit, dirty, startedAt, finishedAt: new Date().toISOString(),
    ok: Object.values(results).every(r => r.ok), platforms: results,
  };
  writeFileSync(join(ROOT, REPORT_DIR, REPORT_JSON), JSON.stringify(report, null, 1) + '\n');
  const md = buildMarkdown(report);
  writeFileSync(join(ROOT, REPORT_DIR, 'bericht.md'), md);
  console.log(`\n${md}`);
  console.log(`[ablaeufe] Bericht: ${join(REPORT_DIR, 'bericht.md')}`);
  return report.ok ? 0 : 1;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) process.exit(main());
