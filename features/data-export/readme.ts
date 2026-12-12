// LIESMICH.html: lesbare Übersicht der ZIP-Datei. Öffnet sich offline in jedem Browser,
// verlinkt die Dateien in der ZIP-Datei und sagt offen, was fehlt und was nicht enthalten ist.
import type { CollectedData, CollectIssue, Row } from './collect';

export type Translate = (key: string, vars?: Record<string, string | number>) => string;

export interface ReadmeTrack { date: string | null; dog: string | null; title: string; gpx: string | null; json: string }
export interface ReadmeFile { zipPath: string; bytes: number }
export interface ReadmeInput {
  data: CollectedData;
  createdAt: Date;
  locale: string;
  email: string | null;
  tracks: ReadmeTrack[];
  files: ReadmeFile[];
  missingFiles: string[];
  issues: CollectIssue[];
  trackIssues: number;
  homeZone: 'applied' | 'off' | 'none';
  homeZoneRemoved: number;
  localCount: number;
  dataFiles: string[];
  csvFiles: string[];
  truncated: boolean;
}

export const esc = (value: unknown): string =>
  String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

/** Link auf eine Datei in der ZIP-Datei (relativ zu LIESMICH.html, Sonderzeichen kodiert). */
const href = (zipPath: string) => zipPath.split('/').map(encodeURIComponent).join('/');

function fmtDate(value: unknown, locale: string): string {
  if (typeof value !== 'string' || !value) return '–';
  const d = /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T12:00:00Z`) : new Date(value);
  if (!Number.isFinite(d.getTime())) return esc(value);
  try { return d.toLocaleDateString(locale, { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC' }); }
  catch { return d.toISOString().slice(0, 10); }
}

function fmtDateTime(d: Date, locale: string): string {
  try { return d.toLocaleString(locale, { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }); }
  catch { return d.toISOString().slice(0, 16).replace('T', ' '); }
}

function fmtBytes(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${bytes} B`;
}

const rowsOf = (data: CollectedData, section: keyof CollectedData, key: string): Row[] => data[section][key] ?? [];
const str = (v: unknown): string | null => typeof v === 'string' && v.trim() ? v : null;

