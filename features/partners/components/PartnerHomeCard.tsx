import { useEffect, useState } from 'react';
import { Image, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { C } from '@/constants/colors';
import { useSession } from '@/lib/session-context';
import { usePartnerT } from '../i18n';
import type { PartnerOffer } from '../offers';
import { useActiveOffers } from '../useActiveOffers';
import { isHomeNoticeSeen, markHomeNoticeSeen } from '../storage';
import { AdLabel } from './PartnerOfferCard';

// Startseite: einmaliger Hinweis «Neu: Partner-Vorteile» (Mockup pokusa/mockup-bereiche.png, Bild 1).
// ✕ oder «Ansehen» blenden ihn dauerhaft aus (pro Konto, auf diesem Gerät). Wirft nie.
export function PartnerHomeCard() {
  const { user } = useSession();
  const uid = user?.id ?? null;
  const pt = usePartnerT();
  const router = useRouter();
  const current = useActiveOffers()[0] ?? null;
  const [offer, setOffer] = useState<PartnerOffer | null>(null);

  useEffect(() => {
    if (!uid || !current) return;
    let alive = true;
    void isHomeNoticeSeen(uid).then(seen => { if (alive && !seen) setOffer(current); });
    return () => { alive = false; };
  }, [uid, current]);

  if (!offer || !uid) return null;
  const hide = () => { setOffer(null); void markHomeNoticeSeen(uid); };
  return (
    <View style={s.card}>
      <View style={s.row}>
        <Image source={offer.icon} style={s.icon} accessibilityIgnoresInvertColors />
        <View style={s.flex}>
          <Text style={s.title}>{pt('homeTitle')}</Text>
          <Text style={s.body}>{pt('homeBody', { percent: offer.percent, name: offer.shortName, code: offer.code })}</Text>
        </View>
        <TouchableOpacity onPress={hide} hitSlop={12} style={s.close} accessibilityRole="button" accessibilityLabel={pt('close')}>
          <Ionicons name="close" size={18} color={C.muted} />
        </TouchableOpacity>
      </View>
      <View style={s.foot}>
        <AdLabel />
        <TouchableOpacity accessibilityRole="button" accessibilityLabel={`${pt('homeCta')}: ${pt('title')}`} activeOpacity={0.8} style={s.cta}
          onPress={() => { hide(); router.push('/partner-vorteile' as never); }}>
          <Text style={s.ctaTxt}>{pt('homeCta')}</Text>
          <Ionicons name="chevron-forward" size={15} color={C.accent} />
        </TouchableOpacity>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  card: { marginHorizontal: 18, marginBottom: 12, backgroundColor: C.card, borderRadius: 18, borderWidth: 1, borderColor: C.borderLight, padding: 14, gap: 10 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  icon: { width: 42, height: 42, borderRadius: 11 },
  flex: { flex: 1 },
  title: { color: C.white, fontSize: 15, fontWeight: '800' },
  body: { color: C.textMuted, fontSize: 13, marginTop: 2, lineHeight: 18 },
  close: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center' },
  foot: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  cta: { flexDirection: 'row', alignItems: 'center', gap: 2, minHeight: 36, paddingHorizontal: 4 },
  ctaTxt: { color: C.accent, fontSize: 14, fontWeight: '800' },
});
