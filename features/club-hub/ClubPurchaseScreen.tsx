import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Alert, Linking, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { C } from '@/constants/colors';
import { AnyvoButton } from '@/components/ui/AnyvoButton';
import { ContactScreenHeader } from '@/features/contacts/ContactScreenHeader';
import { useSession } from '@/hooks/useSession';
import { buyClubPackage, getActiveClubProductId, restorePurchases, type ClubPackage } from '@/lib/purchases';
import { confirmClubPurchaseStatus, reserveClubGroup, type GroupClub } from '@/features/subscription/clubPlan';
import { clubProductInfo, type ClubPeriod, type ClubTier } from '@/features/subscription/clubProducts';
import { useClubHubT } from './i18n';
import { loadClubPackages } from './clubStore';
import { trackUsage } from '@/lib/usageStats';
import { useRegisterByMail } from './ClubPurchaseEntry';
import { STACK_SCREEN_EDGES } from '@/lib/safeAreaEdges';

const TERMS_URL = 'https://www.anyvo.app/agb';
const PRIVACY_URL = 'https://www.anyvo.app/datenschutz';

type Phase = 'loading' | 'choose' | 'buying' | 'checking' | 'pending' | 'done' | 'unavailable';

/** Rein, testbar: Pakete einer Stufe und Laufzeit, nach Plätzen sortiert. */
export function visiblePackages(packages: ClubPackage[], tier: ClubTier, period: ClubPeriod): ClubPackage[] {
  return packages.filter(p => p.tier === tier && p.period === period).sort((a, b) => a.seats - b.seats);
}

/** Angaben für die Seite «Was du jetzt tun kannst»: Stufe und Plätze immer laut Server. */
export interface ClubUnlockedInfo {
  tier: ClubTier;
  seats: number | null;
  period: ClubPeriod | null;
  priceString: string;
  /** Nur wenn der Server eine andere Stufe als gekauft meldet: nächste Verlängerung laut Server. */
  untilMs?: number;
}

type ClubCandidate = Pick<ClubPackage, 'tier' | 'seats' | 'period' | 'priceString'>;

/** Rein, testbar: meldet der Server genau die gekaufte bzw. im Store aktive Stufe? */
export function serverMatchesClub(server: Pick<GroupClub, 'tier' | 'seatLimit'>, candidate: Pick<ClubCandidate, 'tier' | 'seats'> | null): boolean {
  return !!candidate && server.tier === candidate.tier && (server.seatLimit === undefined || server.seatLimit === candidate.seats);
}

/**
 * Rein, testbar: Stufe für die Seite nach dem Vereinskauf. Massgeblich ist der Server. Verschiebt der
 * Store einen Stufenwechsel (z. B. Herabstufung erst zur nächsten Verlängerung), meldet der Server
 * weiter die bisherige Stufe: Dann zeigt die Seite diese, nicht die gekaufte.
 */
export function clubUnlockedInfo(candidate: ClubCandidate | null, server: Pick<GroupClub, 'tier' | 'seatLimit' | 'activeUntilMs' | 'cancelAtPeriodEnd'>): ClubUnlockedInfo {
  if (candidate && serverMatchesClub(server, candidate)) {
    return { tier: candidate.tier, seats: candidate.seats, period: candidate.period, priceString: candidate.priceString };
  }
  const info: ClubUnlockedInfo = { tier: server.tier, seats: server.seatLimit ?? null, period: null, priceString: '' };
  if (server.activeUntilMs && !server.cancelAtPeriodEnd) info.untilMs = server.activeUntilMs;
  return info;
}

/** Rein, testbar: Parameter der Seite «Was du jetzt tun kannst» nach dem Vereinskauf. */
export function clubUnlockedParams(chosen: ClubUnlockedInfo | null, groupId: string, title: string, nowMs = Date.now()): Record<string, string> {
  const params: Record<string, string> = { kind: 'club', group: groupId };
  if (title.trim()) params.title = title.trim();
  if (chosen) {
    if (chosen.tier === 'club_plus') params.plus = '1';
    if (chosen.seats) params.seats = String(chosen.seats);
    if (chosen.period) params.period = chosen.period;
    if (chosen.priceString) params.price = chosen.priceString;
    if (chosen.untilMs && chosen.untilMs > nowMs) params.until = String(chosen.untilMs);
  }
  return params;
}

/** Die Stufen-Wahl «Verein / Verein Plus» erscheint nur, wenn der Store beide anbietet (ab 09.12. nur Plus). */
export function offeredTiers(packages: ClubPackage[]): ClubTier[] {
  return (['club', 'club_plus'] as const).filter(tier => packages.some(p => p.tier === tier));
}

