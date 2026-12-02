import { C } from '@/constants/colors';

// Aussehen der Sparten im Training-Tab und in der Startauswahl: Grundfarbe,
// leichter Verlauf der Karte (oben heller, unten dunkler), Schriftfarbe auf
// der Karte und das Buchstaben-Icon (components/training/SparteBadge).
//
// Buchstaben-Icons (Entscheid Nutzerin 2026-12-02): dunkle Kachel, Buchstabe
// in der hellen Spartenfarbe (auf #16181b mindestens 5:1). «Eigene» zeigt den
// Stern wie bisher.

export interface SparteStil {
  /** Grundfarbe der Sparte. */
  farbe: string;
  /** Verlauf der Karte, oben → unten. */
  verlauf: readonly [string, string];
  /** Schrift- und Iconfarbe auf der Karte. */
  text: string;
  /** Buchstabe(n) im Icon; ohne Buchstaben zeigt das Icon den Stern. */
  buchstabe?: string;
  /** Farbe des Buchstabens auf der dunklen Icon-Kachel. */
  buchstabenFarbe: string;
}

const DUNKEL = '#08090b';
const HELL = '#ffffff';

export const SPARTEN_STIL: Record<string, SparteStil> = {
  faehrte:      { farbe: C.sparteKarteFaehrte,      verlauf: ['#80BCC2', '#5AA8B0'], text: DUNKEL, buchstabe: 'F',  buchstabenFarbe: '#6BB1B8' },
  mantrailing:  { farbe: C.sparteKarteMantrailing,  verlauf: ['#C2A28B', '#AF8566'], text: DUNKEL, buchstabe: 'M',  buchstabenFarbe: '#B89277' },
  unterordnung: { farbe: C.sparteKarteUnterordnung, verlauf: ['#CDB580', '#BD9D58'], text: DUNKEL, buchstabe: 'U',  buchstabenFarbe: '#C4A86A' },
  mondioring:   { farbe: C.sparteKarteMondioring,   verlauf: ['#B4C28B', '#9CAF66'], text: DUNKEL, buchstabe: 'MR', buchstabenFarbe: '#A7B877' },
  agility:      { farbe: C.sparteKarteAgility,      verlauf: ['#92A7C3', '#6E8AAF'], text: DUNKEL, buchstabe: 'A',  buchstabenFarbe: '#8FA6C4' },
  schutzdienst: { farbe: C.sparteKarteSchutzdienst, verlauf: ['#6E745F', '#515546'], text: HELL,   buchstabe: 'S',  buchstabenFarbe: C.sparteAkzentSchutzdienst },
  obedience:    { farbe: C.sparteKarteObedience,    verlauf: ['#B18BC2', '#9966AF'], text: DUNKEL, buchstabe: 'O',  buchstabenFarbe: '#B48BC6' },
  rally:        { farbe: C.sparteKarteRally,        verlauf: ['#D2C7E4', '#B4A1D2'], text: DUNKEL, buchstabe: 'RO', buchstabenFarbe: '#C2B2DA' },
  eigene:       { farbe: C.sparteKarteEigene,       verlauf: ['#847B74', '#665F5A'], text: HELL,                  buchstabenFarbe: C.sparteAkzentEigene },
};

export function sparteStil(key: string): SparteStil {
  return SPARTEN_STIL[key] ?? SPARTEN_STIL.eigene;
}
