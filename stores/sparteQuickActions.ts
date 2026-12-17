import type { HomeQuickActionId } from '@/stores/homeScreenConfig';

// Sparten-Schnellzugriffe: Sparten-Schlüssel (constants/disciplines) → Aktion.
// Fährten und Unterordnung behalten ihre bisherigen IDs, damit gespeicherte
// Startseiten unverändert weiterlaufen. Gewählt werden können nur Sparten, die
// im Profil unter «Meine Sparten» aktiv sind (lib/availableSparten). Eigene Datei
// ohne Abhängigkeiten, damit Startseite, Store und Auswahl dieselbe Quelle nutzen.
export const SPARTE_QUICK_ACTION: Record<string, HomeQuickActionId> = {
  faehrte:      'track_gps',
  unterordnung: 'start_obedience',
  schutzdienst: 'sparte_schutzdienst',
  obedience:    'sparte_obedience',
  agility:      'sparte_agility',
  rally:        'sparte_rally',
  mondioring:   'sparte_mondioring',
  mantrailing:  'sparte_mantrailing',
  zughund:      'sparte_zughund',
};
