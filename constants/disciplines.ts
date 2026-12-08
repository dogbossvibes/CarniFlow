import { Ionicons } from '@expo/vector-icons';
import { C } from '@/constants/colors';
import type { CustomCategory } from '@/types/customCategory';

type IconName = React.ComponentProps<typeof Ionicons>['name'];

export interface Discipline {
  key:        string;       // Routing-Slug (app/unit/[discipline])
  label:      string;       // Anzeige + in DB gespeichert (discipline)
  subtitle:   string;
  emoji:      string;
  icon:       IconName;
  accent:     string;
  hero:       boolean;      // yam20-Hero im Sparten-Screen verwenden
  exercises:  string[];
  custom?:    boolean;      // Platzhalter „Eigene Kategorie“ (Phase 2)
}

export const DISCIPLINES: Discipline[] = [
  {
    key:      'faehrte',
    label:    'Fährte',
    subtitle: 'Nasenarbeit & Präzision',
    emoji:    '👣',
    icon:     'footsteps',
    accent:   C.sparteKarteFaehrte,       // Petrol (Palette 2026-12-02)
    hero:     true,
    exercises: [
      'Fährte legen',
      'Fährte arbeiten',
      'Winkeltraining',
      'Gegenstände',
      'Verleitungen',
      'FH Training',
      'Eigene Übung',
    ],
  },
  {
    key:      'unterordnung',
    label:    'Unterordnung',
    subtitle: 'Präzision & Teamarbeit',
    emoji:    '🎯',
    icon:     'locate',
    accent:   C.sparteKarteUnterordnung,  // gedämpftes Gold
    hero:     false,
    exercises: [
      'Fussarbeit',
      'Sitz',
      'Platz',
      'Steh',
      'Apport',
      'Hürde',
      'Schrägwand',
      'Voraus',
      'Positionen',
    ],
  },
  {
    key:      'schutzdienst',
    label:    'Schutzdienst',
    subtitle: 'Mut, Kontrolle & Belastbarkeit',
    emoji:    '🛡',
    icon:     'shield',
    accent:   C.sparteAkzentSchutzdienst, // Oliv-Grau, helle Stufe für dunklen Grund
    hero:     false,
    exercises: [
      'Revieren',
      'Flucht',
      'Stellen & Verbellen',
      'Transport',
      'Seitentransport',
      'Bewachung',
      'Griffarbeit',
      'Longierarbeit',
    ],
  },
  {
    key:      'obedience',
    label:    'Obedience',        // muss dem Sparten-Label entsprechen (Profil-Filter)
    subtitle: 'Präzision & Freude an der Arbeit',
    emoji:    '🎪',
    icon:     'ribbon',
    accent:   C.sparteKarteObedience,     // Violett
    hero:     false,
    exercises: [
      'Fussarbeit',
      'Positionen aus der Bewegung',
      'Abrufen mit Steh/Platz',
      'Voraussenden in Viereck',
      'Apport (Bringholz)',
      'Apport über Hürde',
      'Geruchsunterscheidung',
      'Distanzkontrolle',
      'Gruppenarbeit',
      'Bleib-Übungen (Gruppe)',
      'Kegelgruppe umrunden',
      'Eigene Übung',
    ],
  },
  {
    key:      'agility',
    label:    'Agility',         // Sparten-Label (Profil-Filter)
    subtitle: 'Tempo, Geschicklichkeit & Führung',
    emoji:    '🏃',
    icon:     'flash',
    accent:   C.sparteKarteAgility,       // gedämpftes Blau
    hero:     false,
    exercises: [
      'Hürde',
      'Reifen',
      'Weitsprung',
      'Mauer',
      'Tunnel',
      'Slalom',
      'A-Wand',
      'Steg',
      'Wippe',
      'Parcours-Sequenz',
      'Eigene Übung',
    ],
  },
  {
    key:      'rally',
    label:    'Rally',           // Sparten-Label (Profil-Filter)
    subtitle: 'Team-Parcours nach Schildern',
    emoji:    '🚩',
    icon:     'flag',
    accent:   C.sparteKarteRally,         // helles Lavendel
    hero:     false,
    exercises: [
      'Fussarbeit',
      'Sitz-Übungen',
      'Platz-Übungen',
      'Steh-Übungen',
      'Drehungen & Wendungen',
      'Kehrtwendungen',
      'Slalom (Pylonen)',
      'Rückwärtsgehen',
      'Distanzkontrolle',
      'Sprung',
      'Tempowechsel',
      'Eigene Übung',
    ],
  },
  {
    key:      'mondioring',
    label:    'Mondioring',      // Sparten-Label (Profil-Filter)
    subtitle: 'Gehorsam, Sprünge & Schutz',
    emoji:    '🔵',
    icon:     'shield-half',
    accent:   C.sparteKarteMondioring,    // Olive
    hero:     false,
    exercises: [
      'Fussfolge',
      'Abrufen mit Störung',
      'Positionen aus der Distanz',
      'Voraussenden',
      'Apportieren',
      'Nahrungsverweigerung',
      'Hochsprung (Palisade)',
      'Weitsprung',
      'Steilwand',
      'Fluchtbiss',
      'Angriff frontal',
      'Verteidigung des Hundeführers',
      'Bewachung',
      'Eigene Übung',
    ],
  },
  {
    key:      'mantrailing',
    label:    'Mantrailing',      // = Sparten-Label in constants/sparten.ts (Profil-Filter)
    subtitle: 'Personensuche mit Geruchsträger',
    emoji:    '🔍',
    icon:     'search',
    accent:   C.sparteKarteMantrailing,   // Taupe
    hero:     false,
    exercises: [
      'Starttraining',
      'Kurztrail',
      'Langtrail',
      'Negativtrail',
      'Doppelblind',
      'Stadttrail',
      'Geruchsträger-Arbeit',
      'Anzeige / Verweisen',
      'Eigene Übung',
    ],
  },
  {
    key:      'zughund',
    label:    'Zughundesport',    // = Sparten-Label in constants/sparten.ts (Profil-Filter)
    subtitle: 'Canicross, Bikejöring & Co.',
    emoji:    '🛷',
    icon:     'bicycle',
    accent:   C.sparteKarteZughund,       // Salbei
    hero:     false,
    exercises: [
      'Canicross',
      'Bikejöring',
      'Scooter',
      'Skijöring',
      'Dogtrekking',
      'Geschirr gewöhnen',
      'Richtungskommandos',
      'Eigene Übung',
    ],
  },
  {
    key:      'eigene',
    label:    'Eigene Kategorie',
    subtitle: 'Individuelles Training',
    emoji:    '⭐',
    icon:     'star',
    accent:   C.sparteAkzentEigene,       // warmes Grau, helle Stufe
    hero:     false,
    custom:   true,
    exercises: [],
  },
];

export function getDiscipline(key: string): Discipline | undefined {
  return DISCIPLINES.find(d => d.key === key);
}

// Farben der Alt-Kategorien (training_sessions), für die vereinheitlichte Ansicht.
const LEGACY_CATEGORY_COLORS: Record<string, string> = {
  IGP:             C.accent,
  IBGH:            '#00FFCC',
  Mondioring:      '#FFB800',
  Alltagstraining: '#60A5FA',
};

// Akzentfarbe anhand des gespeicherten Sparten-/Kategorie-Labels.
export function disciplineColor(label: string): string {
  return DISCIPLINES.find(d => d.label === label)?.accent
    ?? LEGACY_CATEGORY_COLORS[label]
    ?? '#A78BFA';
}

// Eigene Kategorie in das Discipline-Format überführen (für DisciplineCard / Flow).
export function customToDiscipline(cat: CustomCategory): Discipline {
  return {
    key:       `custom:${cat.id}`,
    label:     cat.name,
    subtitle:  'Individuelles Training',
    emoji:     '⭐',
    icon:      cat.icon as IconName,
    accent:    cat.color,
    hero:      false,
    exercises: cat.exercises,
  };
}
