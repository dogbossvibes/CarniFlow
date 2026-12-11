import { Alert } from 'react-native';
import { useRouter } from 'expo-router';
import { SUPPORT_EMAIL } from '@/constants/support';
import { AnyvoButton } from '@/components/ui/AnyvoButton';
import { openLink } from '@/lib/openLink';
import { useClubHubT } from './i18n';
import { useClubPackages } from './clubStore';

/** «Verein anmelden» per Mail (Gratis-Aktion, oder solange der Store-Kauf nicht verfügbar ist). */
export function useRegisterByMail() {
  const t = useClubHubT();
  return () => {
    const url = `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(t('mailSubject'))}&body=${encodeURIComponent(t('mailBody'))}`;
    void openLink(url).then(ok => { if (!ok) Alert.alert(t('register'), t('mailFallback', { email: SUPPORT_EMAIL })); });
  };
}

/**
 * Kauf des Vereins-Abos im Vereinshub (Leerseite und «noch nicht freigeschaltet»), Spec 6 B3.
 * Mit Vereinsprodukten im Store: «Vereins-Abo starten» öffnet das Kaufblatt; ohne Gruppe fragt es
 * nach dem Vereinsnamen. Ohne Store-Produkte bleibt «Verein anmelden» per Mail (kein Bezahlweg
 * ausserhalb der Stores). groupId = bestehende Gruppe, die freigeschaltet werden soll (sonst null).
 */
export function ClubPurchaseEntry({ groupId, groupTitle, compact, buyLabel }: { groupId: string | null; groupTitle?: string; compact?: boolean; buyLabel?: string }) {
  const t = useClubHubT();
  const router = useRouter();
  const register = useRegisterByMail();
  const { packages } = useClubPackages();
  if (packages.length > 0) {
    const buy = () => router.push({ pathname: '/club-purchase', params: groupId ? { groupId, title: groupTitle ?? '' } : {} } as never);
    return <AnyvoButton style={compact ? { flex: 1 } : undefined} label={buyLabel ?? t('buyStart')} icon="card-outline" onPress={buy} />;
  }
  return <AnyvoButton style={compact ? { flex: 1 } : undefined} label={t('register')} icon="mail-outline" onPress={register} />;
}
