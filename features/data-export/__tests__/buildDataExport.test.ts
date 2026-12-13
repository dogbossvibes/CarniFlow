import { unzipSync, strFromU8 } from 'fflate';
import i18next from 'i18next';
import { writeFileSync } from 'node:fs';
import { buildDataExport, ExportCancelled, type FileSource } from '../build';
import { DATA_EXPORT_RESOURCES } from '../i18n';
import { refFromValue, zipPathForRef } from '../media';
import { rowsToCsv } from '../csv';
import { scrubHomeZones } from '../homeZone';
import { fakeClient } from './fakeClient';
import { FOREIGN_MARKERS, HOME, ME, OTHER, sampleStorage, sampleTables } from './sampleData';

const de = DATA_EXPORT_RESOURCES.de as Record<string, string>;
// Echtes i18next mit derselben Platzhalter-Einstellung wie die App (i18n/config.ts: {param}).
const i18n = i18next.createInstance();
void i18n.init({
  resources: Object.fromEntries(Object.entries(DATA_EXPORT_RESOURCES).map(([l, m]) => [l, { dataExport: m }])),
  lng: 'de', ns: ['dataExport'], defaultNS: 'dataExport',
  interpolation: { prefix: '{', suffix: '}', escapeValue: false },
});
const t = (key: string, vars?: Record<string, string | number>) => String(i18n.t(key, vars));

async function* once(bytes: Uint8Array): AsyncIterable<Uint8Array> { yield bytes.slice(0, 3); yield bytes.slice(3); }

async function run(opts: { applyHomeZone?: boolean; zones?: typeof HOME[]; failTables?: string[]; signal?: AbortSignal } = {}) {
  const { client, log } = fakeClient(sampleTables(), { failTables: opts.failTables });
  const storage = sampleStorage();
  const chunks: Uint8Array[] = [];
  const opened: string[] = [];
  const summary = await buildDataExport({
    client, userId: ME, email: 'a@example.test', locale: 'de-CH', t,
    zones: opts.zones ?? [HOME], applyHomeZone: opts.applyHomeZone ?? true,
    sink: { write: c => { chunks.push(c); } },
    openFile: async ref => {
      opened.push(`${ref.bucket}/${ref.path}`);
      const bytes = storage[`${ref.bucket}/${ref.path}`];
      return bytes ? { size: bytes.length, chunks: once(bytes) } as FileSource : null;
    },
    listOwnFiles: async () => [{ bucket: 'training-photos', path: `${ME}/alt/unverknuepft.jpg` }],
    local: async () => ({
      rows: { local_training_sessions: [{ local_id: 'l1', user_id: ME, title: 'Offline-Training', latitude: 47.0, longitude: 8.0 }] },
      files: [{ zipPath: 'dateien/nicht-synchronisiert/l1.jpg', open: async () => ({ size: 4, chunks: once(new TextEncoder().encode('JPEG')) }) }],
    }),
    now: new Date(Date.UTC(2026, 11, 12, 21, 40)),
    signal: opts.signal,
  });
  const total = chunks.reduce((n, c) => n + c.length, 0);
  const zipBytes = new Uint8Array(total);
  let o = 0; for (const c of chunks) { zipBytes.set(c, o); o += c.length; }
  return { summary, zipBytes, files: unzipSync(zipBytes), log, opened };
}

const text = (files: Record<string, Uint8Array>, name: string) => strFromU8(files[`ANYVO-Daten-2026-12-12/${name}`]);

