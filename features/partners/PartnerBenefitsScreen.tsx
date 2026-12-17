import { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Switch, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { C } from '@/constants/colors';
import { useT } from '@/i18n';
import { formatIsoDay } from '@/i18n/format';
import { STACK_SCREEN_EDGES } from '@/lib/safeAreaEdges';
import { useSession } from '@/lib/session-context';
import { useToast } from '@/components/ui/Toast';
import { usePartnerT } from './i18n';
import { useActiveOffers } from './useActiveOffers';
import { copyPartnerCode, openPartnerLink } from './actions';
import { arePartnerTipsEnabled, markHomeNoticeSeen, setPartnerTipsEnabled } from './storage';
import { PartnerOfferCard } from './components/PartnerOfferCard';
import { PartnerProductCard } from './components/PartnerProductCard';

// Seite «Partner-Vorteile» (Profil). Für alle Angemeldeten (Entscheid 16.12.2026).
// Zeigt nur laufende Angebote; ohne Angebot ein kurzer Hinweis.
export default function PartnerBenefitsScreen() {
  const router = useRouter();
  const pt = usePartnerT();
  const { locale } = useT();
  const { user } = useSession();
  const uid = user?.id ?? null;
  const { showToast, toast } = useToast();
  const offers = useActiveOffers();
  const hasOffers = offers.length > 0;
  const [tipsOn, setTipsOn] = useState(true);

  useEffect(() => {
    if (!uid) return;
    // Wer die Seite mit Angeboten gesehen hat, braucht den Start-Hinweis nicht mehr.
    if (hasOffers) void markHomeNoticeSeen(uid);
    let alive = true;
    void arePartnerTipsEnabled(uid).then(on => { if (alive) setTipsOn(on); });
    return () => { alive = false; };
  }, [uid, hasOffers]);

  const toggleTips = (on: boolean) => {
    setTipsOn(on);
    if (uid) void setPartnerTipsEnabled(uid, on);
  };

  return (
    <SafeAreaView style={s.safe} edges={STACK_SCREEN_EDGES}>
      <View style={s.header}>
        <TouchableOpacity style={s.backBtn} onPress={() => router.back()} activeOpacity={0.7} accessibilityRole="button" accessibilityLabel={pt('close')}>
          <Ionicons name="chevron-back" size={22} color={C.white} />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={s.headerTitle} accessibilityRole="header">{pt('title')}</Text>
          <Text style={s.headerSub}>{pt('subtitle')}</Text>
        </View>
      </View>
      <ScrollView contentContainerStyle={s.content} showsVerticalScrollIndicator={false}>
        {offers.length === 0 ? <Text style={s.muted}>{pt('none')}</Text> : null}
        {offers.map(offer => (
          <View key={offer.id} style={s.group}>
            <PartnerOfferCard
              offer={offer}
              validUntil={formatIsoDay(offer.endsOn, locale)}
              onCopy={async () => { if (await copyPartnerCode(offer.code)) showToast(pt('copied', { code: offer.code })); }}
              onOpenShop={async () => { if (!await openPartnerLink(offer.shopUrl, `${offer.id}_benefits`, 'partner_shop')) showToast(pt('openFailed')); }}
            />
            {offer.product ? (
              <PartnerProductCard offer={offer} product={offer.product}
                onOpen={async () => { if (!await openPartnerLink(offer.product!.url, `${offer.product!.id}_benefits`, 'partner_product')) showToast(pt('openFailed')); }} />
            ) : null}
          </View>
        ))}
        <View style={s.info}>
          <Ionicons name="lock-closed-outline" size={18} color={C.accent} />
          <View style={{ flex: 1 }}>
            <Text style={s.infoTitle}>{pt('privacyTitle')}</Text>
            <Text style={s.muted}>{pt('privacyBody', { name: offers[0]?.name ?? 'Partner' })}</Text>
          </View>
        </View>
        {offers.some(o => o.product) ? (
          <View style={s.info}>
            <View style={{ flex: 1 }}>
              <Text style={s.infoTitle}>{pt('tipsToggle')}</Text>
              <Text style={s.muted}>{pt('tipsToggleSub')}</Text>
            </View>
            <Switch value={tipsOn} onValueChange={toggleTips} accessibilityLabel={pt('tipsToggle')}
              trackColor={{ false: C.borderLight, true: C.accentMid }} thumbColor={tipsOn ? C.accent : C.muted} />
          </View>
        ) : null}
        <View style={{ height: 40 }} />
      </ScrollView>
      {toast}
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: C.bg },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 20, paddingTop: 12, paddingBottom: 14, gap: 12 },
  backBtn: { width: 44, height: 44, borderRadius: 12, backgroundColor: C.cardAlt, borderWidth: 1, borderColor: C.border, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { fontSize: 22, color: C.white, fontWeight: '900', letterSpacing: -0.4 },
  headerSub: { fontSize: 12, color: C.textMuted, marginTop: 2 },
  content: { paddingHorizontal: 16, gap: 12 },
  group: { gap: 12 },
  info: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: C.card, borderRadius: 16, borderWidth: 1, borderColor: C.border, padding: 14 },
  infoTitle: { color: C.white, fontSize: 14, fontWeight: '800', marginBottom: 3 },
  muted: { color: C.textMuted, fontSize: 12.5, lineHeight: 18 },
});
