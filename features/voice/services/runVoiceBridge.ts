import { confirmationKey, type FieldVoiceEffect } from './fieldVoiceController';

// Zuordnung Sprachwirkung → Aktion beim ZUGHUND-LAUF und beim MANTRAILING. Rein und testbar.
// Ausgeführt wird jede Aktion vom Screen mit DERSELBEN Funktion wie die Taste
// (Pause-Knopf → setPaused, «Halten zum Beenden» → stop/endDog) – kein eigener Datenweg.
// «Ende» beendet nie sofort: erst «Ja» (oder Antippen in der Rückfrage) beendet.

export type RunVoiceStep =
  | { run: 'pause'; speakKey: string }
  | { run: 'resume'; speakKey: string }
  | { run: 'status' }
  | { run: 'ask_end'; speakKey: string }
  | { run: 'end_cancelled'; speakKey: string }
  | { run: 'finish'; speakKey: string }
  | { run: 'none' };

export function runVoiceStep(effect: FieldVoiceEffect): RunVoiceStep {
  switch (effect.kind) {
    case 'control':
      if (effect.command.type === 'PAUSE') return { run: 'pause', speakKey: confirmationKey(effect)!.key };
      if (effect.command.type === 'RESUME') return { run: 'resume', speakKey: confirmationKey(effect)!.key };
      return { run: 'status' };
    case 'ask_end':
      return { run: 'ask_end', speakKey: confirmationKey(effect)!.key };
    case 'end_cancelled':
      return { run: 'end_cancelled', speakKey: confirmationKey(effect)!.key };
    case 'end_confirmed':
      return { run: 'finish', speakKey: 'voiceField.ended' };
    default:
      return { run: 'none' };   // Fährtenbefehle, Rückgängig: beim Lauf ohne Wirkung
  }
}

/** Mantrailing: nur «Ende» → Rückfrage → «Ja». */
export function trailVoiceStep(effect: FieldVoiceEffect): RunVoiceStep {
  const step = runVoiceStep(effect);
  return step.run === 'pause' || step.run === 'resume' || step.run === 'status' ? { run: 'none' } : step;
}

/** Training: «Pause», «Weiter», «Training beenden» → Rückfrage → «Ja». Kein «Wie weit?». */
export function trainingVoiceStep(effect: FieldVoiceEffect): RunVoiceStep {
  const step = runVoiceStep(effect);
  return step.run === 'status' ? { run: 'none' } : step;
}
