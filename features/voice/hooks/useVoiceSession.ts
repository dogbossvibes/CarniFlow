import { useCallback, useEffect, useState } from 'react';
import { useFieldVoiceControl } from './useFieldVoiceControl';
import { useVoiceControlPreference } from './useVoiceControlPreference';
import type { FieldVoiceMode } from '@/features/voice/services/fieldVoiceCommands';
import type { FieldVoiceEffect } from '@/features/voice/services/fieldVoiceController';

// Sprachsteuerung für Zughund-Lauf und Mantrailing: Schalter vor dem Start (gemerkt pro Gerät),
// Zuhören nur während `active` (Aufnahme läuft), Ende-Rückfrage als Anzeige.
// Die Wirkung (Pause, Beenden …) führt der Screen selbst mit der Funktion der Taste aus.

export function useVoiceSession(mode: FieldVoiceMode, active: boolean, onEffect: (effect: FieldVoiceEffect) => void) {
  const control = useFieldVoiceControl(mode, onEffect);
  const pref = useVoiceControlPreference(mode);
  const [askingEndRaw, setAskingEnd] = useState(false);
  // Ausserhalb der Aufnahme nie eine offene Rückfrage zeigen.
  const askingEnd = active && askingEndRaw;
  const listening = control.status === 'listening' || control.status === 'starting';
  const { enable, disable, status } = control;

  // Gemerkt «an»: mit der Aufnahme einschalten; ausserhalb der Aufnahme immer aus.
  useEffect(() => {
    if (!active) { disable(); return; }
    if (pref.wanted && status === 'off') void enable();
  }, [active, pref.wanted, status, enable, disable]);

  /** Mikrofon-Knopf während der Aufnahme. */
  const toggle = useCallback(() => {
    if (listening) { disable(); pref.save(false); return; }
    pref.save(true);
    void enable();
  }, [listening, disable, enable, pref]);

  /** Antwort auf die Rückfrage per Antippen: Sprach-«Ja» danach wirkungslos. */
  const closeEndAsk = useCallback(() => { setAskingEnd(false); control.cancelPendingEnd(); }, [control]);

  return {
    status, listening, offline: control.offline, available: control.available,
    wanted: pref.wanted === true, setWanted: pref.save, toggle,
    askingEnd, setAskingEnd, closeEndAsk,
  };
}
