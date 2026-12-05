import * as Location from 'expo-location';
import { Alert } from 'react-native';
import i18n from '@/i18n/config';
import { TRACK_LOCATION_TASK } from '@/features/tracking/native/backgroundLocationTask';
import { SEARCH_KEEPALIVE_TASK } from '@/features/tracking/native/searchKeepalive';
import { useActiveFaehrten } from '@/features/tracking/store/activeFaehrten';
import { reopenTarget } from '@/features/tracking/store/activeFaehrtenModel';
import { ZUGHUND_NS, type ZughundKey } from './i18n';
import { isRecording, ZUGHUND_LOCATION_TASK } from './recorder';

// ──────────────────────────────────────────────────────────────────────────
// Sperre gegen zwei gleichzeitige Standort-Aufzeichnungen (Zughund-Lauf und
// Fährte/Mantrailing). Zwei Aufnahmen parallel können sich auf Android stören.
//
// Rein LESEND: Hier wird nie eine Aufnahme beendet, nie ein Status geändert und
// nie ein Eintrag geschrieben oder gelöscht. Fortsetzen einer bestehenden
// Aufnahme wird nie gesperrt (nur Neustarts), damit keine Daten liegen bleiben.
// Im Zweifel (Abfrage schlägt fehl) wird NICHT gesperrt: die Sperre ist ein
// Komfortschutz und darf keinen Start dauerhaft verhindern.
// ──────────────────────────────────────────────────────────────────────────

export interface FaehrteBusy {
  kind: 'faehrte' | 'mantrail';
  /** Weg zur laufenden Aufnahme (null = nur der Standort-Task läuft, kein Eintrag bekannt). */
  target: string | null;
}

const started = (task: string) => Location.hasStartedLocationUpdatesAsync(task).catch(() => false);

/** Läuft gerade eine Fährten- oder Mantrail-Aufzeichnung (Legen oder Absuche)? */
export async function activeFaehrteRecording(): Promise<FaehrteBusy | null> {
  try {
    const reg = useActiveFaehrten.getState();
    if (!reg.hydrated) await reg.hydrate();
    const entry = Object.values(useActiveFaehrten.getState().byDog)
      .find(e => e.status === 'laying' || e.status === 'searching');
    if (entry) return { kind: entry.kind === 'mantrail' ? 'mantrail' : 'faehrte', target: reopenTarget(entry) };
  } catch { /* Speicher nicht lesbar → nur Standort-Tasks prüfen */ }
  if (await started(TRACK_LOCATION_TASK) || await started(SEARCH_KEEPALIVE_TASK)) return { kind: 'faehrte', target: null };
  return null;
}

/** Zeichnet gerade ein Zughund-Lauf auf (Vorder- oder Hintergrund-Standort)? */
export async function isZughundRunActive(): Promise<boolean> {
  if (isRecording()) return true;
  return started(ZUGHUND_LOCATION_TASK);
}

const tz = (key: ZughundKey) => i18n.t(key, { ns: ZUGHUND_NS }) as string;
type Nav = { push: (href: never) => void };

/** Hinweis im Zughund-Start: zuerst die laufende Fährte/den Mantrail beenden. */
export function alertFaehrteBusy(busy: FaehrteBusy, router: Nav): void {
  const open = busy.target;
  Alert.alert(tz('lock.faehrteTitle'), tz(busy.kind === 'mantrail' ? 'lock.mantrailBody' : 'lock.faehrteBody'), [
    { text: tz('lock.ok'), style: 'cancel' },
    ...(open ? [{ text: tz('lock.openRecording'), onPress: () => router.push(open as never) }] : []),
  ]);
}

/** Hinweis im Fährten-/Mantrail-Start: zuerst den Zughund-Lauf beenden. */
export function alertZughundBusy(router: Nav): void {
  Alert.alert(tz('lock.zughundTitle'), tz('lock.zughundBody'), [
    { text: tz('lock.ok'), style: 'cancel' },
    { text: tz('lock.openZughund'), onPress: () => router.push('/zughund' as never) },
  ]);
}
