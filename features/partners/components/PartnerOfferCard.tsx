import { Image, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { C } from '@/constants/colors';
import { usePartnerT } from '../i18n';
import type { PartnerOffer } from '../offers';

export function AdLabel({ short = false }: { short?: boolean }) {
  const pt = usePartnerT();
  return <View style={s.ad}><Text style={s.adTxt} maxFontSizeMultiplier={1.4}>{pt(short ? 'adShort' : 'adLabel')}</Text></View>;
}

interface Props {
  offer: PartnerOffer;
  validUntil: string;
  onCopy: () => void;
  onOpenShop: () => void;
}

// Karte «Pokusa: 15 % mit Code ANYVO» (Mockup pokusa/mockup-bereiche.png, Bild 3).
export function PartnerOfferCard({ offer, validUntil, onCopy, onOpenShop }: Props) {
  const pt = usePartnerT();
  return (
    <View style={s.card}>
      <View style={s.head}>
        <Image source={offer.logo} style={s.logo} accessibilityIgnoresInvertColors accessible accessibilityLabel={offer.name} />
        <View style={s.flex}>
          <Text style={s.name}>{offer.name}</Text>
          <Text style={s.muted}>{pt('pokusaTagline')}</Text>
        </View>
        <AdLabel />
      </View>
      <Text style={s.big}>
        {pt('discount', { percent: offer.percent })} <Text style={s.accent}>{pt('discountSuffix')}</Text>
      </Text>
      <View style={s.codeRow}>
        <View style={s.codeBox}><Text style={s.code} selectable accessibilityRole="text">{offer.code}</Text></View>
        <TouchableOpacity style={s.copyBtn} onPress={onCopy} activeOpacity={0.8} accessibilityRole="button"
          accessibilityLabel={pt('copyA11y', { code: offer.code })}>
          <Ionicons name="copy-outline" size={16} color={C.white} />
          <Text style={s.copyTxt}>{pt('copy')}</Text>
        </TouchableOpacity>
      </View>
      <TouchableOpacity style={s.primary} onPress={onOpenShop} activeOpacity={0.85} accessibilityRole="link"
        accessibilityLabel={pt('openShop', { name: offer.name })}>
        <Text style={s.primaryTxt}>{pt('openShop', { name: offer.name })}</Text>
        <Ionicons name="open-outline" size={16} color={C.accentText} />
      </TouchableOpacity>
      <Text style={s.hint}>{pt('howTo', { name: offer.name, date: validUntil })}</Text>
    </View>
  );
}

export const partnerStyles = StyleSheet.create({
  card: { backgroundColor: C.card, borderRadius: 16, borderWidth: 1, borderColor: C.borderLight, padding: 14, gap: 12 },
});

const s = StyleSheet.create({
  card: partnerStyles.card,
  head: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  flex: { flex: 1 },
  logo: { width: 46, height: 46, borderRadius: 12 },
  name: { color: C.white, fontSize: 16, fontWeight: '800' },
  muted: { color: C.textMuted, fontSize: 12.5, marginTop: 2 },
  ad: { backgroundColor: '#2a2d31', borderRadius: 6, paddingHorizontal: 7, paddingVertical: 3, alignSelf: 'flex-start' },
  adTxt: { color: '#cfd3d6', fontSize: 10, fontWeight: '800', letterSpacing: 0.6 },
  big: { color: C.white, fontSize: 19, fontWeight: '900' },
  accent: { color: C.accent },
  codeRow: { flexDirection: 'row', gap: 8, alignItems: 'stretch' },
  codeBox: { flex: 1, backgroundColor: C.accentDim, borderRadius: 12, paddingVertical: 12, alignItems: 'center', justifyContent: 'center' },
  code: { color: C.accent, fontSize: 24, fontWeight: '900', letterSpacing: 3 },
  copyBtn: { minHeight: 48, borderRadius: 12, borderWidth: 1, borderColor: C.borderLight, backgroundColor: C.cardAlt, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', gap: 6 },
  copyTxt: { color: C.white, fontWeight: '800', fontSize: 13 },
  primary: { minHeight: 48, borderRadius: 14, backgroundColor: C.accent, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 12 },
  primaryTxt: { color: C.accentText, fontWeight: '900', fontSize: 15 },
  hint: { color: C.textMuted, fontSize: 12, lineHeight: 17 },
});
