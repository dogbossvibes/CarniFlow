import { confirmationKey, type FieldVoiceEffect } from '@/features/voice/services/fieldVoiceController';
import type { MarkKind } from './model';

// Zuordnung Sprachwirkung → Aktion beim Spaziergang. Rein und testbar.
// Ausgeführt wird jede Aktion vom Screen mit DERSELBEN Funktion wie die Taste
// (Pipi/Kot-Knopf, Pause-Knopf, «Halten zum Beenden»). «Stopp» beendet nie sofort.

export type WalkVoiceStep =
  | { run: 'mark'; mark: MarkKind }
  | { run: 'pause'; speakKey: string }
  | { run: 'resume'; speakKey: string }
  | { run: 'status' }
  | { run: 'ask_end'; speakKey: string }
  | { run: 'end_cancelled'; speakKey: string }
  | { run: 'finish' }
  | { run: 'none' };

export function walkVoiceStep(effect: FieldVoiceEffect): WalkVoiceStep {
  switch (effect.kind) {
    case 'control':
      if (effect.command.type === 'MARK') return { run: 'mark', mark: effect.command.mark };
      if (effect.command.type === 'PAUSE') return { run: 'pause', speakKey: confirmationKey(effect)!.key };
      if (effect.command.type === 'RESUME') return { run: 'resume', speakKey: confirmationKey(effect)!.key };
      return { run: 'status' };
    case 'ask_end':
      return { run: 'ask_end', speakKey: confirmationKey(effect)!.key };
    case 'end_cancelled':
      return { run: 'end_cancelled', speakKey: confirmationKey(effect)!.key };
    case 'end_confirmed':
      return { run: 'finish' };
    default:
      return { run: 'none' };
  }
}