describe('buildDataExport', () => {
  it('enthält die eigenen Daten in allen Formaten', async () => {
    const { files, summary } = await run();
    if (process.env.DATA_EXPORT_SAMPLE_OUT) {
      const sample = await run();
      writeFileSync(process.env.DATA_EXPORT_SAMPLE_OUT, sample.zipBytes);
    }
    const names = Object.keys(files).map(n => n.replace('ANYVO-Daten-2026-12-12/', '')).sort();
    expect(names).toEqual(expect.arrayContaining([
      'LIESMICH.html', 'daten/konto.json', 'daten/hunde.json', 'daten/trainings.json', 'daten/faehrten.json',
      'daten/gesundheit.json', 'daten/gruppen.json', 'daten/nachrichten.json', 'daten/nicht-synchronisiert.json',
      'tabellen/trainings.csv', 'tabellen/impfungen.csv',
      'faehrten/2026-12-08-malu-wiese.gpx', 'faehrten/2026-12-08-malu-wiese.anyvo-track.json',
      'dateien/hundefotos/malu.jpg', 'dateien/trainings-fotos/s-a1/1.jpg', 'dateien/hunde-dokumente/Malu/impfausweis.pdf',
      'dateien/profilbild/avatar.jpg', 'dateien/chat-bilder/g1/img1.jpg', 'dateien/nicht-synchronisiert/l1.jpg',
    ]));
    expect(strFromU8(files['ANYVO-Daten-2026-12-12/dateien/hunde-dokumente/Malu/impfausweis.pdf'])).toBe('%PDF-1.4 Impfausweis');
    const hunde = JSON.parse(text(files, 'daten/hunde.json'));
    expect(hunde.format).toBe('anyvo-data-export');
    expect(hunde.tables.hunde.map((d: { name: string }) => d.name)).toEqual(['Malu']);
    const trainings = JSON.parse(text(files, 'daten/trainings.json'));
    expect(trainings.tables.uebungen).toEqual([{ id: 'e1', unit_id: 'u0000000-0000-4000-8000-00000000000a', exercise_name: 'Fuss' }]);
    expect(summary).toMatchObject({ counts: { dogs: 1, tracks: 1 }, missingFiles: 1, failedTables: [], truncated: false });
  });

  it('enthält keine Daten anderer Personen', async () => {
    const { files, opened } = await run({ applyHomeZone: false });
    for (const [name, bytes] of Object.entries(files)) {
      const content = strFromU8(bytes);
      for (const marker of FOREIGN_MARKERS) expect({ name, found: content.includes(marker) }).toEqual({ name, found: false });
    }
    expect(opened.some(p => p.includes(OTHER))).toBe(false);
    const gruppen = JSON.parse(text(files, 'daten/gruppen.json'));
    expect(gruppen.tables.gruppenauswertungen[0]).toMatchObject({ handler_id: ME, layer_id: 'person-1' });
    expect(gruppen.tables.gruppenauswertungen[0]).not.toHaveProperty('layer_name');
    const nachrichten = JSON.parse(text(files, 'daten/nachrichten.json'));
    expect(nachrichten.tables.gruppenchat.map((m: { body: string }) => m.body)).toEqual(['Bin um 9 da']);
    expect(nachrichten.tables.eigene_meldungen[0]).not.toHaveProperty('context');
    expect(nachrichten.tables.kontakte_eigene[0].connected_user_id).toBe('person-1');
  });

  it('filtert jede Abfrage ausdrücklich auf das eigene Konto', async () => {
    const { log } = await run();
    for (const entry of log) expect({ table: entry.table, filtered: entry.filters.length > 0 }).toEqual({ table: entry.table, filtered: true });
  });

  it('entfernt mit Heimzone die Orte darin überall, auch in Rohdaten und lokalen Einträgen', async () => {
    const { files } = await run({ applyHomeZone: true });
    const gpx = text(files, 'faehrten/2026-12-08-malu-wiese.gpx');
    expect(gpx).not.toMatch(/lat="47(\.0+)?"/);
    expect(gpx).toContain('lat="47.003');
    const roh = JSON.parse(text(files, 'daten/faehrten.json'));
    expect(roh.homeZoneApplied).toBe(true);
    expect(roh.tables.punkte[0]).toMatchObject({ latitude: null, longitude: null });
    const tr = JSON.parse(text(files, 'daten/trainings.json')).tables.trainings.find((s: { type: string }) => s.type === 'track');
    expect(tr).toMatchObject({ latitude: null, longitude: null, track_data: { start: { lat: null, lng: null } } });
    expect(JSON.parse(text(files, 'daten/nicht-synchronisiert.json')).tables.local_training_sessions[0].latitude).toBeNull();
    expect(text(files, 'LIESMICH.html')).toContain('Heimzone:');
    expect(text(files, 'LIESMICH.html')).not.toMatch(/\{\{?\w+\}\}?/);
  });

  it('lässt ohne Heimzone-Schalter alle Orte drin und sagt das', async () => {
    const { files } = await run({ applyHomeZone: false });
    expect(JSON.parse(text(files, 'daten/faehrten.json')).tables.punkte[0].latitude).toBe(47);
    expect(text(files, 'LIESMICH.html')).toContain(de.readmeHomeZoneOff);
  });

  it('meldet fehlende Bereiche, ohne abzubrechen', async () => {
    const { files, summary } = await run({ failTables: ['dog_health_vaccinations'] });
    expect(summary.failedTables).toEqual(['dog_health_vaccinations']);
    expect(text(files, 'LIESMICH.html')).toContain('dog_health_vaccinations');
    expect(text(files, 'LIESMICH.html')).toContain('unverknuepft.jpg');
  });

  it('bricht auf Wunsch ab', async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(run({ signal: controller.signal })).rejects.toBeInstanceOf(ExportCancelled);
  });

  it('setzt Platzhalter wie die App ein (keine doppelten Klammern)', () => {
    for (const [lang, messages] of Object.entries(DATA_EXPORT_RESOURCES)) {
      for (const [key, value] of Object.entries(messages as Record<string, string>)) {
        expect({ lang, key, doppelt: value.includes('{{') }).toEqual({ lang, key, doppelt: false });
      }
    }
    expect(t('doneSummary', { size: '2 MB', files: 7 })).toBe('2 MB · Dateien: 7');
  });

  it('hat alle Texte in allen 5 Sprachen', () => {
    const keys = Object.keys(DATA_EXPORT_RESOURCES.de).sort();
    for (const lang of ['gsw', 'en', 'fr', 'it'] as const) {
      expect(Object.keys(DATA_EXPORT_RESOURCES[lang]).sort()).toEqual(keys);
      for (const key of keys) {
        const vars = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort();
        expect({ lang, key, vars: vars((DATA_EXPORT_RESOURCES[lang] as Record<string, string>)[key]) }).toEqual({ lang, key, vars: vars(de[key]) });
      }
    }
  });
});