/** Die Laufzeit-Wahl erscheint nur, wenn der Store mehr als eine Laufzeit anbietet (heute nur monatlich). */
export function offeredPeriods(packages: ClubPackage[]): ClubPeriod[] {
  return (['monthly', 'yearly'] as const).filter(period => packages.some(p => p.period === period));
}

// Kaufblatt Vereins-Abo (Spec 6 B3, Mockup vereins-abo/mockup-kauf.png). Preise kommen immer aus
// dem Store. Die App schaltet nichts frei: Nach dem Kauf prüft der Server und bindet das Abo an
// die Gruppe; bis dahin zeigt die App ehrlich «Kauf wird geprüft».
export default function ClubPurchaseScreen() {
  const t = useClubHubT();
  const router = useRouter();
  const { user } = useSession();
  // Nutzungsstatistik: Vereins-Abo-Seite gesehen (nur mit Einwilligung, 1× pro Tag).
  useEffect(() => { void trackUsage('paywall_viewed', 'club', { oncePerDay: true }); }, []);
  const params = useLocalSearchParams<{ groupId?: string; title?: string; change?: string }>();
  const existingGroup = typeof params.groupId === 'string' && params.groupId ? params.groupId : null;
  // Stufe ändern (nur aus der eigenen Gruppe mit Store-Abo): Der Store ersetzt das laufende Vereins-Abo.
  const changeMode = params.change === '1' && !!existingGroup;
  const [packages, setPackages] = useState<ClubPackage[]>([]);
  const [activeProduct, setActiveProduct] = useState<string | null>(null);
  const [phase, setPhase] = useState<Phase>('loading');
  const [tier, setTier] = useState<ClubTier>('club');
  const [period, setPeriod] = useState<ClubPeriod>('monthly');
  const [selected, setSelected] = useState<string | null>(null);
  const [clubName, setClubName] = useState('');
  const [myName, setMyName] = useState(String(user?.user_metadata?.full_name ?? ''));
  const [boundGroup, setBoundGroup] = useState<string | null>(existingGroup);
  const register = useRegisterByMail();

  useEffect(() => {
    let alive = true;
    void (async () => {
      const list = await loadClubPackages(true);
      const active = user?.id ? await getActiveClubProductId(user.id) : null;
      if (!alive) return;
      setPackages(list); setActiveProduct(active);
      setPeriod(offeredPeriods(list)[0] ?? 'monthly');
      setTier(offeredTiers(list).includes('club_plus') ? 'club_plus' : 'club');
      setPhase(list.length ? 'choose' : 'unavailable');
    })();
    return () => { alive = false; };
  }, [user?.id]);

  const periods = useMemo(() => offeredPeriods(packages), [packages]);
  const tiers = useMemo(() => offeredTiers(packages), [packages]);
  const visible = useMemo(() => visiblePackages(packages, tier, period), [packages, tier, period]);
  const chosen = visible.find(p => p.id === selected) ?? visible[Math.min(1, visible.length - 1)] ?? null;
  // Pro Store-Konto gibt es ein Vereins-Abo (eine Abo-Gruppe): Ein zweiter Kauf würde das laufende ersetzen.
  const blocked = !!activeProduct && !changeMode;
  const groupTitle = existingGroup ? String(params.title ?? '') : clubName.trim();

  const check = async (groupId: string, bought: ClubPackage | null = null) => {
    setPhase('checking');
    // Nach einem Kauf auf den gekauften Plan warten; beim Stufenwechsel nur kurz, denn eine
    // Herabstufung bucht der Store oft erst zur nächsten Verlängerung (Server meldet dann die bisherige Stufe).
    const server = await confirmClubPurchaseStatus(groupId, bought
      ? { matches: club => serverMatchesClub(club, bought), attempts: changeMode ? 3 : undefined }
      : {});
    if (!server) { setPhase('pending'); return; }
    setPhase('done');
    // Ohne frischen Kauf (Wiederherstellen/erneut prüfen): Laufzeit aus dem aktiven Store-Produkt, falls es zum Server passt.
    let candidate: ClubCandidate | null = bought;
    if (!candidate && user?.id) {
      const product = clubProductInfo(await getActiveClubProductId(user.id).catch(() => null));
      if (product) candidate = { tier: product.tier, seats: product.seats, period: product.period, priceString: '' };
    }
    // Seite «Was du jetzt tun kannst» (Mockup 10.12.2026): erklärt u. a., dass bei Verein Plus Active dabei ist.
    router.replace({ pathname: '/abo-freigeschaltet', params: clubUnlockedParams(clubUnlockedInfo(candidate, server), groupId, groupTitle) } as never);
  };

  const buy = async () => {
    if (!chosen || !user?.id) return;
    let groupId = boundGroup;
    if (!groupId) {
      if (!clubName.trim() || !myName.trim()) { Alert.alert(t('buyTitle'), t('errorName')); return; }
      setPhase('buying');
      groupId = await reserveClubGroup(clubName, myName);
      if (!groupId) { setPhase('choose'); Alert.alert(t('buyTitle'), t('errorReserve')); return; }
      setBoundGroup(groupId);
    }
    setPhase('buying');
    const result = await buyClubPackage(chosen, { userId: user.id, groupId, oldProductId: changeMode ? activeProduct : null });
    if (result.cancelled) { setPhase('choose'); return; }
    if (!result.ok) { setPhase('choose'); Alert.alert(t('buyTitle'), t('errorBuy')); return; }
    await check(groupId, chosen);
  };

  const restore = async () => {
    if (!user?.id) return;
    setPhase('checking');
    await restorePurchases(user.id);
    if (boundGroup) await check(boundGroup);
    else setPhase(packages.length ? 'choose' : 'unavailable');
  };

  const legal = (
    <>
      <Text style={s.legal}>{t(tier === 'club_plus' ? (period === 'yearly' ? 'legalPlusYearly' : 'legalPlusMonthly') : (period === 'yearly' ? 'legalYearly' : 'legalMonthly'))}</Text>
      <View style={s.links}>
        <Text style={s.link} accessibilityRole="link" onPress={() => { void Linking.openURL(TERMS_URL).catch(() => {}); }}>{t('terms')}</Text>
        <Text style={s.legal}>·</Text>
        <Text style={s.link} accessibilityRole="link" onPress={() => { void Linking.openURL(PRIVACY_URL).catch(() => {}); }}>{t('privacy')}</Text>
        <Text style={s.legal}>·</Text>
        <Text style={s.link} accessibilityRole="button" onPress={() => { void restore(); }}>{t('restore')}</Text>
      </View>
    </>
  );

  return (
    <View style={s.root}>
      <SafeAreaView style={s.root} edges={STACK_SCREEN_EDGES}>
        <ContactScreenHeader title={t('buyTitle')} subtitle={groupTitle || undefined} />
        <ScrollView contentContainerStyle={s.scroll} keyboardShouldPersistTaps="handled">
          {phase === 'loading' ? <ActivityIndicator color={C.trackPrimary} style={{ marginTop: 40 }} /> : null}

          {phase === 'unavailable' ? (
            <View style={s.card}>
              <Text style={s.body}>{t('unavailable')}</Text>
              <AnyvoButton label={t('registerMail')} icon="mail-outline" onPress={register} style={{ marginTop: 12 }} />
            </View>
          ) : null}

          {phase === 'choose' || phase === 'buying' ? (
            <>
              {!existingGroup && !boundGroup ? (
                <View style={s.card}>
                  <Text style={s.section}>{t('nameLabel')}</Text>
                  <TextInput style={s.input} value={clubName} onChangeText={setClubName} placeholder={t('namePlaceholder')}
                    placeholderTextColor={C.trackTextMut} maxLength={80} accessibilityLabel={t('nameLabel')} />
                  <Text style={[s.section, { marginTop: 12 }]}>{t('myNameLabel')}</Text>
                  <TextInput style={s.input} value={myName} onChangeText={setMyName} maxLength={60} accessibilityLabel={t('myNameLabel')} />
                </View>
              ) : null}
              {tiers.length > 1 ? (
                <Segment options={tiers.map(x => [x, t(x === 'club_plus' ? 'tabPlus' : 'tabClub')] as [string, string])} value={tier} onChange={v => { setTier(v as ClubTier); setSelected(null); }} />
              ) : null}
              {periods.length > 1 ? (
                <Segment options={periods.map(x => [x, t(x)] as [string, string])} value={period} onChange={v => { setPeriod(v as ClubPeriod); setSelected(null); }} />
              ) : null}
              <View style={{ gap: 8 }}>
                {visible.map(p => {
                  const on = chosen?.id === p.id;
                  return (
                    <TouchableOpacity key={p.id} style={[s.tier, on && s.tierOn]} onPress={() => setSelected(p.id)}
                      accessibilityRole="radio" accessibilityState={{ selected: on }}>
                      <View style={s.flex}>
                        <Text style={s.tierTitle}>{`${t(p.tier === 'club_plus' ? 'tabPlus' : 'tabClub')} ${p.seats}`}{activeProduct === p.productId ? ` · ${t('current')}` : ''}</Text>
                        <Text style={s.tierSub}>{t(p.tier === 'club_plus' ? 'seatsPlus' : 'seatsClub', { n: p.seats })}</Text>
                      </View>
                      <Text style={s.price}>{t(p.period === 'yearly' ? 'perYear' : 'perMonth', { price: p.priceString })}</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
              {groupTitle ? <Text style={s.hint}>{t('buyFor', { name: groupTitle })}</Text> : null}
              {blocked ? <Text style={[s.hint, { color: C.trackWarning }]} accessibilityRole="alert">{t('oneClubOnly')}</Text> : null}
              <AnyvoButton big loading={phase === 'buying'} disabled={!chosen || phase === 'buying' || blocked || activeProduct === chosen?.productId}
                label={chosen ? t('buyContinue', { price: t(chosen.period === 'yearly' ? 'perYear' : 'perMonth', { price: chosen.priceString }) }) : t('buyStart')}
                onPress={() => { void buy(); }} />
              {legal}
            </>
          ) : null}

          {phase === 'checking' ? (
            <View style={[s.card, { alignItems: 'center' }]} accessibilityLiveRegion="polite">
              <ActivityIndicator color={C.trackPrimary} />
              <Text style={[s.title, { marginTop: 12 }]}>{t('checkingTitle')}</Text>
              <Text style={[s.body, { textAlign: 'center' }]}>{t('checkingText')}</Text>
            </View>
          ) : null}

          {phase === 'pending' ? (
            <View style={s.card} accessibilityLiveRegion="polite">
              <Text style={s.title}>{t('pendingTitle')}</Text>
              <Text style={s.body}>{t('pendingText')}</Text>
              <AnyvoButton label={t('retry')} onPress={() => { if (boundGroup) void check(boundGroup); }} style={{ marginTop: 12 }} />
              <AnyvoButton label={t('restore')} variant="secondary" onPress={() => { void restore(); }} style={{ marginTop: 8 }} />
            </View>
          ) : null}

          {phase === 'done' ? (
            <View style={[s.card, { alignItems: 'center' }]} accessibilityLiveRegion="polite">
              <Ionicons name="checkmark-circle" size={44} color={C.trackPrimary} accessible={false} />
              <Text style={[s.title, { marginTop: 8 }]}>{t('doneTitle')}</Text>
              <Text style={[s.body, { textAlign: 'center' }]}>{t('doneText')}</Text>
              <AnyvoButton label={t('toHub')} onPress={() => router.replace('/club-hub' as never)} style={{ marginTop: 12, alignSelf: 'stretch' }} />
            </View>
          ) : null}
        </ScrollView>
      </SafeAreaView>
    </View>
  );
}

function Segment({ options, value, onChange }: { options: [string, string][]; value: string; onChange: (v: string) => void }) {
  return (
    <View style={s.seg} accessibilityRole="radiogroup">
      {options.map(([key, label]) => (
        <TouchableOpacity key={key} style={[s.segItem, value === key && s.segOn]} onPress={() => onChange(key)}
          accessibilityRole="radio" accessibilityState={{ selected: value === key }}>
          <Text style={[s.segText, value === key && s.segTextOn]}>{label}</Text>
        </TouchableOpacity>
      ))}
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.trackBg },
  flex: { flex: 1 },
  scroll: { padding: 16, gap: 12, paddingBottom: 48 },
  card: { borderRadius: 16, borderWidth: 1, borderColor: C.trackBorder, backgroundColor: C.trackCard, padding: 14, gap: 6 },
  section: { color: C.trackTextMut, fontSize: 11, fontWeight: '900', letterSpacing: 1.2, textTransform: 'uppercase' },
  input: { minHeight: 46, borderRadius: 12, borderWidth: 1, borderColor: C.trackBorder, backgroundColor: C.trackCardAlt, color: C.trackText, paddingHorizontal: 12, fontSize: 15, marginTop: 6 },
  seg: { flexDirection: 'row', borderRadius: 12, backgroundColor: C.trackCardAlt, padding: 3 },
  segItem: { flex: 1, minHeight: 40, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  segOn: { backgroundColor: C.trackPrimary },
  segText: { color: C.trackTextSec, fontSize: 14, fontWeight: '700' },
  segTextOn: { color: '#04110F' },
  tier: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 60, borderRadius: 12, borderWidth: 1, borderColor: C.trackBorder, backgroundColor: C.trackCard, paddingHorizontal: 12, paddingVertical: 10 },
  tierOn: { borderColor: C.trackPrimary, backgroundColor: C.accentDim },
  tierTitle: { color: C.trackText, fontSize: 15, fontWeight: '800' },
  tierSub: { color: C.trackTextSec, fontSize: 12, marginTop: 2 },
  price: { color: C.trackText, fontSize: 15, fontWeight: '800' },
  title: { color: C.trackText, fontSize: 17, fontWeight: '900' },
  body: { color: C.trackTextSec, fontSize: 14, lineHeight: 21 },
  hint: { color: C.trackTextMut, fontSize: 13, lineHeight: 19 },
  legal: { color: C.trackTextMut, fontSize: 12, lineHeight: 17 },
  links: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, alignItems: 'center' },
  link: { color: C.trackPrimary, fontSize: 12, fontWeight: '700', textDecorationLine: 'underline', minHeight: 32, textAlignVertical: 'center' },
});
