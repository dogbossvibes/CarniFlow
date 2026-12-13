/** Gewicht laut Rassestandard in kg: [min, max], null = keine Grenze genannt. */
export type WeightRange = readonly [number | null, number | null];

export type BreedEntry = {
  /** Stabile Kennung, z. B. «fci-166», «mix-labradoodle», «mixed». Wird nicht gespeichert (dogs.breed bleibt Text). */
  id: string;
  /** FCI-Standardnummer (auch bei Varietäten die Nummer der Rasse). */
  fci?: number;
  /** FCI-Gruppe 1–10. */
  group?: number;
  de: string;
  fr: string;
  it: string;
  en: string;
  /** Schweizerdeutsch, nur wenn abweichend von de. */
  gsw?: string;
  provisional?: boolean;
  /** Weitere Suchbegriffe (Kurzformen, andere Sprachen). */
  aliases?: readonly string[];
  /** Varietät einer FCI-Rasse (z. B. Malinois → fci-15). */
  varietyOf?: string;
  /** Erwachsenengewicht laut FCI-Standard (nur wenn der Standard eines nennt). */
  weightKg?: { male?: WeightRange; female?: WeightRange; any?: WeightRange };
  /** Mischling: Elternrassen als Einträge-IDs. */
  parents?: readonly string[];
  kind?: 'basic' | 'mix' | 'other';
};
