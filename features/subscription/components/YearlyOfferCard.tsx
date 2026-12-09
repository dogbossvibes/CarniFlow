import { useEffect, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { C } from '@/constants/colors';
import { useT } from '@/i18n';
import { useSession } from '@/hooks/useSession';
import { useCapabilities } from '@/hooks/useCapabilities';
import {
  canonicalStoreProduct, ensurePurchasesConfigured, getActiveStoreProductId, getCurrentStoreSubscription,
  getPackages, isPurchaseAccountCurrent,
} from '@/lib/purchases';
import { PRODUCT_IDS } from '@/features/subscription/plans';
import { yearlyNoticeFreeMonths, yearlyNoticeKey } from '@/features/subscription/yearlyNotice';

interface Offer { months: number; monthly: string; yearly: string }

// Startseite: einmalige Karte «Neu: Active jährlich» (Mockup 09.12.2026). Nur für
// Active monatlich, nur wenn das Jahrespaket im Store-Angebot ist. ✕ oder «Wechseln»
// blenden sie dauerhaft aus. Liest Store-Daten nur, gewährt nie Rechte. Wirft nie.
export function YearlyOfferCard() {
  const { session } = useSession();
  const uid = session?.user.id ?? null;
  const { isPro, isTrainerModule } = useCapabilities();
  const { t } = useT();
  const router = useRouter();
  const [offer, setOffer] = useState<Offer | null>(null);

  useEffect(() => {
    if (!uid || !isPro || isTrainerModule) return;
    let alive = true;
    void (async () => {
      try {
        const seen = (await AsyncStorage.getItem(yearlyNoticeKey(uid))) != null;
        if (seen || !alive) return;
        if (!await ensurePurchasesConfigured(uid)) return;
        const pkgs = await getPackages();
        const monthly = pkgs.find(p => p.productId === PRODUCT_IDS.activeMonthly);
        const yearly = pkgs.find(p => p.productId === PRODUCT_IDS.activeYearly);
        if (!monthly || !yearly) return;
        const store = await getCurrentStoreSubscription(uid);
        if (!store.ok || store.plan !== 'active') return;
        const raw = await getActiveStoreProductId(uid);
        if (!alive || !isPurchaseAccountCurrent(uid)) return;
        const months = yearlyNoticeFreeMonths({
          seen, storePlan: store.plan, currentProduct: raw ? canonicalStoreProduct(raw) : null,
          monthlyPrice: (monthly.raw as any)?.product?.price, yearlyPrice: (yearly.raw as any)?.product?.price,
          hasYearlyPackage: true,
        });
        if (months != null) setOffer({ months, monthly: monthly.priceString, yearly: yearly.priceString });
      } catch { /* kein Hinweis statt Fehler */ }
    })();
    return () => { alive = false; };
  }, [uid, isPro, isTrainerModule]);

  if (!offer || !uid) return null;
  const hide = () => {
    setOffer(null);
    void AsyncStorage.setItem(yearlyNoticeKey(uid), new Date().toISOString()).catch(() => {});
  };
  const gift = offer.months === 1 ? t('premium.oneMonthFree') : t('premium.monthsFree', { months: offer.months });
  return (
    <View style={s.card}>
      <View style={s.icon}><Ionicons name="star" size={17} color={C.accent} /></View>
      <View style={{ flex: 1 }}>
        <Text style={s.title}>{t('premium.yearlyNoticeTitle')}</Text>
        <Text style={s.body}>{t('premium.yearlyNoticeBody', { yearly: offer.yearly, monthly: offer.monthly, gift })}</Text>
        <TouchableOpacity accessibilityRole="button" accessibilityLabel={t('premium.yearlyNoticeCta')} style={s.cta} activeOpacity={0.8}
          onPress={() => { hide(); router.push('/premium' as never); }}>
          <Text style={s.ctaTxt}>{t('premium.yearlyNoticeCta')}</Text>
        </TouchableOpacity>
      </View>
      <TouchableOpacity accessibilityRole="button" accessibilityLabel={t('premium.yearlyNoticeClose')} onPress={hide} hitSlop={12} style={s.close}>
        <Ionicons name="close" size={18} color={C.muted} />
      </TouchableOpacity>
    </View>
  );
}

const s = StyleSheet.create({
  card:   { flexDirection: 'row', gap: 12, marginHorizontal: 18, marginBottom: 12, padding: 14, borderRadius: 18, borderWidth: 1.5, borderColor: C.accent, backgroundColor: `${C.accent}12` },
  icon:   { width: 32, height: 32, borderRadius: 10, backgroundColor: `${C.accent}22`, alignItems: 'center', justifyContent: 'center' },
  title:  { color: C.white, fontSize: 15, fontWeight: '800', paddingRight: 20 },
  body:   { color: '#bbbbbb', fontSize: 13, lineHeight: 18, marginTop: 3 },
  cta:    { alignSelf: 'flex-start', marginTop: 10, backgroundColor: C.accent, borderRadius: 10, paddingVertical: 8, paddingHorizontal: 14 },
  ctaTxt: { color: C.accentText, fontSize: 13, fontWeight: '800' },
  close:  { position: 'absolute', right: 10, top: 10 },
});
