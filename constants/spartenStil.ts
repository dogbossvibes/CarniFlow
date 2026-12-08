import { C } from '@/constants/colors';

// Aussehen der Sparten im Training-Tab und in der Startauswahl: Grundfarbe
// und Streifenfarbe. Die Karten sind dunkel wie der Rest der App; die
// Spartenfarbe zeigt sich im Streifen links (Entscheid Nutzerin 2026-12-02,
// Variante A). Das Icon ist seit 2026-12-03 ein Bild
// (components/training/SparteBadge, assets/images/sparten).
//
// `buchstabe` bleibt als Kurzzeichen erhalten (z. B. für Tests/Fallbacks),
// wird aber nicht mehr als Icon gezeigt. `buchstabenFarbe` ist die helle
// Spartenfarbe für Streifen und Text (auf #16181b mindestens 5:1).

export interface SparteStil {
  /** Grundfarbe der Sparte. */
  farbe: string;
  /** Buchstabe(n) im Icon; ohne Buchstaben zeigt das Icon den Stern. */
  buchstabe?: string;
  /** Farbe des Buchstabens auf der dunklen Icon-Kachel. */
  buchstabenFarbe: string;
}

export const SPARTEN_STIL: Record<string, SparteStil> = {
  faehrte:      { farbe: C.sparteKarteFaehrte,      buchstabe: 'F',  buchstabenFarbe: '#6BB1B8' },
  mantrailing:  { farbe: C.sparteKarteMantrailing,  buchstabe: 'M',  buchstabenFarbe: '#B89277' },
  unterordnung: { farbe: C.sparteKarteUnterordnung, buchstabe: 'U',  buchstabenFarbe: '#C4A86A' },
  mondioring:   { farbe: C.sparteKarteMondioring,   buchstabe: 'MR', buchstabenFarbe: '#A7B877' },
  agility:      { farbe: C.sparteKarteAgility,      buchstabe: 'A',  buchstabenFarbe: '#8FA6C4' },
  schutzdienst: { farbe: C.sparteKarteSchutzdienst, buchstabe: 'S',  buchstabenFarbe: C.sparteAkzentSchutzdienst },
  obedience:    { farbe: C.sparteKarteObedience,    buchstabe: 'O',  buchstabenFarbe: '#B48BC6' },
  rally:        { farbe: C.sparteKarteRally,        buchstabe: 'RO', buchstabenFarbe: '#C2B2DA' },
  zughund:      { farbe: C.sparteKarteZughund,      buchstabe: 'Z',  buchstabenFarbe: '#A3BFA7' },
  eigene:       { farbe: C.sparteKarteEigene,                       buchstabenFarbe: C.sparteAkzentEigene },
};

export function sparteStil(key: string): SparteStil {
  return SPARTEN_STIL[key] ?? SPARTEN_STIL.eigene;
}
