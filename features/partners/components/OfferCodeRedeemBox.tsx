import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { C } from '@/constants/colors';
import { usePartnerT } from '../i18n';

// «Code einlösen» auf der Abo-Seite (Mockup pokusa/mockup-pokusa.png, C).
// Was beim Tippen passiert, entscheidet die Abo-Seite (Apple-Fenster bzw. Google-Hinweis).
export function OfferCodeRedeemBox({ onPress, disabled }: { onPress: () => void; disabled?: boolean }) {
  const pt = usePartnerT();
  return (
    <View style={s.box}>
      <TouchableOpacity onPress={onPress} disabled={disabled} style={s.btn} activeOpacity={0.8}
        accessibilityRole="button" accessibilityLabel={pt('redeemCode')} accessibilityState={{ disabled: !!disabled }}>
        <Ionicons name="ticket-outline" size={17} color={C.white} />
        <Text style={s.txt}>{pt('redeemCode')}</Text>
      </TouchableOpacity>
      <Text style={s.hint}>{pt('redeemHint')}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  box: { marginTop: 8, gap: 6 },
  btn: { minHeight: 48, borderRadius: 14, borderWidth: 1, borderColor: C.borderLight, backgroundColor: C.cardAlt, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  txt: { color: C.white, fontSize: 14.5, fontWeight: '800' },
  hint: { color: C.muted, fontSize: 12, lineHeight: 17, textAlign: 'center', paddingHorizontal: 8 },
});
