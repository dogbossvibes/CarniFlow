import { useMemo } from 'react';
import { formatKm } from '@/features/zughund/ui';
import { expandedPath, lineM, planProgress, type LatLng, type RoutePlanSnapshot } from './model';
import type { RoutePlansT } from './i18n';

/** Ab so wenig Rest (m) gilt die Strecke als geschafft. */
export const DONE_LEFT_M = 50;

export interface LivePlanView {
  path: LatLng[];
  totalM: number;
  /** Fortschrittsbalken 0..1 (auf der Strecke: Stelle auf der Strecke; daneben: gelaufene Distanz). */
  share: number;
  /** «Plan 4,34 km» */
  planText: string;
  /** «noch ≈ 1,2 km zum Start», «Strecke geschafft» oder null (gerade neben der Strecke). */
  leftText: string | null;
}

/**
 * Fortschritt auf der geplanten Strecke für die Live-Anzeige (reine Anzeige, ändert nichts an
 * der Aufnahme). Bei mehreren passenden Stellen (Hin & zurück, Kreuzung) zählt die, die am
 * besten zur bisher gelaufenen Distanz passt; so springt die Anzeige auf dem Rückweg nicht.
 */
export function useLivePlan(plan: RoutePlanSnapshot | null | undefined, last: { lat: number; lng: number } | null, runM: number, t: RoutePlansT, comma: boolean): LivePlanView | null {
  const path = useMemo(() => (plan ? expandedPath(plan.points, plan.shape) : []), [plan]);
  const totalM = useMemo(() => lineM(path), [path]);
  return useMemo(() => {
    if (!plan || path.length < 2 || totalM <= 0) return null;
    const p = last ? planProgress(path, { latitude: last.lat, longitude: last.lng }, runM) : null;
    const left = p ? Math.max(0, totalM - p.alongM) : null;
    const backToStart = plan.shape !== 'line';
    const leftText = left == null ? null
      : left <= DONE_LEFT_M && runM >= totalM * 0.5 ? t('liveDone')
      : t(backToStart ? 'liveLeftStart' : 'liveLeft', { km: formatKm(left, comma) });
    const share = Math.max(0, Math.min(1, (p ? p.alongM : runM) / totalM));
    return { path, totalM, share, planText: t('livePlan', { km: formatKm(totalM, comma) }), leftText };
  }, [plan, path, totalM, last, runM, t, comma]);
}
