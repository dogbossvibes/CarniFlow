import { prefilledDocumentRoute } from '@/features/sparte-page/components';
import { clearActiveRing, type ActiveRing } from './activeSession';
import { RING_CATEGORY, durationS, summaryLines } from './model';
import { saveRingSession } from './repository';

type T = (key: string, params?: Record<string, string | number>) => string;

/**
 * «Training abschliessen»: Bewertungen als Sitzung speichern (nur wenn es welche gibt),
 * dann das laufende Training leeren und die Trainingsdoku vorbefüllt öffnen.
 * Wirft bei Speicherfehler, bevor etwas geleert wird: Die Bewertungen bleiben erhalten.
 */
export async function finishRing(uid: string, active: ActiveRing, t: T, locale: string | null | undefined) {
  const data = { ...active, endedAt: new Date().toISOString() };
  if (active.results.length > 0) await saveRingSession({ id: active.sessionId, userId: uid, data });
  const note = summaryLines(data, t, locale);
  await clearActiveRing(uid, active.sport);
  return prefilledDocumentRoute({ dogId: active.dogId, discipline: RING_CATEGORY[active.sport], durationSec: durationS(data), note });
}
