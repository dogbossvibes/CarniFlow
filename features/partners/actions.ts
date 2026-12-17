import { Linking } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { trackUsage } from '@/lib/usageStats';
import { withUtm } from './offers';

// Link zum Partner öffnen bzw. Code kopieren. Gezählt wird nur anonym und nur
// mit Einwilligung (trackUsage prüft das selbst). Wirft nie.

export async function openPartnerLink(url: string, content: string, detail: 'partner_shop' | 'partner_product'): Promise<boolean> {
  void trackUsage('feature_used', detail);
  try {
    await Linking.openURL(withUtm(url, content));
    return true;
  } catch {
    return false;
  }
}

export async function copyPartnerCode(code: string): Promise<boolean> {
  void trackUsage('feature_used', 'partner_copy');
  try {
    await Clipboard.setStringAsync(code);
    return true;
  } catch {
    return false;
  }
}
