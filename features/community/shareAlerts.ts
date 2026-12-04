import { Alert } from 'react-native';

type T = (key: string) => string;

/**
 * Rückfrage beim Löschen einer geteilten Prüfung (Spec 7, A):
 * «Auch die geteilte Karte entfernen?» – Standard ja. true = entfernen.
 */
export function askRemoveSharedCard(t: T): Promise<boolean> {
  return new Promise(resolve => Alert.alert(t('examDeleteShareTitle'), t('examDeleteShareBody'), [
    { text: t('examDeleteShareKeep'), style: 'cancel', onPress: () => resolve(false) },
    { text: t('examDeleteShareYes'), style: 'destructive', isPreferred: true, onPress: () => resolve(true) },
  ], { cancelable: false }));
}