describe('Bausteine', () => {
  it('nimmt nur Dateien im eigenen Ordner', () => {
    expect(refFromValue(`https://x/storage/v1/object/public/training-photos/${ME}/a.jpg`, ME)).toEqual({ bucket: 'training-photos', path: `${ME}/a.jpg` });
    expect(refFromValue(`https://x/storage/v1/object/public/training-photos/${OTHER}/a.jpg`, ME)).toBeNull();
    expect(refFromValue(`https://x/storage/v1/object/public/training-photos/${ME}/../${OTHER}/a.jpg`, ME)).toBeNull();
    expect(refFromValue(`g1/${OTHER}/x.jpg`, ME, 'group-chat-images')).toBeNull();
    expect(refFromValue(`https://x/storage/v1/object/public/unbekannt/${ME}/a.jpg`, ME)).toBeNull();
    expect(zipPathForRef({ bucket: 'dog-documents', path: `${ME}/d1/Bericht: "neu".pdf` })).toBe('dateien/hunde-dokumente/d1/Bericht_ _neu_.pdf');
  });

  it('schreibt CSV, die Excel richtig liest', () => {
    const csv = rowsToCsv([{ a: 'x;y', b: 'Zeile\n2', c: '=SUMME(A1)', d: -5, e: ['l'] }]);
    expect(csv.startsWith('﻿a;b;c;d;e\r\n')).toBe(true);
    expect(csv).toContain('"x;y";"Zeile\n2";\'=SUMME(A1);-5;"[""l""]"');
  });

  it('findet Koordinaten in verschiedenen Schreibweisen und in JSON-Text', () => {
    const input = { a: { centerLat: 47, centerLng: 8 }, b: { latitude: 47.0001, longitude: 8 }, c: '{"lat":47,"lng":8}', d: { lat: 46, lng: 7 } };
    const { value, removed } = scrubHomeZones(input, [HOME]);
    expect(removed).toBe(3);
    expect(value).toEqual({ a: { centerLat: null, centerLng: null }, b: { latitude: null, longitude: null }, c: '{"lat":null,"lng":null}', d: { lat: 46, lng: 7 } });
    expect(input.a.centerLat).toBe(47);
  });
});
