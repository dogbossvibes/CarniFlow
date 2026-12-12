import { useSyncExternalStore } from 'react';
import { Alert } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { translate } from '@/i18n';

// «Tippen statt Halten» (Barrierefreiheit, 12.12.2026).
// Halten-Knöpfe (Stopp, Beenden, Entsperren) reagieren normalerweise nur auf echtes Halten,
// damit nichts aus Versehen in der Tasche passiert. Wer mit Augen-, Schalter- oder
// Sprachsteuerung bedient, kann nicht halten. Darum gibt es zwei Wege, die beide zuerst
// nachfragen und erst nach «Beenden»/Bestätigen auslösen:
//   1) Bedienungshilfen (VoiceOver, TalkBack, Schalterzugriff, Voice Access): die Aktion
//      «aktivieren» öffnet die Rückfrage (immer, ohne Einstellung).
//   2) Einstellung im Profil: ein normales Antippen öffnet die Rückfrage.
// Gespeichert wird nur «an/aus» auf dem Gerät.

const KEY = 'anyvo.tapInsteadOfHold.v1';
let value = false;
let loaded = false;
const listeners = new Set<() => void>();

function load() {
  if (loaded) return;
  loaded = true;
  AsyncStorage.getItem(KEY)
    .then(v => { if (v === '1' && !value) { value = true; listeners.forEach(l => l()); } })
    .catch(() => undefined);
}

export function getTapInsteadOfHold(): boolean { load(); return value; }

export function setTapInsteadOfHold(on: boolean) {
  loaded = true;
  value = on;
  listeners.forEach(l => l());
  void AsyncStorage.setItem(KEY, on ? '1' : '0').catch(() => undefined);
}

function subscribe(cb: () => void) { load(); listeners.add(cb); return () => { listeners.delete(cb); }; }

export function useTapInsteadOfHold(): boolean {
  return useSyncExternalStore(subscribe, getTapInsteadOfHold, getTapInsteadOfHold);
}

/** Rückfrage statt Halten. Löst `action` erst nach Bestätigung aus. */
export function confirmHoldAlternative(action: () => void, title?: string) {
  Alert.alert(title || translate('holdAlt.title'), translate('holdAlt.body'), [
    { text: translate('common.cancel'), style: 'cancel' },
    { text: translate('holdAlt.confirm'), style: 'destructive', onPress: action },
  ]);
}

/** Bedienungshilfen-Aktion «aktivieren» (stabil, damit Pressables nicht neu rendern). */
export const HOLD_ACCESSIBILITY_ACTIONS: { name: 'activate' }[] = [{ name: 'activate' }];

/** Für Bedienungshilfen: «aktivieren» öffnet die Rückfrage. Zum Ausbreiten auf einen Pressable. */
export function holdAccessibilityProps(onActivate: () => void) {
  return {
    accessibilityActions: HOLD_ACCESSIBILITY_ACTIONS,
    onAccessibilityAction: (e: { nativeEvent: { actionName: string } }) => { if (e.nativeEvent.actionName === 'activate') onActivate(); },
  };
}

/** Nur für Tests. */
export function __resetTapInsteadOfHoldForTests() { value = false; loaded = true; listeners.clear(); }
