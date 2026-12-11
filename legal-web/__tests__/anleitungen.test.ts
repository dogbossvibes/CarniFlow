// Webseite anyvo.app/anleitungen: Die App teilt Links auf ihre Abschnitte
// (features/help/guideShare/guideShare.tsx). Fehlt ein Abschnitt, landet der Link nur oben auf der Seite.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { guideShareLink, guideShareMessage, type GuideShareId } from '@/features/help/guideShare/guideShare';

const root = join(__dirname, '..');
const page = readFileSync(join(root, 'anleitungen.html'), 'utf8');
const IDS: GuideShareId[] = ['verein-leitung', 'verein-mitglied', 'trainer-trainerin', 'trainer-kundin', 'betreuung-abgeben', 'betreuung-betreuen'];

describe('Anleitungen-Webseite', () => {
  it('hat für jeden geteilten Link einen Abschnitt', () => {
    for (const id of IDS) {
      expect(page).toContain(`id="${id}"`);
      expect(page).toContain(`href="#${id}"`);
    }
  });
  it('jeder PDF-Link zeigt auf eine vorhandene Datei', () => {
    const pdfs = [...page.matchAll(/href="(\/assets\/anleitungen\/[^"]+\.pdf)"/g)].map(m => m[1]);
    expect(new Set(pdfs).size).toBe(3);
    for (const p of pdfs) expect(existsSync(join(root, p))).toBe(true);
  });
  it('lädt nichts von fremden Seiten und hat kein Skript', () => {
    expect(page).not.toMatch(/<script/i);
    expect(page).not.toMatch(/src="https?:/i);
  });
  it('Link und Teilen-Text', () => {
    expect(guideShareLink('betreuung-betreuen')).toBe('https://anyvo.app/anleitungen#betreuung-betreuen');
    expect(guideShareMessage('So geht es', 'verein-leitung')).toBe('So geht es:\nhttps://anyvo.app/anleitungen#verein-leitung');
  });
});
