import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildMarkdown, parseJunit, reportStatus, summarizePlatform } from '../e2e-check.mjs';

const JUNIT = `<?xml version="1.0" encoding="UTF-8"?>
<testsuites>
  <testsuite name="Test Suite" device="iPhone 16" tests="3" failures="1" time="95">
    <testcase id="01-start" name="01-start" classname="01-start" time="12.4" status="SUCCESS"/>
    <testcase id="02-tabs" name="02-tabs" classname="02-tabs" time="30" status="SUCCESS">
    </testcase>
    <testcase id="10-gesundheit-medikament" name="10-gesundheit-medikament" classname="10-gesundheit-medikament" time="52.7" status="ERROR">
      <failure>Element not found: Text matching regex: Speichern &amp; schliessen</failure>
    </testcase>
  </testsuite>
</testsuites>`;

test('parseJunit liest Ergebnis, Fehlertext und Dauer je Ablauf', () => {
  const flows = parseJunit(JUNIT);
  assert.deepEqual(flows.map(f => [f.name, f.ok, f.seconds]), [
    ['01-start', true, 12], ['02-tabs', true, 30], ['10-gesundheit-medikament', false, 53],
  ]);
  assert.equal(flows[2].message, 'Element not found: Text matching regex: Speichern & schliessen');
  assert.equal(flows[0].message, null);
});

test('parseJunit: Fehler nur als Attribut oder als <error/> zählt auch', () => {
  const flows = parseJunit('<testcase name="a" time="1"><failure message="kaputt"/></testcase><testcase name="b"><error>x</error></testcase>');
  assert.deepEqual(flows.map(f => [f.name, f.ok, f.message]), [['a', false, 'kaputt'], ['b', false, 'x']]);
});

test('summarizePlatform: grün nur mit Abläufen, ohne Fehler und Exit 0', () => {
  const ok = [{ name: 'a', ok: true }];
  assert.equal(summarizePlatform({ flows: ok, exitCode: 0 }).ok, true);
  assert.equal(summarizePlatform({ flows: ok, exitCode: 1 }).ok, false);
  assert.equal(summarizePlatform({ flows: [], exitCode: 0 }).ok, false);
  const s = summarizePlatform({ flows: parseJunit(JUNIT), exitCode: 1 });
  assert.deepEqual([s.ok, s.passed, s.failed, s.total], [false, 2, 1, 3]);
});

const COMMIT = 'a'.repeat(40);
const NOW = Date.parse('2026-12-04T10:00:00Z');
function report(over = {}) {
  return {
    commit: COMMIT, dirty: false, finishedAt: '2026-12-04T08:00:00Z', ok: true,
    platforms: { ios: summarizePlatform({ flows: [{ name: 'a', ok: true }], exitCode: 0 }) },
    ...over,
  };
}

test('reportStatus: nur ein frischer grüner Bericht genau dieses Commits zählt', () => {
  const opts = { commit: COMMIT, platform: 'ios', now: NOW };
  assert.equal(reportStatus(report(), opts).status, 'pass');
  assert.equal(reportStatus(null, opts).status, 'missing');
  assert.equal(reportStatus(report(), { ...opts, platform: 'android' }).status, 'missing');
  assert.equal(reportStatus(report({ commit: 'b'.repeat(40) }), opts).status, 'other-commit');
  assert.equal(reportStatus(report({ dirty: true }), opts).status, 'dirty');
  assert.equal(reportStatus(report({ finishedAt: '2026-12-01T08:00:00Z' }), opts).status, 'stale');
  assert.equal(reportStatus(report({ finishedAt: 'kaputt' }), opts).status, 'stale');
  const red = report({ platforms: { ios: summarizePlatform({ flows: parseJunit(JUNIT), exitCode: 1 }) } });
  assert.deepEqual(reportStatus(red, opts), { status: 'fail', text: '1 von 3 Abläufen kaputt' });
});

test('buildMarkdown nennt kaputte Abläufe mit Schritt und Bildschirmfoto', () => {
  const flows = parseJunit(JUNIT);
  flows[2].screenshot = '.maestro/.output/ios/screenshot-❌-1-(10-gesundheit-medikament).png';
  const md = buildMarkdown({
    commit: COMMIT, dirty: false, finishedAt: '2026-12-04T08:00:00.000Z', ok: false,
    platforms: {
      ios: summarizePlatform({ flows, exitCode: 1 }),
      android: summarizePlatform({ flows: [], exitCode: 2, toolError: 'Kein Emulator.' }),
    },
  });
  assert.match(md, /Fehler gefunden ❌/);
  assert.match(md, /## iOS: 2 von 3 Abläufen in Ordnung ❌/);
  assert.match(md, /\*\*10-gesundheit-medikament\*\*: Element not found/);
  assert.match(md, /Bildschirmfoto: `\.maestro\/\.output\/ios\/screenshot/);
  assert.match(md, /## Android: nicht gelaufen ⚠️\n\nKein Emulator\./);
});
