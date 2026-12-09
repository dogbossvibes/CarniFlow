#!/usr/bin/env node
// Erzeugt die englischen Rechtstexte der Website (legal-web/en/*.html) aus features/legal/legalEn.ts,
// damit App und Website denselben Text zeigen. Nach jeder Änderung an legalEn.ts ausführen:
//   node scripts/build-legal-en.mjs
// Prüfen ohne Schreiben (z. B. im Test): node scripts/build-legal-en.mjs --check
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { createRequire } from 'node:module';

const root = resolve(import.meta.dirname, '..');
const require = createRequire(import.meta.url);
const { transform } = require('sucrase');

function load() {
  const legal = readFileSync(resolve(root, 'constants/legal.ts'), 'utf8');
  const en = readFileSync(resolve(root, 'features/legal/legalEn.ts'), 'utf8').replace(/^import[\s\S]*?from '@\/constants\/legal';\n/m, '');
  const code = transform(`${legal}\n${en}`, { transforms: ['typescript', 'imports'] }).code;
  const mod = { exports: {} };
  new Function('module', 'exports', code)(mod, mod.exports);
  return mod.exports;
}

const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const link = s => esc(s).replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, m => `<a href="mailto:${m}">${m}</a>`);

const STYLE = readFileSync(resolve(root, 'legal-web/datenschutz.html'), 'utf8').match(/<style>[\s\S]*?<\/style>/)[0];

function page({ title, eyebrow, updated, intro, note, sections, german }) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="index,follow">
<title>${esc(title)} – ANYVO</title>
<!-- Erzeugt von scripts/build-legal-en.mjs aus features/legal/legalEn.ts. Nicht von Hand ändern. -->
${STYLE}
</head>
<body>
<div class="wrap">
  <div class="eyebrow">${eyebrow}</div>
  <h1>${esc(title)}</h1>
  <div class="updated">Last updated: ${esc(updated)}</div>
  <p class="intro">${esc(intro)}</p>
  <p class="intro">${esc(note)} <a href="${german}" lang="de">Deutsche Fassung</a></p>

${sections.map(s => `  <section><h2>${esc(s.title)}</h2><p>${link(s.body)}</p></section>`).join('\n\n')}

  <footer>© ANYVO · Sandra Müller, Riedstätt (CH) · <a href="/en/delete-account">Delete data</a> · <a href="/impressum">Legal notice (German)</a></footer>
</div>
</body>
</html>
`;
}

const m = load();
const pages = {
  'legal-web/en/privacy.html': page({ title: 'Privacy policy', eyebrow: 'LEGAL', updated: m.PRIVACY_EN_UPDATED, intro: 'This privacy policy describes how ANYVO collects, uses and protects your data.', note: m.LEGAL_EN_NOTE, sections: m.PRIVACY_EN, german: '/datenschutz' }),
  'legal-web/en/terms.html': page({ title: 'Terms of use', eyebrow: 'LEGAL', updated: m.TERMS_EN_UPDATED, intro: 'These terms of use govern the use of the ANYVO app.', note: m.LEGAL_EN_NOTE, sections: m.TERMS_EN, german: '/agb' }),
  'legal-web/en/delete-account.html': page({ title: 'Delete account', eyebrow: 'ACCOUNT', updated: m.ACCOUNT_DELETION_EN_UPDATED, intro: 'How to permanently delete your ANYVO account and all related data.', note: m.LEGAL_EN_NOTE, sections: m.ACCOUNT_DELETION_EN, german: '/konto-loeschen' }),
};
const check = process.argv.includes('--check');
let stale = 0;
mkdirSync(resolve(root, 'legal-web/en'), { recursive: true });
for (const [file, html] of Object.entries(pages)) {
  const path = resolve(root, file);
  let current = '';
  try { current = readFileSync(path, 'utf8'); } catch { /* neu */ }
  if (current === html) continue;
  if (check) { console.error(`veraltet: ${file}`); stale++; } else { writeFileSync(path, html); console.log(`geschrieben: ${file}`); }
}
process.exit(stale ? 1 : 0);
