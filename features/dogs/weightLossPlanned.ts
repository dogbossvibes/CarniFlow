import AsyncStorage from '@react-native-async-storage/async-storage';

// «Abnehmen ist geplant» (12.12.2026): blendet den Hinweis bei starker Abnahme aus.
// Reine Anzeige-Einstellung auf diesem Gerät, pro Person und Hund. Ändert und
// löscht keine Messungen; ohne Eintrag (Standard) wird der Hinweis gezeigt.
const keyFor = (userId: string, dogId: string) => `anyvo.weightLossPlanned.v1.${userId}.${dogId}`;

export async function getWeightLossPlanned(userId: string, dogId: string): Promise<boolean> {
  try { return (await AsyncStorage.getItem(keyFor(userId, dogId))) === '1'; } catch { return false; }
}

export async function setWeightLossPlanned(userId: string, dogId: string, planned: boolean): Promise<void> {
  if (planned) await AsyncStorage.setItem(keyFor(userId, dogId), '1');
  else await AsyncStorage.removeItem(keyFor(userId, dogId));
}
