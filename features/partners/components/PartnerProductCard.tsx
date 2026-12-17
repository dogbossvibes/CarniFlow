import { Image, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { C } from '@/constants/colors';
import { usePartnerT } from '../i18n';
import type { PartnerOffer, PartnerProduct } from '../offers';
import { AdLabel, partnerStyles } from './PartnerOfferCard';

// «Tipp für Sporthunde»: Pure Sports ReBoost (Mockup pokusa/mockup-produkt.png, A).
// Nur neutrale Beschreibung, keine Wirk- oder Leistungsversprechen.
export function PartnerProductCard({ offer, product, onOpen }: { offer: PartnerOffer; product: PartnerProduct; onOpen: () => void }) {
  const pt = usePartnerT();
  return (
    <View style={partnerStyles.card}>
      <View style={s.head}>
        <Text style={s.heading}>{pt('productHeading')}</Text>
        <AdLabel />
      </View>
      <View style={s.row}>
        <Image source={product.logo} style={s.logo} accessible accessibilityLabel={product.name} accessibilityIgnoresInvertColors />
        <View style={s.flex}>
          <Text style={s.name}>{product.name}</Text>
          <Text style={s.desc}>{pt('reboostDesc')}</Text>
          <Text style={s.code}>{pt('withCode', { percent: offer.percent, code: offer.code })}</Text>
        </View>
      </View>
      <TouchableOpacity style={s.btn} onPress={onOpen} activeOpacity={0.85} accessibilityRole="link" accessibilityLabel={`${pt('openProduct')}: ${product.name}`}>
        <Text style={s.btnTxt}>{pt('openProduct')}</Text>
        <Ionicons name="open-outline" size={15} color={C.white} />
      </TouchableOpacity>
      <Text style={s.note}>{pt('productNote', { name: offer.name })}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  heading: { flex: 1, color: C.textMuted, fontSize: 12, fontWeight: '800', letterSpacing: 1 },
  row: { flexDirection: 'row', gap: 12, alignItems: 'center' },
  flex: { flex: 1 },
  logo: { width: 84, height: 84, borderRadius: 14 },
  name: { color: C.white, fontSize: 16, fontWeight: '800' },
  desc: { color: C.textMuted, fontSize: 12.5, lineHeight: 17, marginTop: 3 },
  code: { color: C.accent, fontSize: 13, fontWeight: '800', marginTop: 6 },
  btn: { minHeight: 46, borderRadius: 14, borderWidth: 1, borderColor: C.borderLight, backgroundColor: C.cardAlt, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  btnTxt: { color: C.white, fontWeight: '800', fontSize: 14.5 },
  note: { color: C.textMuted, fontSize: 11.5, lineHeight: 16 },
});
