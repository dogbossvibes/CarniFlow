import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { registerGroupResources } from '@/features/training-groups/registerResources';

// Texte der neuen Live-Ansicht (Fährte legen/suchen). Eigener Namespace, damit
// die grossen Sprachdateien unverändert bleiben (Muster wie Zughundesport).

const de = {
  sheetMore: 'Mehr anzeigen',
  sheetLess: 'Weniger anzeigen',
  laid: 'Gelegt',
  steps: 'Schritte',
  legs: 'Schenkel',
  legRunning: 'läuft',
  objects: 'Gegenstände',
  objectAtStep: 'Schritt {step}',
  noObjects: 'Noch keine Gegenstände',
  cornerTitle: 'Winkel {n}',
  cornerDetail: 'Schenkel {n}: ≈ {steps} Schritte',
  progress: 'Fortschritt',
  searchTitle: '🐾 {dog} sucht',
  searchTitleNoDog: '🐾 Absuche läuft',
  searchSubtitle: '{current} / {total} m · Gegenstände {found}/{objects} · {time}',
  searchSubtitleNoTotal: '{distance} m · Gegenstände {found}/{objects} · {time}',
};
type Dict = typeof de;

const gsw: Dict = {
  ...de,
  sheetMore: 'Meh aazeige',
  sheetLess: 'Weniger aazeige',
  legRunning: 'lauft',
  noObjects: 'No kei Gegeständ',
  searchTitle: '🐾 {dog} suecht',
  searchTitleNoDog: '🐾 Absuechi lauft',
};

const en: Dict = {
  sheetMore: 'Show more',
  sheetLess: 'Show less',
  laid: 'Laid',
  steps: 'Steps',
  legs: 'Legs',
  legRunning: 'running',
  objects: 'Articles',
  objectAtStep: 'Step {step}',
  noObjects: 'No articles yet',
  cornerTitle: 'Corner {n}',
  cornerDetail: 'Leg {n}: ≈ {steps} steps',
  progress: 'Progress',
  searchTitle: '🐾 {dog} is tracking',
  searchTitleNoDog: '🐾 Search running',
  searchSubtitle: '{current} / {total} m · Articles {found}/{objects} · {time}',
  searchSubtitleNoTotal: '{distance} m · Articles {found}/{objects} · {time}',
};

const fr: Dict = {
  ...en,
  sheetMore: 'Afficher plus',
  sheetLess: 'Afficher moins',
  laid: 'Posée',
  steps: 'Pas',
  legs: 'Branches',
  legRunning: 'en cours',
  objects: 'Objets',
  objectAtStep: 'Pas {step}',
  noObjects: 'Pas encore d’objets',
  cornerTitle: 'Angle {n}',
  cornerDetail: 'Branche {n} : ≈ {steps} pas',
  progress: 'Progression',
  searchTitle: '🐾 {dog} piste',
  searchTitleNoDog: '🐾 Recherche en cours',
  searchSubtitle: '{current} / {total} m · Objets {found}/{objects} · {time}',
  searchSubtitleNoTotal: '{distance} m · Objets {found}/{objects} · {time}',
};

const it: Dict = {
  ...en,
  sheetMore: 'Mostra di più',
  sheetLess: 'Mostra di meno',
  laid: 'Posata',
  steps: 'Passi',
  legs: 'Lati',
  legRunning: 'in corso',
  objects: 'Oggetti',
  objectAtStep: 'Passo {step}',
  noObjects: 'Ancora nessun oggetto',
  cornerTitle: 'Angolo {n}',
  cornerDetail: 'Lato {n}: ≈ {steps} passi',
  progress: 'Avanzamento',
  searchTitle: '🐾 {dog} sta cercando',
  searchTitleNoDog: '🐾 Ricerca in corso',
  searchSubtitle: '{current} / {total} m · Oggetti {found}/{objects} · {time}',
  searchSubtitleNoTotal: '{distance} m · Oggetti {found}/{objects} · {time}',
};

export const TRACK_LIVE_NS = 'trackLive';
export const trackLiveResources = { de, gsw, en, fr, it };
registerGroupResources(TRACK_LIVE_NS, trackLiveResources);

export type TrackLiveKey = keyof Dict;
export function useTrackLiveT() {
  const { t } = useTranslation(TRACK_LIVE_NS);
  return useCallback((key: TrackLiveKey, params?: Record<string, string | number>) => t(key, params) as string, [t]);
}
