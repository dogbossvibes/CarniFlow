import type { HealthTimelineFilter } from './healthTimeline';

// Gesundheitsakte › Verlauf: Was der Erfassen-Knopf beim gewählten Filter
// öffnet (14.12.2026). Reine Zuordnung, speichert nichts selbst: das Formular
// und der Speicherweg sind dieselben wie bei den Schnellaktionen der Übersicht.
export type HealthFormAction = 'vaccination' | 'parasite' | 'medication' | 'vet' | 'weight' | 'allergy' | 'intolerance' | 'diagnosis';
export type HealthPickerGroup = 'all' | 'condition';
export type HealthAddTarget =
  | { type: 'form'; action: HealthFormAction }
  | { type: 'picker'; group: HealthPickerGroup }
  | { type: 'heat' };

export function healthAddTarget(filter: HealthTimelineFilter): HealthAddTarget | null {
  switch (filter) {
    case 'vaccination': case 'parasite': case 'medication': case 'vet': case 'weight':
      return { type: 'form', action: filter };
    case 'all': return { type: 'picker', group: 'all' };
    case 'condition_group': case 'condition': return { type: 'picker', group: 'condition' };
    case 'heat': return { type: 'heat' };
    // Dokumente haben ihren eigenen Reiter mit eigenem Hinzufügen-Knopf.
    default: return null;
  }
}

export type HealthPickerChoice = HealthFormAction | 'heat';

// Auswahl im Sheet «Was möchtest du erfassen?». Läufigkeit nur bei Hündinnen,
// genau wie Filter und Schnellaktion.
export function healthPickerChoices(group: HealthPickerGroup, isFemale: boolean): HealthPickerChoice[] {
  if (group === 'condition') return ['allergy', 'intolerance', 'diagnosis'];
  const base: HealthPickerChoice[] = ['vaccination', 'medication', 'vet', 'weight', 'parasite', 'allergy', 'intolerance', 'diagnosis'];
  return isFemale ? [...base, 'heat'] : base;
}
