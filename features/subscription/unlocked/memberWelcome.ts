import AsyncStorage from '@react-native-async-storage/async-storage';
import { memberWelcomeKey } from './model';

/** true genau einmal pro Konto und Gruppe; merkt sich das sofort (nur auf dem Gerät, keine Daten am Server). */
export async function takeMemberWelcome(userId: string, groupId: string): Promise<boolean> {
  const key = memberWelcomeKey(userId, groupId);
  try {
    if (await AsyncStorage.getItem(key)) return false;
    await AsyncStorage.setItem(key, '1');
    return true;
  } catch {
    return false;
  }
}
