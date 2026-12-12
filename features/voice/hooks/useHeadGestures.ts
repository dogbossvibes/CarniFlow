import { useCallback, useEffect, useRef, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';
import {
  addHeadMotionListener, addHeadphoneConnectionListener, getHeadAuthorizationStatus, getHeadphonesConnected,
  isHeadGesturesSupported, requestHeadAccess, startHeadMotion, stopHeadMotion, watchHeadphoneConnection,
  type HeadAuthorizationStatus,
} from '@/modules/anyvo-head-gestures';
import { HeadGestureDetector } from '@/features/voice/services/headGestureDetector';
import { haptic } from '@/lib/haptics';

// Kopfgesten (Nicken = Ja, Kopfschütteln = Nein) für die Rückfrage «… beenden?».
// Mockup kopfgesten/mockup.png (12.12.2026).
//   • Eine Einstellung pro Gerät (gilt für Fährte, Absuche, Mantrail, Zughund).
//     Standard: aus. Gespeichert wird nur «an/aus».
//   • Die Kopfbewegung wird NUR gelesen, solange die Rückfrage offen ist (max. 5 s),
//     nie gespeichert und nie gesendet.
//   • Ohne natives Modul im Build (alle Builds bis iOS 62 / Android 55) ist alles aus.

const KEY = 'anyvo.headGestures.v1';

interface HeadGesturePrefState {
  wanted: boolean | null;          // null = noch nicht geladen
  load: () => void;
  set: (on: boolean) => void;
}

export const useHeadGesturePrefStore = create<HeadGesturePrefState>((set, get) => ({
  wanted: null,
  load: () => {
    if (get().wanted !== null) return;
    AsyncStorage.getItem(KEY)
      .then(v => { if (get().wanted === null) set({ wanted: v === '1' }); })
      .catch(() => { if (get().wanted === null) set({ wanted: false }); });
  },
  set: (on) => {
    set({ wanted: on });
    void AsyncStorage.setItem(KEY, on ? '1' : '0').catch(() => undefined);
  },
}));

export type HeadGestureSetupState = {
  /** Kann es dieser Build + dieses Gerät überhaupt? Sonst Schalter nicht zeigen. */
  supported: boolean;
  wanted: boolean;
  connected: boolean | null;
  authorization: HeadAuthorizationStatus;
  /** Einschalten fragt (iOS) einmal nach «Bewegung & Fitness». */
  setWanted: (on: boolean) => Promise<void>;
};

/** Für den Schalter vor dem Start (in der Sprachsteuerungs-Karte). */
export function useHeadGestureSetup(): HeadGestureSetupState {
  const supported = isHeadGesturesSupported();
  const wanted = useHeadGesturePrefStore(st => st.wanted) === true;
  const load = useHeadGesturePrefStore(st => st.load);
  const save = useHeadGesturePrefStore(st => st.set);
  const [connected, setConnected] = useState<boolean | null>(() => (supported ? getHeadphonesConnected() : null));
  const [authorization, setAuthorization] = useState<HeadAuthorizationStatus>(() => (supported ? getHeadAuthorizationStatus() : 'denied'));

  useEffect(() => { if (supported) load(); }, [supported, load]);
  useEffect(() => {
    if (!supported) return;
    watchHeadphoneConnection(true);
    const sub = addHeadphoneConnectionListener(e => setConnected(e.connected));
    return () => { sub.remove(); watchHeadphoneConnection(false); };
  }, [supported]);

  // Eingeschaltet, aber beim Einschalten waren keine AirPods da (iOS fragt dann evtl. noch
  // nicht): sobald sie verbunden sind, einmal nach der Erlaubnis fragen — vor der Aufnahme,
  // nie mitten in einer Rückfrage.
  useEffect(() => {
    if (!supported || !wanted || connected !== true || authorization !== 'notDetermined') return;
    let alive = true;
    void requestHeadAccess().then(st => { if (alive) setAuthorization(st); });
    return () => { alive = false; };
  }, [supported, wanted, connected, authorization]);

  const setWanted = useCallback(async (on: boolean) => {
    if (!on) { save(false); return; }
    save(true);
    const status = await requestHeadAccess();
    setAuthorization(status);
    // Abgelehnt: Schalter wieder aus, die Karte zeigt, wo man es erlaubt.
    if (status === 'denied' || status === 'restricted') save(false);
  }, [save]);

  return { supported, wanted: supported && wanted, connected, authorization, setWanted };
}

export type HeadGestureAnswerState = {
  /** Kopfgesten sind für diese Rückfrage aktiv (Schalter an, erlaubt, Modul da). */
  active: boolean;
  /** Erstes Nicken erkannt, noch einmal nicken. */
  partial: boolean;
};

/**
 * Hört während einer offenen Rückfrage auf Kopfgesten.
 * Nicken (zweimal) → onYes, Kopfschütteln → onNo. Jeder Rückruf höchstens einmal pro Rückfrage.
 */
export function useHeadGestureAnswer({ open, onYes, onNo }: { open: boolean; onYes: () => void; onNo: () => void }): HeadGestureAnswerState {
  const supported = isHeadGesturesSupported();
  const wanted = useHeadGesturePrefStore(st => st.wanted) === true;
  const load = useHeadGesturePrefStore(st => st.load);
  const [partial, setPartial] = useState(false);
  const yesRef = useRef(onYes);
  const noRef = useRef(onNo);
  useEffect(() => { yesRef.current = onYes; noRef.current = onNo; }, [onYes, onNo]);

  useEffect(() => { if (supported) load(); }, [supported, load]);

  // Nur mit bereits erteilter Erlaubnis starten: kein iOS-Dialog mitten in der Rückfrage.
  const active = open && supported && wanted && getHeadAuthorizationStatus() === 'authorized';

  useEffect(() => {
    if (!active) return;
    let alive = true;
    const detector = new HeadGestureDetector();
    const sub = addHeadMotionListener(sample => {
      if (!alive) return;
      const ev = detector.push(sample);
      if (ev === 'nod_partial') { setPartial(true); haptic.selection(); }
      else if (ev === 'nod') { alive = false; haptic.success(); yesRef.current(); }
      else if (ev === 'shake') { alive = false; haptic.selection(); noRef.current(); }
    });
    void startHeadMotion().then(ok => { if (!ok) alive = false; });
    return () => {
      alive = false;
      sub.remove();
      void stopHeadMotion();
      setPartial(false);
    };
  }, [active]);

  return { active, partial };
}
