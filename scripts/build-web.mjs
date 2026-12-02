#!/usr/bin/env node
// Baut die Browser-Ansicht (Prüfungs- und Geländeplaner) nach dist-web/.
// Mit --vercel zusätzlich als Vercel Build Output (.vercel/output) mit Weiterleitung aller Pfade auf
// index.html und Sicherheits-Headern. So braucht das Planer-Projekt keine Änderung an der
// vercel.json im Repo-Root, die von den bestehenden Vercel-Projekten (Website) gelesen wird.
// app.json bleibt unverändert (sonst gälte jede Änderung als nativer Build): Die Ausgabe-Art
// «single» (eine Seite, ohne Vorab-Rendern aller App-Routen) wird nur für diesen Lauf über eine
// vorübergehende app.config.js gesetzt und danach wieder entfernt.
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const config = resolve(root, 'app.config.js');
const out = process.argv.includes('--out') ? process.argv[process.argv.indexOf('--out') + 1] : 'dist-web';
const required = ['EXPO_PUBLIC_BACKEND_ENV', 'EXPO_PUBLIC_SUPABASE_URL', 'EXPO_PUBLIC_SUPABASE_ANON_KEY'];
const missing = required.filter(name => !process.env[name]);
if (missing.length) { console.error(`STOP: fehlende Umgebungsvariablen: ${missing.join(', ')}`); process.exit(1); }
if (existsSync(config)) { console.error('STOP: app.config.js existiert bereits; nichts überschrieben.'); process.exit(1); }

writeFileSync(config, "// Vorübergehend von scripts/build-web.mjs angelegt.\nmodule.exports = ({ config }) => ({ ...config, web: { ...config.web, output: 'single' } });\n");
let status = 1;
try {
  status = spawnSync('npx', ['expo', 'export', '--platform', 'web', '--output-dir', out], { cwd: root, stdio: 'inherit' }).status ?? 1;
} finally {
  rmSync(config, { force: true });
}
if (status === 0 && process.argv.includes('--vercel')) {
  const target = resolve(root, '.vercel/output');
  rmSync(target, { recursive: true, force: true });
  mkdirSync(target, { recursive: true });
  cpSync(resolve(root, out), resolve(target, 'static'), { recursive: true });
  const headers = {
    'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'strict-origin-when-cross-origin', 'X-Frame-Options': 'DENY',
    'Permissions-Policy': 'geolocation=(self), camera=(), microphone=()',
  };
  writeFileSync(resolve(target, 'config.json'), JSON.stringify({
    version: 3,
    routes: [{ src: '/(.*)', headers, continue: true }, { handle: 'filesystem' }, { src: '/(.*)', dest: '/index.html' }],
  }, null, 2));
  console.log('Vercel Build Output: .vercel/output');
}
process.exit(status);
