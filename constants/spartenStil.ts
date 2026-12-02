import type { ImageSourcePropType } from 'react-native';
import { C } from '@/constants/colors';

// Aussehen der Sparten-Karten im Training-Tab: Grundfarbe, leichter Verlauf
// (oben etwas heller, unten etwas dunkler), Schriftfarbe und Bild.
//
// Die Bilder sind die Vorlagen der Nutzerin (Form 1:1, nur eingefärbt:
// Figur dunkel, Akzente weiss). «Eigene» behält bewusst das bisherige
// Stern-Icon (kein Bild).
//
// Diese Werte gelten vorerst NUR für die Sparten-Liste im Training-Tab.
// `DISCIPLINES[].accent` (Journal, Startauswahl, Statistik …) bleibt
// unverändert, bis die übrigen Stellen in einem eigenen Schritt folgen.

export interface SparteStil {
  /** Grundfarbe (Chip-Punkt, Bedienhilfen-Kontrast geprüft gegen `text`). */
  farbe: string;
  /** Verlauf der Karte, oben → unten. */
  verlauf: readonly [string, string];
  /** Schrift- und Iconfarbe auf der Karte. */
  text: string;
  /** Bild der Sparte; ohne Bild wird `icon` gezeigt. */
  bild?: ImageSourcePropType;
}

const DUNKEL = '#08090b';
const HELL = '#ffffff';

export const SPARTEN_STIL: Record<string, SparteStil> = {
  faehrte:      { farbe: C.sparteKarteFaehrte,      verlauf: ['#80BCC2', '#5AA8B0'], text: DUNKEL, bild: require('@/assets/images/sparten/faehrte.png') },
  mantrailing:  { farbe: C.sparteKarteMantrailing,  verlauf: ['#C2A28B', '#AF8566'], text: DUNKEL, bild: require('@/assets/images/sparten/mantrailing.png') },
  unterordnung: { farbe: C.sparteKarteUnterordnung, verlauf: ['#CDB580', '#BD9D58'], text: DUNKEL, bild: require('@/assets/images/sparten/unterordnung.png') },
  mondioring:   { farbe: C.sparteKarteMondioring,   verlauf: ['#B4C28B', '#9CAF66'], text: DUNKEL, bild: require('@/assets/images/sparten/mondioring.png') },
  agility:      { farbe: C.sparteKarteAgility,      verlauf: ['#92A7C3', '#6E8AAF'], text: DUNKEL, bild: require('@/assets/images/sparten/agility.png') },
  schutzdienst: { farbe: C.sparteKarteSchutzdienst, verlauf: ['#6E745F', '#515546'], text: HELL,   bild: require('@/assets/images/sparten/schutzdienst.png') },
  obedience:    { farbe: C.sparteKarteObedience,    verlauf: ['#B18BC2', '#9966AF'], text: DUNKEL, bild: require('@/assets/images/sparten/obedience.png') },
  rally:        { farbe: C.sparteKarteRally,        verlauf: ['#D2C7E4', '#B4A1D2'], text: DUNKEL, bild: require('@/assets/images/sparten/rally.png') },
  eigene:       { farbe: C.sparteKarteEigene,       verlauf: ['#847B74', '#665F5A'], text: HELL },
};

export function sparteStil(key: string): SparteStil {
  return SPARTEN_STIL[key] ?? SPARTEN_STIL.eigene;
}
