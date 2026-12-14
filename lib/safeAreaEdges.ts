import { useContext } from 'react';
import { Platform } from 'react-native';
import { SafeAreaInsetsContext, type Edge } from 'react-native-safe-area-context';

// Android zeichnet seit Edge-to-Edge (Android 15/16, Ziel-API 35+) die App bis
// unter die Navigationsleiste. Bei 3-Tasten-Navigation ist sie ~48 dp hoch und
// lag z. B. über der Chat-Eingabezeile. Gleichzeitig verkleinert Android das
// Fenster für die Tastatur nicht mehr: ein KeyboardAvoidingView ohne
// `behavior` bleibt unter der Tastatur (Expo-Doku «Keyboard handling»).

/** Bildschirme mit unten fixierter Eingabe/Knopfleiste: auf beiden Plattformen
 *  oben und unten Abstand, damit die Leiste über Navigationsleiste bzw.
 *  iPhone-Home-Balken liegt. */
export const BOTTOM_BAR_SCREEN_EDGES: readonly Edge[] = ['top', 'bottom'];

/** Normale Stapel-Bildschirme (kein Tab): auf Android unten Abstand, damit das
 *  Listenende nicht unter der Navigationsleiste liegt. iOS bleibt unverändert
 *  (Inhalt läuft wie bisher unter den Home-Balken). */
export const STACK_SCREEN_EDGES: readonly Edge[] = Platform.OS === 'android' ? ['top', 'bottom'] : ['top'];

/** KeyboardAvoidingView-Verhalten für beide Plattformen (Edge-to-Edge). */
export const KEYBOARD_AVOIDING_BEHAVIOR = 'padding' as const;

/** Unterer Innenabstand für Leisten und Blätter mit festem Abstand, die bis an
 *  den unteren Bildschirmrand reichen. iOS behält den bisherigen Wert (er war
 *  auf den Home-Balken abgestimmt); Android hält mindestens 16 Punkte Luft über
 *  der Navigationsleiste (3 Tasten ~48 dp, Gestenleiste ~16–24 dp). */
export function bottomPaddingAboveSystemBar(base: number, insetBottom: number): number {
  return Platform.OS === 'android' ? Math.max(base, insetBottom + 16) : base;
}

/** Hook-Variante von {@link bottomPaddingAboveSystemBar}. Ohne
 *  SafeAreaProvider (z. B. in Tests) gilt der Abstand 0 statt eines Absturzes. */
export function useBottomPaddingAboveSystemBar(base: number): number {
  const insets = useContext(SafeAreaInsetsContext);
  return bottomPaddingAboveSystemBar(base, insets?.bottom ?? 0);
}
