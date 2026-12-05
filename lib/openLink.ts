import { Alert, Linking } from 'react-native';
import { translate } from '@/i18n';

// Öffnet einen externen Link (Web, Telefon, Mail). Schlägt das fehl – z. B.
// auf Geräten ohne Browser (Sentry REACT-NATIVE-C: «Unable to open URL:
// https://anyvo.app/agb») –, sieht die Person einen Hinweis mit der Adresse,
// statt dass der Knopf stumm bleibt. Wirft nie.
export async function openLink(url: string): Promise<boolean> {
  try {
    await Linking.openURL(url);
    return true;
  } catch {
    Alert.alert(translate('knowledge.source.openFailed'), url.replace(/^(mailto|tel):/, ''));
    return false;
  }
}
