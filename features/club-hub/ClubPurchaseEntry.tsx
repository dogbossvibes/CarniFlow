import { Alert } from 'react-native';
import { SUPPORT_EMAIL } from '@/constants/support';
import { AnyvoButton } from '@/components/ui/AnyvoButton';
import { openLink } from '@/lib/openLink';
import { useClubHubT } from './i18n';

/**
 * Platzhalter für den Kauf des Vereins-Abos im Vereinshub (Leerseite und «noch nicht freigeschaltet»).
 * Übergang: «Verein anmelden» öffnet eine Mail, ohne Preis und ohne Bezahlweg ausserhalb der Stores.
 * Spec 6 Teil B3 ersetzt den Inhalt durch den Store-Kauf (Stufe, monatlich/jährlich, Store-Preis).
 * groupId = bestehende Gruppe, die freigeschaltet werden soll (sonst null).
 */
export function ClubPurchaseEntry({ groupId: _groupId, compact }: { groupId: string | null; compact?: boolean }) {
  const t = useClubHubT();
  const register = () => {
    const url = `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(t('mailSubject'))}&body=${encodeURIComponent(t('mailBody'))}`;
    void openLink(url).then(ok => { if (!ok) Alert.alert(t('register'), t('mailFallback', { email: SUPPORT_EMAIL })); });
  };
  return <AnyvoButton style={compact ? { flex: 1 } : undefined} label={t('register')} icon="mail-outline" onPress={register} />;
}
