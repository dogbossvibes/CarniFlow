import * as Location from 'expo-location';
import { Alert } from 'react-native';
import i18n from '@/i18n/config';
import { activeFaehrteRecording, isZughundRunActive } from '@/features/zughund/recordingLock';
import { GASSI_NS, type GassiKey } from './i18n';
import { GASSI_LOCATION_TASK } from './model';
import { isWalkRecording } from './recorder';

// Sperre gegen zwei gleichzeitige Standort-Aufnahmen, erweitert um den Spaziergang.
// Rein LESEND: beendet nie eine Aufnahme, ändert und löscht nichts. Fortsetzen einer
// bestehenden Aufnahme wird nie gesperrt (nur Neustarts). Im Zweifel (Abfrage schlägt
// fehl) wird NICHT gesperrt: die Sperre ist ein Komfortschutz.

/** Zeichnet gerade ein Spaziergang auf (Vorder- oder Hintergrund-Standort)? */
export async function isGassiWalkActive(): Promise<boolean> {
  if (isWalkRecording()) return true;
  try { return await Location.hasStartedLocationUpdatesAsync(GASSI_LOCATION_TASK); } catch { return false; }
}

const tg = (key: GassiKey) => i18n.t(key, { ns: GASSI_NS }) as string;
type Nav = { push: (href: never) => void };

/** Hinweis bei Fährte, Mantrailing und Zughund: zuerst den Spaziergang beenden. */
export function alertGassiBusy(router: Nav): void {
  Alert.alert(tg('lockWalkTitle'), tg('lockWalkBody'), [
    { text: tg('lockOk'), style: 'cancel' },
    { text: tg('lockOpenWalk'), onPress: () => router.push('/gassi/run' as never) },
  ]);
}

/** Vor dem Gassi-Start: läuft eine andere Aufnahme? Zeigt den passenden Hinweis und liefert true. */
export async function blockWalkStart(router: Nav): Promise<boolean> {
  const faehrte = await activeFaehrteRecording().catch(() => null);
  if (faehrte) {
    const open = faehrte.target;
    Alert.alert(tg('lockOtherTitle'), tg(faehrte.kind === 'mantrail' ? 'lockMantrailBody' : 'lockFaehrteBody'), [
      { text: tg('lockOk'), style: 'cancel' },
      ...(open ? [{ text: tg('lockOpenRecording'), onPress: () => router.push(open as never) }] : []),
    ]);
    return true;
  }
  if (await isZughundRunActive().catch(() => false)) {
    Alert.alert(tg('lockOtherTitle'), tg('lockZughundBody'), [
      { text: tg('lockOk'), style: 'cancel' },
      { text: tg('lockOpenRecording'), onPress: () => router.push('/zughund' as never) },
    ]);
    return true;
  }
  return false;
}
