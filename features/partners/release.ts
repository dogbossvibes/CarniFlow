/**
 * Welche Partner-Angebote in der App freigegeben sind (Nutzerin entscheidet).
 *
 * Ein Angebot erscheint nur, wenn seine id hier steht UND sein Zeitraum (startsOn/endsOn)
 * läuft. Leer = keine Partner-Stellen in der App, egal welches Datum.
 * 18.12.2026: Pokusa auf Wunsch der Nutzerin zurückgehalten, bis sie «ok» gibt.
 * Freischalten: 'pokusa' eintragen, PR, OTA.
 */
export const RELEASED_PARTNER_IDS: readonly string[] = [];

export function isPartnerReleased(id: string): boolean {
  return RELEASED_PARTNER_IDS.includes(id);
}