export function buildReadme(input: ReadmeInput, t: Translate): string {
  const { data, locale } = input;
  const dogs = rowsOf(data, 'hunde', 'hunde');
  const dogName = new Map(dogs.map(d => [String(d.id), str(d.name) ?? '–']));
  const sessions = rowsOf(data, 'trainings', 'trainings');
  const units = rowsOf(data, 'trainings', 'trainingseinheiten');
  const trainings = [...sessions.filter(s => s.type !== 'track'), ...units]
    .map(r => ({ date: str(r.session_date) ?? str(r.started_at) ?? str(r.created_at), dog: dogName.get(String(r.dog_id)) ?? '–',
      what: str(r.title) ?? str(r.category) ?? str(r.training_type) ?? ('duration_sec' in r ? t('readmeUnit') : '–'),
      minutes: typeof r.duration_minutes === 'number' ? r.duration_minutes : typeof r.duration_sec === 'number' ? Math.round(r.duration_sec / 60)
        : typeof r.duration_seconds === 'number' ? Math.round(r.duration_seconds / 60) : null,
      rating: typeof r.rating === 'number' ? r.rating : null }))
    .sort((a, b) => String(b.date ?? '').localeCompare(String(a.date ?? '')));
  const filesByFolder = new Map<string, ReadmeFile[]>();
  for (const f of input.files) {
    const folder = f.zipPath.split('/').slice(0, 2).join('/');
    filesByFolder.set(folder, [...(filesByFolder.get(folder) ?? []), f]);
  }
  const count = (section: keyof CollectedData, key: string, dogId: string) =>
    rowsOf(data, section, key).filter(r => String(r.dog_id) === dogId).length;

  const tile = (n: number, label: string) => `<div class="k"><b>${n}</b>${esc(label)}</div>`;
  const h: string[] = [];
  h.push(`<!DOCTYPE html><html lang="${esc(locale)}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">`);
  h.push(`<title>${esc(t('readmeTitle'))}</title><style>
body{font-family:-apple-system,Segoe UI,Helvetica,Arial,sans-serif;color:#1b1d20;background:#f4f5f7;margin:0;padding:24px;line-height:1.45}
main{max-width:900px;margin:0 auto;background:#fff;border-radius:14px;padding:24px 28px;box-shadow:0 2px 12px rgba(0,0,0,.06)}
h1{margin:0 0 4px;font-size:26px}h2{font-size:17px;margin:26px 0 8px;border-bottom:1px solid #e3e3e3;padding-bottom:4px}
.sub{color:#666}.tiles{display:flex;flex-wrap:wrap;gap:8px;margin:14px 0}.k{background:#e6fff8;border:1px solid #9ee0d0;border-radius:10px;padding:8px 12px;font-size:13px}
.k b{display:block;font-size:20px}table{border-collapse:collapse;width:100%;font-size:13.5px}td,th{border-bottom:1px solid #eee;padding:5px 7px;text-align:left;vertical-align:top}
th{background:#f0f2f4}a{color:#00806a}.note{background:#fff7e0;border:1px solid #f0d58a;border-radius:10px;padding:10px 12px;margin:10px 0}
.warn{background:#ffecec;border-color:#f3b1b1}code{background:#f0f2f4;border-radius:4px;padding:1px 4px}ul{padding-left:20px}
</style></head><body><main>`);
  h.push(`<h1>${esc(t('readmeTitle'))}</h1>`);
  h.push(`<div class="sub">${esc(t('readmeCreated', { date: fmtDateTime(input.createdAt, locale) }))}${input.email ? ` · ${esc(t('readmeAccount', { email: input.email }))}` : ''}</div>`);
  h.push(`<div class="tiles">${tile(dogs.length, t('readmeDogs'))}${tile(trainings.length, t('readmeTrainings'))}${tile(input.tracks.length, t('readmeTracks'))}${tile(input.files.length, t('readmeFiles'))}</div>`);
  h.push(`<p>${esc(t('readmeIntro'))}</p>`);

  if (input.truncated || input.missingFiles.length || input.issues.some(i => i.kind === 'failed') || input.trackIssues) {
    h.push(`<div class="note warn"><b>${esc(t('readmeIncompleteTitle'))}</b><ul>`);
    if (input.truncated) h.push(`<li>${esc(t('readmeTruncated'))}</li>`);
    if (input.missingFiles.length) h.push(`<li>${esc(t('readmeMissingFiles', { n: input.missingFiles.length }))}</li>`);
    const failed = input.issues.filter(i => i.kind === 'failed');
    if (failed.length) h.push(`<li>${esc(t('readmeFailedTables', { n: failed.length }))} <code>${failed.map(i => esc(i.table)).join(', ')}</code></li>`);
    if (input.trackIssues) h.push(`<li>${esc(t('readmeTrackIssues', { n: input.trackIssues }))}</li>`);
    h.push(`</ul>${esc(t('readmeIncompleteHelp'))}</div>`);
  }

  h.push(`<h2>${esc(t('readmeDogs'))}</h2>`);
  if (dogs.length) {
    h.push(`<table><tr><th>${esc(t('readmeName'))}</th><th>${esc(t('readmeBreed'))}</th><th>${esc(t('readmeBorn'))}</th><th>${esc(t('readmeHealth'))}</th></tr>`);
    for (const d of dogs) {
      const id = String(d.id);
      const health = [
        t('readmeVaccinations', { n: count('gesundheit', 'impfungen', id) }),
        t('readmeMedications', { n: count('gesundheit', 'medikamente', id) }),
        t('readmeDocuments', { n: count('gesundheit', 'dokumente', id) }),
      ].join(' · ');
      h.push(`<tr><td>${esc(d.name)}</td><td>${esc(d.breed ?? '–')}</td><td>${fmtDate(d.birth_date, locale)}</td><td>${esc(health)}</td></tr>`);
    }
    h.push('</table>');
  } else h.push(`<p>${esc(t('readmeNone'))}</p>`);

  h.push(`<h2>${esc(t('readmeTrainings'))}</h2>`);
  if (trainings.length) {
    h.push(`<table><tr><th>${esc(t('readmeDate'))}</th><th>${esc(t('readmeDog'))}</th><th>${esc(t('readmeWhat'))}</th><th>${esc(t('readmeMinutes'))}</th><th>${esc(t('readmeRating'))}</th></tr>`);
    for (const r of trainings.slice(0, 30)) {
      h.push(`<tr><td>${fmtDate(r.date, locale)}</td><td>${esc(r.dog)}</td><td>${esc(r.what)}</td><td>${r.minutes ?? '–'}</td><td>${r.rating ?? '–'}</td></tr>`);
    }
    h.push('</table>');
    if (trainings.length > 30) h.push(`<p>${esc(t('readmeMoreTrainings', { n: trainings.length }))} <a href="tabellen/trainings.csv">tabellen/trainings.csv</a></p>`);
  } else h.push(`<p>${esc(t('readmeNone'))}</p>`);

  h.push(`<h2>${esc(t('readmeTracks'))}</h2>`);
  if (input.homeZone === 'applied') h.push(`<div class="note">${esc(t('readmeHomeZoneApplied', { n: input.homeZoneRemoved }))}</div>`);
  if (input.homeZone === 'off') h.push(`<div class="note">${esc(t('readmeHomeZoneOff'))}</div>`);
  if (input.tracks.length) {
    h.push(`<table><tr><th>${esc(t('readmeDate'))}</th><th>${esc(t('readmeDog'))}</th><th>${esc(t('readmeFilesCol'))}</th></tr>`);
    for (const tr of input.tracks) {
      const links = [tr.gpx ? `<a href="${href(tr.gpx)}">GPX</a>` : esc(t('readmeNoGeometry')), `<a href="${href(tr.json)}">JSON</a>`].join(' · ');
      h.push(`<tr><td>${fmtDate(tr.date, locale)}</td><td>${esc(tr.dog ?? '–')}</td><td>${links}</td></tr>`);
    }
    h.push('</table>');
  } else h.push(`<p>${esc(t('readmeNone'))}</p>`);

  h.push(`<h2>${esc(t('readmeFolders'))}</h2><ul>`);
  h.push(`<li><b>daten/</b> ${esc(t('readmeFolderData'))}: ${input.dataFiles.map(f => `<a href="${href(f)}">${esc(f.split('/').pop())}</a>`).join(', ')}</li>`);
  h.push(`<li><b>tabellen/</b> ${esc(t('readmeFolderCsv'))}: ${input.csvFiles.map(f => `<a href="${href(f)}">${esc(f.split('/').pop())}</a>`).join(', ') || '–'}</li>`);
  h.push(`<li><b>faehrten/</b> ${esc(t('readmeFolderTracks'))}</li>`);
  h.push(`<li><b>dateien/</b> ${esc(t('readmeFolderFiles'))}</li>`);
  if (input.localCount) h.push(`<li><b>daten/nicht-synchronisiert.json</b> ${esc(t('readmeLocal', { n: input.localCount }))}</li>`);
  h.push('</ul>');

  if (input.files.length) {
    h.push(`<h2>${esc(t('readmeFiles'))}</h2>`);
    for (const [folder, files] of [...filesByFolder.entries()].sort()) {
      h.push(`<p><b>${esc(folder)}/</b> (${files.length})</p><ul>`);
      for (const f of files) h.push(`<li><a href="${href(f.zipPath)}">${esc(f.zipPath.slice(folder.length + 1))}</a> <span class="sub">${fmtBytes(f.bytes)}</span></li>`);
      h.push('</ul>');
    }
  }
  if (input.missingFiles.length) {
    h.push(`<h2>${esc(t('readmeMissingTitle'))}</h2><ul>`);
    for (const f of input.missingFiles) h.push(`<li><code>${esc(f)}</code></li>`);
    h.push('</ul>');
  }

  h.push(`<h2>${esc(t('readmeNotIncludedTitle'))}</h2><p>${esc(t('readmeNotIncluded'))}</p>`);
  h.push(`<h2>${esc(t('readmeFormatsTitle'))}</h2><p>${esc(t('readmeFormats'))}</p>`);
  h.push(`<p class="sub">${esc(t('readmePrivacy'))}</p>`);
  h.push('</main></body></html>');
  return h.join('\n');
}
