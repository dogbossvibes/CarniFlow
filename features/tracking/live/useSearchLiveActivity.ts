import { useEffect, useRef } from 'react';
import { formatElapsed, type SessionActivityContent } from '@/features/live-session/sessionLive';
import { startSearchActivity, stopSearchActivity, updateSearchActivity, type SearchActivityText } from './searchLiveActivity';
import { useTrackLiveT, type TrackLiveKey } from './i18n';

export interface SearchActivityInput {
  dogName: string | null;
  currentM: number | null;
  totalM: number | null;
  distanceM: number;
  found: number;
  objects: number;
  elapsedS: number;
}

function clock(totalSeconds: number): string {
  const sec = Math.max(0, Math.floor(totalSeconds));
  return `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}`;
}

/** Text für Sperrbildschirm/Dynamic Island (rein, getestet). */
export function searchActivityText(
  t: (key: TrackLiveKey, params?: Record<string, string | number>) => string,
  v: SearchActivityInput,
): SearchActivityText {
  const title = v.dogName ? t('searchTitle', { dog: v.dogName }) : t('searchTitleNoDog');
  const common = { found: v.found, objects: v.objects, time: clock(v.elapsedS) };
  const subtitle = v.currentM != null && v.totalM != null && v.totalM > 0
    ? t('searchSubtitle', { ...common, current: Math.round(v.currentM), total: Math.round(v.totalM) })
    : t('searchSubtitleNoTotal', { ...common, distance: Math.round(v.distanceM) });
  return { title, subtitle };
}

/** Inhalt der grossen Anzeige (rein, getestet). Balken = Fortschritt auf der gelegten Fährte. */
export function searchLiveContent(
  t: (key: TrackLiveKey, params?: Record<string, string | number>) => string,
  v: SearchActivityInput,
): SessionActivityContent {
  const hasTotal = v.currentM != null && v.totalM != null && v.totalM > 0;
  const m = Math.max(0, Math.round(hasTotal ? v.currentM! : v.distanceM));
  const objects = v.objects > 0 ? t('bigObjects', { found: v.found, objects: v.objects }) : '';
  return {
    title: v.dogName ? t('bigSearchTitle', { dog: v.dogName }) : t('bigSearchTitleNoDog'),
    value: String(m), unit: 'm', side: objects, detail: '', chip: `${m} m`,
    elapsedS: v.elapsedS, elapsedText: formatElapsed(v.elapsedS), paused: false, pausedLabel: t('bigPaused'),
    progress: hasTotal ? Math.min(1, Math.max(0, v.currentM! / v.totalM!)) : -1,
    progressStart: hasTotal ? t('bigStart') : '', progressEnd: hasTotal ? `${Math.round(v.totalM!)} m` : '', points: [],
  };
}

/**
 * Live-Aktivität während der Absuche (iOS). Läuft, solange `active` wahr ist,
 * und endet beim Beenden oder Verlassen des Screens. Nur Anzeige.
 */
export function useSearchLiveActivity(active: boolean, input: SearchActivityInput): void {
  const t = useTrackLiveT();
  const text = searchActivityText(t, input);
  const rich = searchLiveContent(t, input);
  const textRef = useRef(text);
  const richRef = useRef(rich);
  useEffect(() => { textRef.current = text; richRef.current = rich; });

  useEffect(() => {
    if (!active) return;
    startSearchActivity(textRef.current, richRef.current);
    return () => stopSearchActivity(textRef.current);
  }, [active]);

  useEffect(() => {
    if (active) updateSearchActivity(text, Date.now(), richRef.current);
  }, [active, text.title, text.subtitle]); // eslint-disable-line react-hooks/exhaustive-deps -- nur bei geändertem Text senden
}
