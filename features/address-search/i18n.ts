import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { registerGroupResources } from '@/features/training-groups/registerResources';

// Texte für die Adress- und Ortssuche (Karten und Adressfelder). Eigener Namespace.

const de = {
  placeholderMap: 'Adresse oder Ort suchen',
  searching: 'Suche läuft …',
  noHit: 'Nichts gefunden.',
  noHitMore: 'Nichts gefunden. «Suchen» auf der Tastatur sucht auch in Deutschland und Österreich.',
  moreAbroad: '«Suchen» auf der Tastatur: auch Deutschland und Österreich',
  keepTyped: 'So übernehmen, wie getippt',
  srcCh: 'Schweiz: swisstopo',
  srcOsm: 'Daten © OpenStreetMap-Mitwirkende',
  srcGeoapify: 'Powered by Geoapify · © OpenStreetMap',
  clear: 'Suche löschen',
  suggestions: 'Vorschläge',
  pin: 'Gesuchter Ort',
};
type Dict = typeof de;

const gsw: Dict = {
  placeholderMap: 'Adrässe oder Ort sueche',
  searching: 'Sueche lauft …',
  noHit: 'Nüt gfunde.',
  noHitMore: 'Nüt gfunde. «Sueche» uf de Tastatur suecht au in Dütschland und Öschtriich.',
  moreAbroad: '«Sueche» uf de Tastatur: au Dütschland und Öschtriich',
  keepTyped: 'So übernäh, wie tippt',
  srcCh: 'Schwiiz: swisstopo',
  srcOsm: 'Date © OpenStreetMap-Mitwirkendi',
  srcGeoapify: 'Powered by Geoapify · © OpenStreetMap',
  clear: 'Sueche lösche',
  suggestions: 'Vorschläg',
  pin: 'Gsuechte Ort',
};

const en: Dict = {
  placeholderMap: 'Search address or place',
  searching: 'Searching …',
  noHit: 'Nothing found.',
  noHitMore: 'Nothing found. «Search» on the keyboard also searches Germany and Austria.',
  moreAbroad: '«Search» on the keyboard: also Germany and Austria',
  keepTyped: 'Use as typed',
  srcCh: 'Switzerland: swisstopo',
  srcOsm: 'Data © OpenStreetMap contributors',
  srcGeoapify: 'Powered by Geoapify · © OpenStreetMap',
  clear: 'Clear search',
  suggestions: 'Suggestions',
  pin: 'Searched place',
};

const fr: Dict = {
  placeholderMap: 'Rechercher une adresse ou un lieu',
  searching: 'Recherche …',
  noHit: 'Rien trouvé.',
  noHitMore: 'Rien trouvé. «Rechercher» sur le clavier cherche aussi en Allemagne et en Autriche.',
  moreAbroad: '«Rechercher» sur le clavier : aussi Allemagne et Autriche',
  keepTyped: 'Garder tel quel',
  srcCh: 'Suisse : swisstopo',
  srcOsm: 'Données © contributeurs OpenStreetMap',
  srcGeoapify: 'Powered by Geoapify · © OpenStreetMap',
  clear: 'Effacer la recherche',
  suggestions: 'Suggestions',
  pin: 'Lieu recherché',
};

const it: Dict = {
  placeholderMap: 'Cerca indirizzo o luogo',
  searching: 'Ricerca …',
  noHit: 'Nessun risultato.',
  noHitMore: 'Nessun risultato. «Cerca» sulla tastiera cerca anche in Germania e Austria.',
  moreAbroad: '«Cerca» sulla tastiera: anche Germania e Austria',
  keepTyped: 'Usa così com’è',
  srcCh: 'Svizzera: swisstopo',
  srcOsm: 'Dati © contributori OpenStreetMap',
  srcGeoapify: 'Powered by Geoapify · © OpenStreetMap',
  clear: 'Cancella ricerca',
  suggestions: 'Suggerimenti',
  pin: 'Luogo cercato',
};

export const ADDRESS_SEARCH_NS = 'addressSearch';
export const addressSearchResources = { de, gsw, en, fr, it };
registerGroupResources(ADDRESS_SEARCH_NS, addressSearchResources);

export type AddressSearchKey = keyof Dict;
export type AddressSearchT = (key: AddressSearchKey, params?: Record<string, string | number>) => string;
export function useAddressSearchT(): AddressSearchT {
  const { t } = useTranslation(ADDRESS_SEARCH_NS);
  return useCallback((key: AddressSearchKey, params?: Record<string, string | number>) => t(key, params) as string, [t]);
}
