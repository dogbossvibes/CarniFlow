import { Share, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { C } from '@/constants/colors';
import { AnyvoButton } from '@/components/ui/AnyvoButton';

// Anleitungen weitergeben (Mockup kunden-anleitungen/mockup/anleitungen-teilen.png).
// Geteilt wird nur ein Link auf die Webseite legal-web/anleitungen.html, keine Daten aus der App.

/** Ein Abschnitt der Webseite anyvo.app/anleitungen, gleiche ids wie dort. */
export type GuideShareId =
  | 'verein-leitung' | 'verein-mitglied'
  | 'trainer-trainerin' | 'trainer-kundin'
  | 'betreuung-abgeben' | 'betreuung-betreuen';

export const GUIDE_WEB_URL = 'https://anyvo.app/anleitungen';

export function guideShareLink(id: GuideShareId): string {
  return `${GUIDE_WEB_URL}#${id}`;
}

/** Text fürs Teilen-Blatt: Überschrift der Anleitung, darunter der Link. */
export function guideShareMessage(title: string, id: GuideShareId): string {
  return `${title}:\n${guideShareLink(id)}`;
}

/** Öffnet das Teilen-Blatt des Systems. Abbrechen ist kein Fehler. */
export async function shareGuide(title: string, id: GuideShareId): Promise<void> {
  try {
    await Share.share({ message: guideShareMessage(title, id) });
  } catch {
    // Teilen-Blatt nicht verfügbar oder abgebrochen: nichts zu tun.
  }
}

/** Rundes Teilen-Symbol für den Kopf der Anleitung. */
export function GuideShareHeaderButton({ label, onPress, testID }: { label: string; onPress: () => void; testID?: string }) {
  return (
    <TouchableOpacity style={s.icon} onPress={onPress} accessibilityRole="button" accessibilityLabel={label} testID={testID}>
      <Ionicons name="share-outline" size={20} color={C.trackPrimary} />
    </TouchableOpacity>
  );
}

/** Karte «Anleitung weitergeben» unter den Schritten. */
export function GuideShareCard({ title, text, button, onPress, testID }: {
  title: string; text: string; button: string; onPress: () => void; testID?: string;
}) {
  return (
    <View style={s.card} testID={testID}>
      <Text style={s.title}>{title}</Text>
      <Text style={s.text}>{text}</Text>
      <AnyvoButton style={{ marginTop: 10 }} label={button} icon="share-outline" variant="secondary" onPress={onPress} />
    </View>
  );
}

const s = StyleSheet.create({
  icon: { width: 48, height: 48, borderRadius: 12, borderWidth: 1, borderColor: C.trackPrimary, backgroundColor: C.accentDim, alignItems: 'center', justifyContent: 'center' },
  card: { marginTop: 6, borderRadius: 14, borderWidth: 1, borderColor: C.trackPrimary, backgroundColor: C.accentDim, padding: 14 },
  title: { color: C.trackText, fontSize: 15, fontWeight: '800' },
  text: { color: C.trackTextSec, fontSize: 13, lineHeight: 19, marginTop: 4 },
});
