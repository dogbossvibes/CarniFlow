import { execFileSync } from 'child_process';
import { readFileSync } from 'fs';
import { ACCOUNT_DELETION_EN, isEnglishLegal, PRIVACY_EN, TERMS_EN } from '../legalEn';

// Die deutsche Fassung ist massgeblich; die englische muss dieselben Abschnitte haben.
const germanTitles = (file: string) => {
  const src = readFileSync(file, 'utf8');
  const block = src.slice(src.indexOf('const SECTIONS'), src.indexOf('];', src.indexOf('const SECTIONS')));
  return [...block.matchAll(/title:\s*'(\d+)\./g)].map(m => Number(m[1]));
};
const englishNumbers = (list: { title: string }[]) => list.map(s => Number(s.title.split('.')[0]));

describe('Englische Rechtstexte', () => {
  it('haben dieselben Abschnitte wie die deutsche Fassung', () => {
    expect(englishNumbers(PRIVACY_EN)).toEqual(germanTitles('app/privacy.tsx'));
    expect(englishNumbers(TERMS_EN)).toEqual(germanTitles('app/terms.tsx'));
    expect(englishNumbers(ACCOUNT_DELETION_EN)).toEqual(germanTitles('app/konto-loeschen.tsx'));
  });
  it('nennen dieselben Anbieter wie die deutsche Datenschutzerklärung', () => {
    const de = readFileSync('app/privacy.tsx', 'utf8');
    const en = PRIVACY_EN.map(s => s.body).join('\n');
    for (const name of ['Supabase', 'MET Norway', 'RevenueCat', 'Sentry', 'Apple', 'Expo', 'Vercel', 'swisstopo', 'basemap.de', 'unpkg.com', 'OpenStreetMap', 'Geoapify']) {
      expect(de.includes(name)).toBe(true);
      expect(en.includes(name)).toBe(true);
    }
  });
  it('Deutsch und Schweizerdeutsch lesen Deutsch, die anderen Sprachen Englisch', () => {
    expect(['de', 'de-CH', 'gsw', 'gsw-CH'].map(isEnglishLegal)).toEqual([false, false, false, false]);
    expect(['en', 'fr', 'it'].map(isEnglishLegal)).toEqual([true, true, true]);
  });
  it('Website-Seiten sind aktuell (scripts/build-legal-en.mjs)', () => {
    expect(() => execFileSync('node', ['scripts/build-legal-en.mjs', '--check'], { stdio: 'pipe' })).not.toThrow();
  });
});
