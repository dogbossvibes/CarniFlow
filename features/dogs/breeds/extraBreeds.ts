import type { BreedEntry } from './types';

// Einträge ausserhalb der FCI-Liste (von Hand gepflegt, 13.12.2026).
// – Grundeinträge «Mischling» und «Unbekannt» (stehen bei leerer Suche oben).
// – Bekannte Mischlinge / Designer-Mischungen mit ihren Elternrassen. Sie haben bewusst
//   kein Gewicht: Für Mischlinge gibt es keinen Standard, die Endgrösse bleibt Handauswahl.
// – Einige verbreitete Rassen, die die FCI nicht anerkennt.

export const MIXED_BREED_ID = 'mixed';
export const UNKNOWN_BREED_ID = 'unknown';

export const BASIC_BREEDS: readonly BreedEntry[] = [
  { id: MIXED_BREED_ID, kind: 'basic', de: 'Mischling', fr: 'Croisé', it: 'Meticcio', en: 'Mixed breed',
    aliases: ['Mix', 'Mischlingshund', 'Mixed', 'Crossbreed', 'Mutt', 'Bâtard', 'Incrocio', 'Mischi'] },
  { id: UNKNOWN_BREED_ID, kind: 'basic', de: 'Unbekannt', fr: 'Inconnue', it: 'Sconosciuta', en: 'Unknown',
    aliases: ['Weiss nicht', 'Unknown breed', 'Race inconnue', 'Razza sconosciuta'] },
];

const mix = (id: string, name: string, parents: string[], aliases?: string[]): BreedEntry => ({
  id: `mix-${id}`, kind: 'mix', de: name, fr: name, it: name, en: name, parents, ...(aliases ? { aliases } : {}),
});

export const MIX_BREEDS: readonly BreedEntry[] = [
  mix('labradoodle', 'Labradoodle', ['fci-122', 'fci-172']),
  mix('australian-labradoodle', 'Australian Labradoodle', ['fci-122', 'fci-172'], ['Cobberdog']),
  mix('goldendoodle', 'Goldendoodle', ['fci-111', 'fci-172'], ['Groodle']),
  mix('cockapoo', 'Cockapoo', ['fci-5', 'fci-172'], ['Cockerpoo', 'Cockadoodle']),
  mix('maltipoo', 'Maltipoo', ['fci-65', 'fci-172'], ['Maltipu']),
  mix('cavapoo', 'Cavapoo', ['fci-136', 'fci-172'], ['Cavoodle']),
  mix('bernedoodle', 'Bernedoodle', ['fci-45', 'fci-172']),
  mix('aussiedoodle', 'Aussiedoodle', ['fci-342', 'fci-172']),
  mix('sheepadoodle', 'Sheepadoodle', ['fci-16', 'fci-172']),
  mix('bordoodle', 'Bordoodle', ['fci-297', 'fci-172'], ['Borderdoodle']),
  mix('schnoodle', 'Schnoodle', ['fci-182', 'fci-172']),
  mix('yorkipoo', 'Yorkipoo', ['fci-86', 'fci-172']),
  mix('shihpoo', 'Shih-Poo', ['fci-208', 'fci-172'], ['Shihpoo']),
  mix('puggle', 'Puggle', ['fci-253', 'fci-161']),
  mix('cavachon', 'Cavachon', ['fci-136', 'fci-215']),
  mix('pomsky', 'Pomsky', ['fci-97-zwergspitz', 'fci-270']),
  mix('pomchi', 'Pomchi', ['fci-97-zwergspitz', 'fci-218']),
  mix('chiweenie', 'Chiweenie', ['fci-218', 'fci-148']),
  mix('morkie', 'Morkie', ['fci-65', 'fci-86']),
  mix('jug', 'Jug', ['fci-345', 'fci-253']),
  mix('goldador', 'Goldador', ['fci-111', 'fci-122']),
  mix('borador', 'Borador', ['fci-297', 'fci-122']),
  mix('sprocker', 'Sprocker', ['fci-125', 'fci-5']),
  mix('frenchton', 'Frenchton', ['fci-101', 'fci-140']),
  mix('labsky', 'Labsky', ['fci-122', 'fci-270'], ['Huskador']),
];

const other = (id: string, de: string, fr: string, it: string, en: string, aliases?: string[]): BreedEntry => ({
  id: `other-${id}`, kind: 'other', de, fr, it, en, ...(aliases ? { aliases } : {}),
});

export const OTHER_BREEDS: readonly BreedEntry[] = [
  other('american-bully', 'American Bully', 'American Bully', 'American Bully', 'American Bully', ['Bully']),
  other('american-pit-bull-terrier', 'American Pit Bull Terrier', 'American Pit Bull Terrier', 'American Pit Bull Terrier', 'American Pit Bull Terrier', ['Pitbull', 'Pit Bull']),
  other('biewer-terrier', 'Biewer Terrier', 'Biewer Terrier', 'Biewer Terrier', 'Biewer Terrier', ['Biewer Yorkshire Terrier']),
  other('elo', 'Elo', 'Elo', 'Elo', 'Elo'),
  other('olde-english-bulldogge', 'Olde English Bulldogge', 'Olde English Bulldogge', 'Olde English Bulldogge', 'Olde English Bulldogge', ['Old English Bulldog']),
  other('mini-australian-shepherd', 'Toy Australian Shepherd', 'Berger australien toy', 'Pastore australiano toy', 'Toy Australian Shepherd', ['Toy Aussie']),
];
