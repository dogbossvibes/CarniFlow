// Höchstens ein Export pro 10 Minuten und Gerät. Schützt vor versehentlichem Mehrfachstart
// (grosse Downloads, Akku, Server-Last). Gezählt wird nur ein fertiger Export.
import AsyncStorage from '@react-native-async-storage/async-storage';

export const COOLDOWN_MS = 10 * 60 * 1000;
const KEY = 'data_export_last_finished_at';

/** Zeitpunkt (ms), ab dem wieder exportiert werden darf, oder null. */
export async function cooldownUntil(now = Date.now()): Promise<number | null> {
  const raw = await AsyncStorage.getItem(KEY);
  const last = raw ? Number(raw) : NaN;
  if (!Number.isFinite(last) || last > now) return null;
  const until = last + COOLDOWN_MS;
  return until > now ? until : null;
}

export async function markExportFinished(now = Date.now()): Promise<void> {
  await AsyncStorage.setItem(KEY, String(now));
}
