import { GASSI_SESSION_TYPE } from './model';

/**
 * Als Training gezählte Spaziergänge stehen in den Trainingslisten, bleiben aber Spaziergänge:
 * Sie werden nur auf ihrer eigenen Seite (/gassi/<id>) geöffnet, geändert und gelöscht. Die
 * Trainingsseite schreibt direkt ins Konto und «Training löschen» entfernt die ganze Zeile samt
 * Route; beides darf einen Spaziergang nie treffen.
 */
export function isWalkFeedItem(item: { sessionType?: string | null }): boolean {
  return item.sessionType === GASSI_SESSION_TYPE;
}

export function walkRoute(id: string): string {
  return `/gassi/${encodeURIComponent(id)}`;
}
