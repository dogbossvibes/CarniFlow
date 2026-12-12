import { markExternalSpeech } from '@/features/tracking/utils/voiceEvents';

// Kurze Rückmeldung der Sprachsteuerung beim Zughund-Lauf und Mantrailing («Lauf pausiert», Stand).
// Meldet Beginn und Ende an den Echo-Schutz, damit ANYVO sich nicht selbst «hört».
// Nie länger als SAFETY_MS als «spricht» markiert, falls kein Ende gemeldet wird.

type SpeakFn = (text: string, options: { language: string; onDone?: () => void; onStopped?: () => void; onError?: () => void }) => void;
const SAFETY_MS = 15_000;

let Speech: { speak: SpeakFn } | null = null;
try { Speech = require('expo-speech'); } catch { Speech = null; }

export function speakVoiceFeedback(text: string, language: string, speak: SpeakFn | null | undefined = Speech?.speak): void {
  if (!speak || !text) return;
  let ended = false;
  markExternalSpeech(true);
  const end = () => { if (ended) return; ended = true; clearTimeout(safety); markExternalSpeech(false); };
  const safety = setTimeout(end, SAFETY_MS);
  try { speak(text, { language, onDone: end, onStopped: end, onError: end }); } catch { end(); }
}

/** Stand für «Wie weit?»: ganze Minuten, km mit einer Nachkommastelle. */
export function statusParts(distanceM: number, elapsedS: number): { km: string; min: number } {
  return { km: (Math.round(distanceM / 100) / 10).toFixed(1), min: Math.floor(Math.max(0, elapsedS) / 60) };
}
