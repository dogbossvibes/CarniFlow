import { useCallback, useEffect, useRef } from 'react';
import { confirmHoldAlternative, HOLD_ACCESSIBILITY_ACTIONS, useTapInsteadOfHold } from '@/features/tracking/holdAlternative';

export const HOLD_ACTION_DELAY_MS = 1800;

type HoldActionHandlers = {
  onPress: () => void;
  onPressIn: () => void;
  onPressOut: () => void;
  /** Bedienungshilfen: «aktivieren» öffnet eine Rückfrage (siehe holdAlternative.ts). */
  accessibilityActions: { name: 'activate' }[];
  onAccessibilityAction: (e: { nativeEvent: { actionName: string } }) => void;
};

// Explicit timer-based hold: this avoids relying on the platform Pressable
// long-press responder while keeping short taps inert.
// Ausnahme (Barrierefreiheit): Mit «Tippen statt Halten» im Profil oder über eine
// Bedienungshilfe («aktivieren») öffnet ein Tipp eine Rückfrage; erst deren Bestätigung
// löst aus. Ohne Einstellung bleibt ein kurzer Tipp wirkungslos.
export function useHoldAction(action: () => void, delayMs = HOLD_ACTION_DELAY_MS, options: { confirmTitle?: string } = {}): HoldActionHandlers {
  const tapInstead = useTapInsteadOfHold();
  const titleRef = useRef(options.confirmTitle);
  useEffect(() => { titleRef.current = options.confirmTitle; }, [options.confirmTitle]);
  const actionRef = useRef(action);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const triggeredRef = useRef(false);

  useEffect(() => { actionRef.current = action; }, [action]);

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const onPressIn = useCallback(() => {
    clearTimer();
    triggeredRef.current = false;
    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      if (triggeredRef.current) return;
      triggeredRef.current = true;
      actionRef.current();
    }, delayMs);
  }, [clearTimer, delayMs]);

  const onPressOut = useCallback(() => {
    if (!triggeredRef.current) clearTimer();
  }, [clearTimer]);

  useEffect(() => clearTimer, [clearTimer]);

  const askInstead = useCallback(() => {
    confirmHoldAlternative(() => {
      if (triggeredRef.current) return;
      triggeredRef.current = true;
      clearTimer();
      actionRef.current();
    }, titleRef.current);
  }, [clearTimer]);

  const onPress = useCallback(() => { if (tapInstead && !triggeredRef.current) askInstead(); }, [tapInstead, askInstead]);

  // Eigener Callback statt holdAccessibilityProps(askInstead) im Render: askInstead liest Refs,
  // und ein Aufruf mit diesem Callback während des Renderns verletzt react-hooks/refs (React Compiler).
  const onAccessibilityAction = useCallback((e: { nativeEvent: { actionName: string } }) => {
    if (e.nativeEvent.actionName === 'activate') askInstead();
  }, [askInstead]);

  return { onPress, onPressIn, onPressOut, accessibilityActions: HOLD_ACCESSIBILITY_ACTIONS, onAccessibilityAction };
}
