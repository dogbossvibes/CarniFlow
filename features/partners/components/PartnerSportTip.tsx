import { useEffect, useState } from 'react';
import { Image, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { C } from '@/constants/colors';
import { useSession } from '@/lib/session-context';
import { usePartnerT } from '../i18n';
import { primaryOffer, shouldShowSportTip, type PartnerOffer } from '../offers';
import { openPartnerLink } from '../actions';
import { dismissSportTip, markSportTipShown, readSportTipState } from '../storage';
import { AdLabel } from './PartnerOfferCard';

// Kleine Zeile nach einem Training (Mockup pokusa/mockup-produkt.png, B):
// höchstens einmal in 7 Tagen, ✕ blendet sie für immer aus, Schalter auf
// «Partner-Vorteile» schaltet alle Partner-Tipps aus. Wirft nie.
export function PartnerSportTip({ context }: { context: string }) {
  const { user } = useSession();
  const uid = user?.id ?? null;
  const pt = usePartnerT();
  const [offer, setOffer] = useState<PartnerOffer | null>(null);

  useEffect(() => {
    if (!uid) return;
    const current = primaryOffer();
    if (!current?.product) return;
    let alive = true;
    void readSportTipState(uid).then(state => {
      const now = Date.now();
      if (!alive || !shouldShowSportTip(state, now)) return;
      setOffer(current);
      void markSportTipShown(uid, now);
    });
    return () => { alive = false; };
  }, [uid]);

  const product = offer?.product;
  if (!offer || !product || !uid) return null;
  return (
    <View style={s.card}>
      <TouchableOpacity style={s.main} activeOpacity={0.75} accessibilityRole="link"
        accessibilityLabel={`${pt('adLabel')}. ${product.name}. ${pt('withCode', { percent: offer.percent, code: offer.code })}`}
        onPress={() => { void openPartnerLink(product.url, `${product.id}_${context}`, 'partner_product'); }}>
        <Image source={product.icon} style={s.icon} accessibilityIgnoresInvertColors />
        <View style={s.flex}>
          <Text style={s.title}>{product.name}</Text>
          <Text style={s.sub}>{pt('withCode', { percent: offer.percent, code: offer.code })}</Text>
        </View>
        <AdLabel short />
      </TouchableOpacity>
      <TouchableOpacity onPress={() => { setOffer(null); void dismissSportTip(uid); }} hitSlop={10} style={s.close}
        accessibilityRole="button" accessibilityLabel={pt('tipClose')}>
        <Ionicons name="close" size={18} color={C.muted} />
      </TouchableOpacity>
    </View>
  );
}

const s = StyleSheet.create({
  card: { flexDirection: 'row', alignItems: 'center', backgroundColor: C.card, borderRadius: 14, borderWidth: 1, borderColor: C.border, paddingLeft: 10, paddingRight: 4, paddingVertical: 8, gap: 4 },
  main: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 44 },
  icon: { width: 38, height: 38, borderRadius: 9 },
  flex: { flex: 1 },
  title: { color: C.white, fontSize: 13.5, fontWeight: '800' },
  sub: { color: C.textMuted, fontSize: 12, marginTop: 1 },
  close: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
});
