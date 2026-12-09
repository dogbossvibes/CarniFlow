import { readFileSync } from 'fs';

import {
  LEGAL_CONTACT_EMAIL, LEGAL_EU_POSTAL_ADDRESS, LEGAL_PROVIDER_ADDRESS,
} from '../legal';

// App-Rechtstexte und Website (legal-web) führen dieselben Kontaktangaben.
const web = ['agb.html', 'datenschutz.html', 'impressum.html']
  .map(f => readFileSync(`legal-web/${f}`, 'utf8'));
const app = ['app/terms.tsx', 'app/privacy.tsx'].map(f => readFileSync(f, 'utf8'));

describe('Rechts- und Kontaktangaben', () => {
  it('Website nennt dieselbe Adresse, E-Mail und EU-Postanschrift wie die App', () => {
    for (const page of web) {
      expect(page).toContain(LEGAL_CONTACT_EMAIL);
      expect(page).toContain(LEGAL_PROVIDER_ADDRESS);
      expect(page).toContain(LEGAL_EU_POSTAL_ADDRESS);
    }
  });

  it('App-Texte nutzen die zentralen Angaben', () => {
    for (const src of app) {
      expect(src).toContain('LEGAL_EU_POSTAL_ADDRESS');
      expect(src).toContain('LEGAL_CONTACT_EMAIL');
    }
  });

  it('EU-Postanschrift wird nicht als gesetzliche Vertretung bezeichnet', () => {
    for (const text of [...web, ...app]) {
      expect(text).not.toMatch(/Vertret(ung|er)/);
      expect(text).not.toMatch(/Art\. ?13 DSA|Art\. ?27 DSGVO/);
    }
  });

  it('Meldeverfahren ohne Konto und Kontaktstelle stehen in AGB und Impressum', () => {
    const agb = web[0];
    const impressum = web[2];
    expect(agb).toContain('id="melden"');
    expect(agb).toContain('id="widerspruch"');
    expect(agb).toContain('Melden ohne Konto');
    expect(agb).toContain('Art. 11 und 12');
    expect(impressum).toContain('Art. 11 und 12');
    expect(impressum).toContain('/agb#melden');
  });
  it('Vereins-Abo steht gleich in App und Website (AGB, Datenschutz, Konto löschen)', () => {
    const pairs: [string, string][] = [
      ['app/terms.tsx', 'legal-web/agb.html'],
      ['app/privacy.tsx', 'legal-web/datenschutz.html'],
      ['app/konto-loeschen.tsx', 'legal-web/konto-loeschen.html'],
    ];
    for (const [a, w] of pairs) {
      const appText = readFileSync(a, 'utf8').replace(/\\n/g, '\n');
      const webText = readFileSync(w, 'utf8').replace(/&amp;/g, '&');
      expect(appText).toContain('Vereins-Abo');
      const sentence = appText.match(/[^.'`\n]*Vereins-Abo[^.'`\n]*/)?.[0]?.trim();
      expect(sentence).toBeTruthy();
      expect(webText).toContain(sentence as string);
    }
  });
});
