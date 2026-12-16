import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Location from 'expo-location';
import { Platform } from 'react-native';

// ──────────────────────────────────────────────────────────────────────────
// Android-Eigenheiten beim Start von Spaziergang und Zughund-Lauf. iOS bleibt unverändert.
// ──────────────────────────────────────────────────────────────────────────

/**
 * Standort beobachten. Ist auf Android die «Standortgenauigkeit» (Google) aus, fragt das System danach.
 * Lehnt die Person ab, bricht expo-location ab, obwohl der Standort erlaubt ist. Dann ohne diese Frage
 * nochmals starten: GPS allein reicht. Ist der Standort ganz aus, bleibt es beim Fehler.
 */
export async function watchWalkPosition(
  options: Location.LocationOptions, onLocation: (loc: Location.LocationObject) => void,
): Promise<{ remove: () => void }> {
  try {
    return await Location.watchPositionAsync(options, onLocation);
  } catch (e) {
    if (Platform.OS !== 'android' || !(await Location.hasServicesEnabledAsync().catch(() => false))) throw e;
    return Location.watchPositionAsync({ ...options, mayShowUserSettingsDialog: false }, onLocation);
  }
}

/**
 * Standort für das Wetter. Das Wetter ist Beiwerk und darf nie nach der «Standortgenauigkeit» fragen,
 * sonst kommt diese Android-Frage ein zweites Mal. `mayShowUserSettingsDialog` wirkt nur auf Android.
 */
export async function weatherPosition(): Promise<Location.LocationObject | null> {
  return (await Location.getLastKnownPositionAsync())
    ?? Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced, mayShowUserSettingsDialog: false });
}

const ASKED_KEY = 'anyvo.gassi.notificationAsked.v1';

/**
 * Ab Android 13 ist die laufende Mitteilung (Gassi, Zughund) nur mit Erlaubnis sichtbar. Genau einmal fragen; ein Nein gilt.
 * Achtung: Android meldet «nie gefragt» ebenfalls als 'denied', darum der eigene Merker statt des Status.
 * Wirft nie: die Aufnahme startet in jedem Fall.
 */
export async function askWalkNotificationOnce(): Promise<void> {
  if (Platform.OS !== 'android') return;
  try {
    const Notifications = require('expo-notifications') as typeof import('expo-notifications');
    const now = await Notifications.getPermissionsAsync();
    if (now.granted || !now.canAskAgain || await AsyncStorage.getItem(ASKED_KEY)) return;
    await AsyncStorage.setItem(ASKED_KEY, '1');
    await Notifications.requestPermissionsAsync();
  } catch (e) { console.warn('[gassi] notification permission', e); }
}
