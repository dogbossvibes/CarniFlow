import { Alert, Platform, type AlertButton } from 'react-native';
import { translate } from '@/i18n';

// Android zeigt in Alert.alert höchstens 3 Knöpfe; jeder weitere fehlt
// stillschweigend (react-native Alert: buttons.slice(0, 3)). Dadurch fehlten
// z. B. «Abbrechen», «Zurückziehen» oder ab dem 4. Hund die Hundeauswahl.
//
// showChoiceAlert verhält sich auf iOS (und bei ≤ 3 Knöpfen) exakt wie
// Alert.alert. Auf Android mit mehr Knöpfen blättert es: je 2 Auswahlknöpfe
// plus «Mehr …», auf der letzten Seite die übrigen Knöpfe plus «Abbrechen».
// Zurück-Taste und Tippen daneben schliessen jede Seite wie «Abbrechen».
// Reihenfolge der Auswahl bleibt erhalten; kein Knopf geht verloren.
export function showChoiceAlert(title: string, message: string | undefined, buttons: AlertButton[]): void {
  if (Platform.OS !== 'android' || buttons.length <= 3) {
    Alert.alert(title, message, buttons);
    return;
  }
  const cancel = buttons.find(b => b.style === 'cancel');
  const choices = buttons.filter(b => b !== cancel);
  const options = { cancelable: true, onDismiss: () => cancel?.onPress?.() };

  const page = (start: number) => {
    const rest = choices.slice(start);
    if (rest.length <= (cancel ? 2 : 3)) {
      Alert.alert(title, message, cancel ? [...rest, cancel] : rest, options);
      return;
    }
    Alert.alert(title, message, [
      ...rest.slice(0, 2),
      { text: translate('common.more'), onPress: () => page(start + 2) },
    ], options);
  };
  page(0);
}
