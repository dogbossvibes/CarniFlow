// Sitzungstypen der eigenen Sparten-Seiten (Agility, Obedience, Mondioring).
// Ihre training_sessions-Zeilen halten nur die Messwerte (Läufe, Bewertungen);
// das Training selbst entsteht beim Abschliessen in der normalen Trainingsdoku.
// Darum erscheinen sie nicht als eigenes Training (Feed, Hund-Zusammenfassung,
// Trainingsvorbereitung), sonst stünde jedes Training doppelt da.
export const SPARTE_PAGE_SESSION_TYPES = ['agility', 'obedience', 'mondioring'] as const;
export type SpartePageSessionType = typeof SPARTE_PAGE_SESSION_TYPES[number];

export function isSpartePageSessionType(type: string | null | undefined): type is SpartePageSessionType {
  return !!type && (SPARTE_PAGE_SESSION_TYPES as readonly string[]).includes(type);
}
