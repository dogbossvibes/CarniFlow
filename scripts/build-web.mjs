#!/usr/bin/env node
// Baut die Browser-Ansicht (Prüfungs- und Geländeplaner) nach dist-web/.
// app.json bleibt unverändert (sonst gälte jede Änderung als nativer Build): Die Ausgabe-Art
// «single» (eine Seite, ohne Vorab-Rendern aller App-Routen) wird nur für diesen Lauf über eine
// vorübergehende app.config.js gesetzt und danach wieder entfernt.
import { spawnSync } from 'node:child_process';
import { existsSync, rmSync, writeFileSync } from 'node:fs';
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
process.exit(status);
