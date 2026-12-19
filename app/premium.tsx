import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator, Alert, Linking, Platform, ScrollView, StyleSheet, Text, TouchableOpacity, View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { C } from '@/constants/colors';
import { haptic } from '@/lib/haptics';
import { AnimatedPressable } from '@/components/ui/AnimatedPressable';
import { readCurrentAccount } from '@/lib/currentAccount';
import { trackUsage } from '@/lib/usageStats';
import { queryClient } from '@/lib/queryClient';
import { getPackages, buyPackage, restorePurchases, purchasesReady, hasStorePackageForProduct, restorePlanFromResult, getActiveStoreProductId, ensurePurchasesConfigured, isPurchaseAccountCurrent, getCurrentStoreSubscription, canonicalStoreProduct, presentOfferCodeRedemption, trialDaysForPackage, type EntitlementResult, type PurchaseFailure, type PurchasePackage } from '@/lib/purchases';
import {
  activatePlan, getFounderSlots, claimFounderSlot, getPlanSubscription, cancelTrial, type PlanSubscription,
} from '@/services/subscriptionService';
import {
  PLAN_META, PRODUCT_IDS, FOUNDER_SLOT_LIMIT, canSwitchPlanInApp, canSwitchActivePeriodInApp, activePeriodOfProduct,
  activeProductForPeriod, yearlyFreeMonths, type ActivePeriod, type SubscriptionPlan,
} from '@/features/subscription/plans';
import { useT } from '@/i18n';
import { usePartnerT } from '@/features/partners/i18n';
import { useRedeemCodeSync } from '@/hooks/useRedeemCodeSync';
import { OfferCodeRedeemBox } from '@/features/partners/components/OfferCodeRedeemBox';
import { useActiveOffers } from '@/features/partners/useActiveOffers';
import type { TranslationKey } from '@/i18n/de-CH';

import { useAccess } from '@/hooks/useAccess';
import { resolvePurchasePlan } from '@/features/subscription/purchaseState';
import { useSession } from '@/hooks/useSession';
import { useInternalTester } from '@/hooks/useInternalTester';
import { unlockedParamsForPurchase } from '@/features/subscription/unlocked/purchaseParams';
import { ClubPlansCard } from '@/features/club-hub/ClubPlansCard';
import { STACK_SCREEN_EDGES } from '@/lib/safeAreaEdges';

// Apple 3.1.2 (Auto-Renewable Subscriptions): funktionierende Links zu den
// Nutzungsbedingungen (Apple Standard-EULA) und zum Datenschutz direkt auf der
// Paywall. Extern via Linking geöffnet (iOS + Android; https wird ohne
// canOpenURL-Check unterstützt); Fehler crashen die App nicht.
const EULA_URL = 'https://www.apple.com/legal/internet-services/itunes/dev/stdeula/';
const PRIVACY_URL = 'https://www.anyvo.app/datenschutz';
const openLegalLink = (url: string) => { Linking.openURL(url).catch(() => { /* no-op: kein Crash */ }); };

interface CardDef { plan: SubscriptionPlan; badgeKey?: TranslationKey; features: TranslationKey[]; founder?: boolean }

// Öffentliche Kaufpläne: Newbie (dauerhaft kostenlos, KEIN Trial), Active, Trainer.
// Founder Active wird NICHT mehr angeboten (kein Kauf-/Wechselziel); interne
// Restore-/Bestandslogik bleibt.
const CARDS: CardDef[] = [
  // NEWBIE hat die Trainerverbindung inklusive (app/trainer/index.tsx ist
  // ungegatet — keine pro_member/trainer_module-Prüfung). „Kein Trainerzugang"
  // gilt hier NICHT und darf nicht wiederverwendet werden — CONNECT WITH A
  // TRAINER (featureTrainerConnect) ist von BE A TRAINER (Trainer-Plan,
  // Trainerbereich/Kundenverwaltung/Trainer-Code) strikt getrennt; siehe
  // Customer Release Phase 8.
  { plan: 'newbie', badgeKey: 'premium.badgeStart', features: ['premium.featureOneDog', 'premium.featureTwoTrainingsMonth', 'premium.featureOneTrackMonth', 'premium.featureOneTrailMonth', 'premium.featureTwoPullRunsMonth', 'premium.featureOneOfflineArea', 'premium.featureJoinGroups', 'premium.featureCommunityFree', 'premium.featureEmergencyCard', 'premium.featureTrainerConnect', 'premium.featureHealthRecord', 'premium.featureHealthSharing', 'premium.featureBackpackNewbie', 'premium.featureFiveCommands', 'premium.featureCalendarTimer', 'premium.featureGassi', 'premium.featureWeightHistory', 'premium.featureWeather', 'premium.featureRoutes', 'premium.featureLostMode', 'premium.featureDataExport'] },
  // ACTIVE bekommt dieselbe Trainerverbindung wie NEWBIE (kein Trainer-Plan
  // nötig) — NIE mehr „Kein Trainerzugang". Der professionelle Trainerbereich
  // bleibt ausschliesslich dem Trainer-Plan vorbehalten (trainer-hub.tsx,
  // eigenes trainer_module-Gate).
  { plan: 'active', features: ['premium.featureUnlimitedDogs', 'premium.featureUnlimitedTrainings', 'premium.featureUnlimitedTracks', 'premium.featureUnlimitedTrailsRuns', 'premium.featureUnlimitedOfflineAreas', 'premium.featureUnlimitedRoutes', 'premium.featureCreateGroups', 'premium.featureTrainerConnect', 'premium.featureHealthRecord', 'premium.featureHealthSharing', 'premium.featureBackpack', 'premium.featureUnlimitedCommands', 'premium.featureSmartAnalysis', 'premium.featureHeat', 'premium.featureTrainingGoal', 'premium.featureCoachWeek', 'premium.featureExamBookPdf', 'premium.featureFullProgress'] },
  { plan: 'trainer', badgeKey: 'premium.badgePro', features: ['premium.featureAllActive', 'premium.featureGroupTools', 'premium.featureTrainerCode', 'premium.featureClientPlans', 'premium.featurePollsFeedback', 'premium.featureTrainerDashboard'] },
];

// Verständliche Kaufmeldungen je Grund; der rohe Store-Text wird nie gezeigt.
const PURCHASE_ERROR_KEYS: Record<PurchaseFailure, [title: TranslationKey, body: TranslationKey]> = {
  pending: ['premium.paymentPendingTitle', 'premium.paymentPendingBody'],
  offline: ['premium.offlineTitle', 'premium.storeOfflineBody'],
  owned:   ['premium.alreadyOwnedTitle', 'premium.alreadyOwnedBody'],
  other:   ['premium.purchaseFailedTitle', 'premium.purchaseFailedBody'],
};

const MONTH_MS = 30 * 86400000;
export default function PremiumScreen() {
  const router = useRouter();
  const { t } = useT();
  const pt = usePartnerT();
  const hasPartnerOffer = useActiveOffers().length > 0;
  // Nutzungsstatistik: Abo-Seite gesehen (nur mit Einwilligung, 1× pro Tag).
  useEffect(() => { void trackUsage('paywall_viewed', 'active', { oncePerDay: true }); }, []);
  const [laden, setLaden] = useState<SubscriptionPlan | null>(null);
  const [packages, setPackages] = useState<PurchasePackage[]>([]);
  const [slots, setSlots] = useState<{ used: number; remaining: number }>({ used: 0, remaining: FOUNDER_SLOT_LIMIT });
  const [storedSubscription, setStoredSubscription] = useState<PlanSubscription | null>(null);
  const [storeRead, setStoreRead] = useState<EntitlementResult | null>(null);
  // Active monatlich/jährlich (08.12.2026): Wahl auf der Karte und aktuelles Store-Produkt
  // (kanonisch), nur für Anzeige und Laufzeitwechsel, nie für Rechte.
  const [activePeriod, setActivePeriod] = useState<ActivePeriod>('yearly');
  const [currentStoreProduct, setCurrentStoreProduct] = useState<string | null>(null);
  const currentPlan = resolvePurchasePlan(storedSubscription, storeRead);
  const subStatus = storedSubscription?.status ?? null;
  const trialEndsAt = storedSubscription?.trial_ends_at ?? null;
  const { session } = useSession();
  const uid = session?.user.id;
  const loadGeneration = useRef(0);
  const [cancelAtPeriodEnd, setCancelAtPeriodEnd] = useState(false);
  const { access } = useAccess();
  const activeLifetime = access.planType === 'active_lifetime';
  const { isInternalTester } = useInternalTester();
  // Active kommt vom Verein (Verein Plus) und es gibt kein eigenes Abo: kein zweites Active anbieten.
  // Trainer bleibt kaufbar. Meldet der Store doch ein eigenes Abo, gilt die normale Ansicht.
  const coveredByClub = access.source === 'club' && !isInternalTester && (!currentPlan || currentPlan === 'newbie');

  const [iapLoading, setIapLoading] = useState(true);
  const [offline, setOffline] = useState(false);
  // Gratis-Tage beim Monatsabo, vom Store für diese Person bestätigt (null = keine Probezeit zeigen).
  const [monthlyTrialDays, setMonthlyTrialDays] = useState<number | null>(null);

  // ROOT FIX (Apple 2.1b): RevenueCat GARANTIERT initialisieren, BEVOR Offerings
  // geladen werden — sonst „no singleton" / leere Paywall. Danach erst getOfferings.
  const loadIap = useCallback(async () => {
    const generation = ++loadGeneration.current;
    setIapLoading(true);
    setPackages([]);
    setStoreRead(null);
    setStoredSubscription(null);
    setCurrentStoreProduct(null);
    setMonthlyTrialDays(null);
    try {
      const account = await readCurrentAccount();
      if (generation !== loadGeneration.current) return;
      setOffline(account.status === 'offline');
      if (account.status !== 'ok' || account.userId !== uid) return;
      const userId = account.userId;
      await ensurePurchasesConfigured(userId);
      const [pkgs, founderSlots, sub, native] = await Promise.all([
        getPackages(), getFounderSlots(), getPlanSubscription(userId), getCurrentStoreSubscription(userId),
      ]);
      // Laufzeit des eigenen Active nur lesen, wenn der Store wirklich Active meldet.
      const storeProduct = native.ok && native.plan === 'active' ? await getActiveStoreProductId(userId) : null;
      if (generation !== loadGeneration.current || !isPurchaseAccountCurrent(userId)) return;
      setPackages(pkgs);
      setSlots(founderSlots);
      setStoredSubscription(sub);
      setStoreRead(native);
      setCurrentStoreProduct(storeProduct ? canonicalStoreProduct(storeProduct) : null);
      setCancelAtPeriodEnd(sub?.cancel_at_period_end === true);
      // Nebenbei, damit die Preise nicht auf die Probezeit-Prüfung warten.
      const monthly = pkgs.find(p => p.productId === PRODUCT_IDS.activeMonthly);
      if (monthly) void trialDaysForPackage(monthly).then(days => { if (generation === loadGeneration.current) setMonthlyTrialDays(days); });
    } catch {
      // Preserve the existing error/retry view; never leave an unhandled load.
    } finally { if (generation === loadGeneration.current) setIapLoading(false); }
  }, [uid]);

  const invalidateLoad = useCallback(() => { loadGeneration.current++; }, []);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- vorbestehend seit Production 2f7a1e7f; Logik bewusst unverändert
    void loadIap().catch(() => {});
    return invalidateLoad;
  }, [loadIap, invalidateLoad]);

  const iapReady = purchasesReady() && packages.length > 0;
  // Nach dem Laden konfiguriert, aber keine Produkte → echter Ladefehler (Retry anbieten).
  const iapLoadError = !iapLoading && !offline && purchasesReady() && packages.length === 0;
  const founderAvailable = slots.remaining > 0 || currentPlan === 'founder_active';

  // Trial-Status: Restlaufzeit + Enddatum für das Countdown-Banner. „trialing"
  // meint den NOCH LAUFENDEN Trial (abgelaufene zählen nicht → normale Upgrade-Ansicht).
  // NEWBIE ist explizit AUSGESCHLOSSEN: NEWBIE ist dauerhaft kostenlos und kein
  // Trial — auch nicht für Alt-Konten mit einem noch gespeicherten status='trialing'
  // aus der Zeit, als NEWBIE fälschlich als 7-Tage-Trial aktiviert wurde.
  const trialEnd = trialEndsAt ? new Date(trialEndsAt) : null;
  // eslint-disable-next-line react-hooks/purity -- vorbestehend seit Production 2f7a1e7f; Logik bewusst unverändert
  const trialing = subStatus === 'trialing' && currentPlan !== 'newbie' && (!trialEnd || trialEnd.getTime() > Date.now());
  // eslint-disable-next-line react-hooks/purity -- vorbestehend seit Production 2f7a1e7f; Logik bewusst unverändert
  const trialDaysLeft = trialEnd ? Math.max(0, Math.ceil((trialEnd.getTime() - Date.now()) / 86400000)) : null;
  const trialEndLabel = trialEnd
    ? `${String(trialEnd.getDate()).padStart(2, '0')}.${String(trialEnd.getMonth() + 1).padStart(2, '0')}.${trialEnd.getFullYear()}`
    : null;

  // Empfohlener Plan: Active (Standard-Abo). Founder wird nicht mehr angeboten.
  const recommendedPlan: SubscriptionPlan = 'active';
  // Newbie-Trial-Karte nur ohne bestehendes Abo. Founder ist nicht in CARDS und
  // wird daher nirgends als Kaufkarte gerendert.
  const visibleCards = CARDS.filter(c => activeLifetime ? c.plan === 'trainer' : c.plan === 'newbie' ? !currentPlan && !coveredByClub : true);
  const switchSourcePlan = activeLifetime && !(currentPlan === 'trainer' && (subStatus === 'active' || trialing)) ? 'active' : currentPlan;
  // Preis-Anker für die Founder-Ersparnis: echter Active-Preis aus dem Store
  // (gleiche Währung wie die angezeigten Preise), sonst Fallback auf die CHF-Angabe.
  const activePriceStr = packages.find(p => p.productId === PLAN_META.active.productId)?.priceString ?? PLAN_META.active.priceLabel.replace('/Mt.', '');
  // Jahreswahl nur, wenn der Store beide Active-Pakete liefert. Fehlt das Jahrespaket
  // (z. B. vor dem Anlegen im Store), bleibt die Abo-Seite genau wie bisher.
  const monthlyActivePkg = packages.find(p => p.productId === PRODUCT_IDS.activeMonthly) ?? null;
  const yearlyActivePkg = packages.find(p => p.productId === PRODUCT_IDS.activeYearly) ?? null;
  const hasYearly = !!monthlyActivePkg && !!yearlyActivePkg;
  const selectedActiveProduct = hasYearly ? activeProductForPeriod(activePeriod) : PLAN_META.active.productId;
  const currentActivePeriod = currentPlan === 'active' ? activePeriodOfProduct(currentStoreProduct) : null;
  const freeMonths = yearlyFreeMonths(
    (monthlyActivePkg?.raw as any)?.product?.price, (yearlyActivePkg?.raw as any)?.product?.price,
  );
  // Laufzeitwechsel einer bestehenden Active-Zahler:in (Auswahl ≠ aktuelle Laufzeit).
  const activePeriodSwitch = hasYearly && currentActivePeriod !== null && activePeriod !== currentActivePeriod;
  // Probezeit nur für Personen ohne laufendes Abo und nur beim Monatsabo.
  const trialOffer = monthlyTrialDays != null && (!currentPlan || currentPlan === 'newbie') && !coveredByClub && !activeLifetime
    && monthlyActivePkg?.priceString ? { days: monthlyTrialDays, price: monthlyActivePkg.priceString } : null;
  const trialDaysLabel = trialOffer ? `${trialOffer.days} ${t(trialOffer.days === 1 ? 'premium.day' : 'premium.days')}` : '';
  const productIdForPlan = (plan: SubscriptionPlan) => plan === 'active' ? selectedActiveProduct : PLAN_META[plan].productId;
  const packageForPlan = (plan: SubscriptionPlan) => {
    const productId = productIdForPlan(plan);
    return productId ? packages.find(p => p.productId === productId) ?? null : null;
  };

  const finish = (plan: SubscriptionPlan, bought?: { productId: string | null; expiration?: string | null }) => {
    haptic.success();   // Kauf/Aktivierung erfolgreich
    queryClient.invalidateQueries({ queryKey: ['capabilities', uid] });
    queryClient.invalidateQueries({ queryKey: ['profile', uid] });
    queryClient.invalidateQueries({ queryKey: ['userAccess', uid] });
    // Nach einem Kauf (Active/Trainer): Seite «Was du jetzt tun kannst» (Mockup 10.12.2026).
    // Newbie und Dev-Aktivierung behalten den bisherigen kurzen Hinweis.
    // Laufzeitwechsel einer bestehenden Active-Zahler:in: bisheriger Hinweis (Store stellt ggf. erst zur Verlängerung um).
    if (bought && !activePeriodSwitch && (plan === 'active' || plan === 'founder_active' || plan === 'trainer')) {
      router.replace({ pathname: '/abo-freigeschaltet', params: unlockedParamsForPurchase(plan, bought, packages) } as never);
      return;
    }
    Alert.alert(t('premium.activeTitle', { plan: PLAN_META[plan].name }), t('premium.unlocked'), [{ text: t('trainer.letsGo'), onPress: () => router.back() }]);
  };

  // iPhone: nach «Code einlösen» den neuen Stand selbst abholen und vom Server bestätigen lassen.
  const redeemSync = useRedeemCodeSync({
    uid,
    onConfirmed: plan => finish(plan),
    onPending: () => Alert.alert(t('common.notice'), t('premium.syncPending')),
  });

  /** Angemeldetes Konto oder null, nachdem der passende Hinweis gezeigt wurde. */
  const requireAccount = async (): Promise<{ id: string } | null> => {
    const account = await readCurrentAccount();
    if (account.status === 'offline') { Alert.alert(t('premium.offlineTitle'), t('premium.offlineBody')); return null; }
    if (account.status === 'signedOut') { Alert.alert(t('common.notice'), t('premium.loginRequired')); return null; }
    if (account.userId !== uid) { Alert.alert(t('common.notice'), t('premium.accountChanged')); return null; }
    return { id: account.userId };
  };

  const choose = async (plan: SubscriptionPlan) => {
    redeemSync.disarm();
    // Permanent ACTIVE needs no second ACTIVE purchase; TRAINER remains optional.
    if ((activeLifetime || coveredByClub) && plan !== 'trainer') return;
    // Interner Tester: Premium ist bereits über die Berechtigungslogik
    // freigeschaltet — keine echte Kaufabwicklung, RevenueCat wird nicht berührt.
    if (isInternalTester) {
      Alert.alert(t('premium.internalTester'), t('premium.internalTesterBody'));
      return;
    }
    const user = await requireAccount();
    if (!user) return;
    let switchFrom = switchSourcePlan;
    let storeFrom = storeRead?.ok ? storeRead.plan : null;
    if (plan !== 'newbie' && purchasesReady()) {
      const latest = await getCurrentStoreSubscription(user.id);
      if (!latest.ok) { Alert.alert(t('common.notice'), t('premium.notLoaded')); return; }
      if (!isPurchaseAccountCurrent(user.id)) { Alert.alert(t('common.notice'), t('premium.accountChanged')); return; }
      setStoreRead(latest);
      const freshPlan = resolvePurchasePlan(storedSubscription, latest);
      if (!latest.plan && freshPlan && freshPlan !== 'newbie' && !access.isLifetime) {
        Alert.alert(t('common.notice'), t('premium.syncPending'));
        return;
      }
      storeFrom = latest.plan;
      switchFrom = activeLifetime && freshPlan !== 'trainer' ? 'active' : freshPlan;
    }
    // Active monatlich ↔ jährlich: eigener, store-sicherer Pfad (sonst gilt «gleicher Plan = kein Wechsel»).
    const periodSwitch = plan === 'active' && switchFrom === 'active' && activePeriodSwitch;
    if (periodSwitch && !canSwitchActivePeriodInApp(currentActivePeriod, activePeriod, Platform.OS)) {
      Alert.alert(t('common.notice'), t('membership.switchViaStore'));
      return;
    }
    // In-App nur erlaubte Upgrades. Downgrades/gesperrte Wechsel (inkl. Founder für
    // bestehende Zahler) laufen ausschliesslich über die Store-Abo-Verwaltung.
    if (!periodSwitch && plan !== 'newbie' && switchFrom && !canSwitchPlanInApp(switchFrom, plan, { founderAvailable, platform: Platform.OS })) {
      Alert.alert(t('common.notice'), t('membership.switchViaStore'));
      return;
    }
    setLaden(plan);
    try {
      // Newbie: dauerhaft kostenlos, kein Kauf, kein Trial, kein Ablaufdatum.
      if (plan === 'newbie') {
        const { error } = await activatePlan({ userId: user.id, plan, status: 'active' });
        if (error) { Alert.alert(t('trainer.connectHintTitle'), t('premium.trialError')); return; }
        finish(plan); return;
      }
      const meta = PLAN_META[plan];
      const purchaseProductId = productIdForPlan(plan);
      if (purchasesReady() && !hasStorePackageForProduct(packages, purchaseProductId)) {
        if (__DEV__) {
          console.warn('[RevenueCat] package missing for plan', {
            plan,
            expectedProductId: purchaseProductId,
            loadedProductIds: packages.map(p => p.productId),
            loadedPackageIds: packages.map(p => p.id),
          });
        }
        Alert.alert(t('trainer.connectHintTitle'), plan === 'trainer' ? t('premium.trainerPackageUnavailable') : t('premium.packageUnavailable'));
        return;
      }
      // TOTER PFAD (Cleanup später): Founder Active wird nicht mehr angeboten und ist
      // weder Karte noch erlaubtes Wechselziel → dieser Zweig ist unerreichbar. Bewusst
      // (noch) nicht entfernt, um die Slot-/Claim-Logik nicht riskant anzufassen.
      if (plan === 'founder_active') {
        const claim = await claimFounderSlot();
        setSlots(s => ({ used: claim.remaining != null ? FOUNDER_SLOT_LIMIT - claim.remaining : s.used, remaining: claim.remaining }));
        if (!claim.ok) { haptic.warning(); Alert.alert('Founder Active', claim.error === 'Founder offer sold out' ? t('premium.founderSoldOut') : (claim.error ?? t('premium.notAvailable'))); return; }
      }
      if (iapReady) {
        const pkg = packageForPlan(plan);
        if (!pkg) return;
        // Android: bei einem Wechsel eines bestehenden bezahlten Abos den aktiven
        // Store-Produkt-Identifier bestimmen und übergeben → echter Upgrade statt
        // zweitem parallelem Abo. Fehlt er, würde Google doppelt abrechnen → dann
        // auf die Store-Abo-Verwaltung verweisen. iOS bleibt unverändert (Group).
        let oldProductIdentifier: string | null = null;
        if (Platform.OS === 'android' && storeFrom && (plan !== storeFrom || periodSwitch)) {
          oldProductIdentifier = await getActiveStoreProductId(user.id);
          if (!oldProductIdentifier) {
            haptic.warning();
            Alert.alert(t('common.notice'), t('membership.switchViaStore'));
            return;
          }
        }
        const res = await buyPackage(pkg, { oldProductIdentifier, userId: user.id });
        if (res.cancelled) return;
        if (!res.ok) {
          if (res.error?.startsWith('IAP_ACCOUNT_')) { haptic.error(); Alert.alert(t('common.notice'), t('premium.accountChanged')); return; }
          const reason = res.reason ?? 'other';
          if (reason === 'pending') haptic.warning(); else haptic.error();
          const [titleKey, bodyKey] = PURCHASE_ERROR_KEYS[reason];
          Alert.alert(t(titleKey), t(bodyKey, { plan: meta.name }));
          return;
        }
        const activation = await activatePlan({ userId: user.id, plan, periodEndsAt: res.expiration, providerProductId: purchaseProductId });
        if (activation.error) { haptic.error(); Alert.alert(t('trainer.connectHintTitle'), t(activation.pending ? 'premium.syncPending' : 'premium.activationFailed')); return; }
        if (!isPurchaseAccountCurrent(user.id)) { Alert.alert(t('common.notice'), t('premium.accountChanged')); return; }
        // Verschiebt der Store den Wechsel (bestätigter Plan ≠ gewählter), bleibt der bisherige Hinweis.
        const confirmedPlan = activation.plan ?? plan;
        finish(confirmedPlan, confirmedPlan === plan ? { productId: purchaseProductId, expiration: res.expiration } : undefined);
      } else if (purchasesReady()) {
        Alert.alert(t('trainer.connectHintTitle'), plan === 'trainer' ? t('premium.trainerPackageUnavailable') : t('premium.packageUnavailable'));
      } else if (__DEV__) {
        // Dev/Test ohne konfigurierten Store: direkt aktivieren.
        const { error } = await activatePlan({ userId: user.id, plan, periodEndsAt: new Date(Date.now() + MONTH_MS).toISOString(), providerProductId: meta.productId });
        if (error) { Alert.alert(t('trainer.connectHintTitle'), t('premium.activationFailed')); return; }
        finish(plan);
      } else {
        Alert.alert(t('premium.comingSoon'), t('premium.purchaseUnavailable'));
      }
    } finally {
      setLaden(null);
    }
  };

  const handleCancelTrial = () => {
    Alert.alert(
      t('premium.cancelTrialTitle'),
      trialEndLabel
        ? t('premium.cancelTrialBodyDate', { date: trialEndLabel })
        : t('premium.cancelTrialBody'),
      [
        { text: t('common.cancel'), style: 'cancel' },
        { text: t('premium.cancel'), style: 'destructive', onPress: async () => {
          const user = await requireAccount();
          if (!user) return;
          const { error } = await cancelTrial(user.id);
          if (error) { Alert.alert(t('trainer.connectHintTitle'), t('premium.cancelError')); return; }
          setCancelAtPeriodEnd(true);
          queryClient.invalidateQueries({ queryKey: ['capabilities'] });
          queryClient.invalidateQueries({ queryKey: ['userAccess'] });
        } },
      ],
    );
  };

  // Schutz vor Doppeltippen: solange das Einlöse-Fenster vorbereitet wird, nicht ein zweites Mal öffnen.
  const redeemOpening = useRef(false);
  const handleRedeemCode = async () => {
    if (redeemOpening.current) return;
    void trackUsage('feature_used', 'offer_code');
    if (Platform.OS === 'android') { Alert.alert(pt('redeemAndroidTitle'), pt('redeemAndroidBody')); return; }
    redeemOpening.current = true;
    try {
    const user = await requireAccount();
    if (!user) return;
    // Mit dem frischen Stand direkt vor dem Öffnen vergleichen, sonst gäbe es nach «Abbrechen» eine falsche Erfolgsmeldung.
    const before = await getCurrentStoreSubscription(user.id);
    if (before.ok) redeemSync.arm(user.id, before);
    if (!await presentOfferCodeRedemption(user.id)) {
      redeemSync.disarm();
      Alert.alert(t('common.notice'), pt('redeemUnavailable'));
    }
    } finally { redeemOpening.current = false; }
  };

  const handleRestore = async () => {
    redeemSync.disarm();
    setLaden('active');
    try {
      const user = await requireAccount();
      if (!user) return;
      const res = await restorePurchases(user.id);
      if (!res.ok) { Alert.alert(t('common.notice'), t(res.error?.startsWith('IAP_ACCOUNT_') ? 'premium.accountChanged' : 'premium.activationFailed')); return; }
      const plan = restorePlanFromResult(res, currentPlan);
      if (!plan) { haptic.warning(); Alert.alert(t('premium.noneFound'), t('premium.noneFoundBody')); return; }
      const activation = await activatePlan({ userId: user.id, plan, periodEndsAt: res.expiration });
      if (activation.error) { Alert.alert(t('common.notice'), t(activation.pending ? 'premium.syncPending' : 'premium.activationFailed')); return; }
      if (!isPurchaseAccountCurrent(user.id)) { Alert.alert(t('common.notice'), t('premium.accountChanged')); return; }
      queryClient.invalidateQueries({ queryKey: ['capabilities', user.id] });
      queryClient.invalidateQueries({ queryKey: ['profile', user.id] });
      queryClient.invalidateQueries({ queryKey: ['userAccess', user.id] });
      haptic.success();
      Alert.alert(t('premium.restored'), t('premium.restoredBody'), [{ text: 'OK', onPress: () => router.back() }]);
    } catch { Alert.alert(t('common.notice'), t('premium.activationFailed')); }
    finally { setLaden(null); }
  };

  return (
    <SafeAreaView style={S.safe} edges={STACK_SCREEN_EDGES}>
      <TouchableOpacity style={S.closeBtn} onPress={() => router.back()} activeOpacity={0.7}>
        <Ionicons name="close" size={20} color={C.muted} />
      </TouchableOpacity>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={S.scroll}>
        <View style={S.header}>
          <View style={S.headerRing}>
            <LinearGradient colors={[`${C.accent}25`, `${C.accent}08`]} style={StyleSheet.absoluteFill} />
            <Ionicons name={trialing ? 'hourglass' : 'star'} size={34} color={C.accent} />
          </View>
          <Text style={S.headerTitel}>{trialing ? t('premium.secureAccess') : (currentPlan ? t('premium.yourPlan') : t('premium.chooseAnyvo'))}</Text>
          <Text style={S.headerSub}>
            {trialing
              ? t('premium.chooseBeforeTrialEnds')
              : currentPlan === 'newbie' && !coveredByClub
                ? t('premium.newbieFreeNotice')
                : t(hasYearly ? 'premium.monthlyOrYearlyCancelable' : 'premium.monthlyCancelable')}
          </Text>
        </View>

        {/* Trial-Countdown: motiviert zum Wechsel Testversion → Active, bevor der
            Zugriff endet. Nur während der laufenden Testphase (nicht bei Lifetime). */}
        {trialing && !access.isLifetime && (
          <View style={S.trialBanner}>
            <View style={S.trialIcon}><Ionicons name="hourglass-outline" size={20} color={C.warning} /></View>
            <View style={{ flex: 1 }}>
              <Text style={S.trialTitle}>
                {trialDaysLeft != null
                  ? (trialDaysLeft === 0 ? t('premium.trialEndsToday') : t('premium.trialDaysLeft', { days: trialDaysLeft, unit: trialDaysLeft === 1 ? t('premium.day') : t('premium.days') }))
                  : t('premium.trialActive')}
              </Text>
              <Text style={S.trialSub}>
                {cancelAtPeriodEnd
                  ? (trialEndLabel
                      ? t('premium.cancelledAccessEndsDate', { date: trialEndLabel })
                      : t('premium.cancelledAccessEnds'))
                  : (trialEndLabel
                      ? t('premium.trialEndsDate', { date: trialEndLabel })
                      : t('premium.secureFullAccess'))}
              </Text>
              {!cancelAtPeriodEnd && (
                <Text style={S.trialCancelLink} onPress={handleCancelTrial}>{t('premium.cancelTrialLink')}</Text>
              )}
            </View>
          </View>
        )}

        {access.isLifetime && (
          <View style={[S.card, S.cardCurrent]}>
            <View style={S.cardHead}>
              <View style={{ flex: 1 }}>
                <View style={S.nameRow}>
                  <Text style={S.cardName}>{!activeLifetime && access.hasTrainerAccess ? t('premium.lifetimeTrainerActive') : t('premium.lifetimeActive')}</Text>
                  <View style={S.badge}><Text style={S.badgeTxt}>LIFETIME</Text></View>
                </View>
              </View>
            </View>
            <View style={S.featureList}>
              <View style={S.featureRow}>
                <Ionicons name="checkmark-circle" size={15} color={C.accent} />
                <Text style={S.featureTxt}>{t('premium.lifetimeFeature')}</Text>
              </View>
            </View>
          </View>
        )}
        {(coveredByClub || (access.source === 'tester' && !access.isLifetime)) && (
          <View style={[S.card, S.cardCurrent]}>
            <View style={S.nameRow}>
              <Ionicons name={coveredByClub ? 'people' : 'flask'} size={18} color={C.accent} />
              <Text style={S.cardName}>{t(coveredByClub ? 'premium.clubTitle' : 'premium.testerTitle')}</Text>
            </View>
            <Text style={S.accessBody}>{t(coveredByClub ? 'premium.clubBody' : 'premium.testerBody')}</Text>
          </View>
        )}

        {(!access.isLifetime || activeLifetime) && (<>
        {/* Echter Lade-/Fehlerzustand, statt sofort „—"/„nicht geladen" zu zeigen. */}
        {iapLoading && (
          <View style={S.loadingRow}><ActivityIndicator color={C.accent} /><Text style={S.loadingTxt}>{t('auth.recoveryChecking')}</Text></View>
        )}
        {offline && !iapLoading && (
          <View style={[S.card, S.offlineRow]}>
            <Ionicons name="cloud-offline-outline" size={20} color={C.warning} />
            <View style={{ flex: 1 }}>
              <Text style={S.periodName}>{t('premium.offlineTitle')}</Text>
              <Text style={S.periodHint}>{t('premium.offlineBody')}</Text>
            </View>
            <TouchableOpacity onPress={loadIap} accessibilityRole="button" hitSlop={12} activeOpacity={0.7}>
              <Text style={S.offlineRetry}>{t('connect.retry')}</Text>
            </TouchableOpacity>
          </View>
        )}
        {iapLoadError && (
          <TouchableOpacity onPress={loadIap} style={S.retryRow} activeOpacity={0.8}>
            <Ionicons name="refresh" size={16} color={C.accent} />
            <Text style={S.retryTxt}>{t('premium.notLoaded')} · {t('connect.retry')}</Text>
          </TouchableOpacity>
        )}
        {visibleCards.map(card => {
          const meta = PLAN_META[card.plan];
          const isCurrentPlan = currentPlan === card.plan && (!activeLifetime || subStatus === 'active' || trialing);
          // Laufzeitwahl auf der Active-Karte; bei bestehendem Active nur mit bekannter Laufzeit.
          const clubCard = card.plan === 'active' && coveredByClub;
          const showPeriods = card.plan === 'active' && !clubCard && hasYearly && (!isCurrentPlan || currentActivePeriod !== null);
          const periodSwitchCard = card.plan === 'active' && isCurrentPlan && activePeriodSwitch;
          const isCurrent = isCurrentPlan && !periodSwitchCard;
          const soldOut = card.founder && !founderAvailable;
          const busy = laden === card.plan;
          const pkg = packageForPlan(card.plan);
          const pkgPrice = pkg?.priceString;
          const isRec = card.plan === recommendedPlan && !isCurrent && !soldOut && !clubCard;
          const filled = card.founder || card.plan === 'trainer' || isRec;   // Gradient-CTA
          const missingStorePackage = card.plan !== 'newbie' && purchasesReady() && !pkg && !iapLoading;
          // Gesperrter Wechsel (Downgrade / nicht erlaubt) → nicht kaufbar, Hinweis auf Store.
          const blockedSwitch = card.plan !== 'newbie' && !isCurrent && !soldOut && (periodSwitchCard
            ? !canSwitchActivePeriodInApp(currentActivePeriod, activePeriod, Platform.OS)
            : !canSwitchPlanInApp(switchSourcePlan, card.plan, { founderAvailable, platform: Platform.OS }));
          const trialCard = card.plan === 'active' && !isCurrentPlan && (!showPeriods || activePeriod === 'monthly') ? trialOffer : null;
          const ctaLabel = card.plan === 'newbie' ? t('premium.startFree')
            : periodSwitchCard ? t(activePeriod === 'yearly' ? 'premium.switchToYearly' : 'premium.switchToMonthly')
            : trialing ? t('premium.switchToPlan', { plan: meta.name })
            : trialCard ? t('premium.tryFreeDays', { days: trialDaysLabel })
            : showPeriods && activePeriod === 'yearly' ? t('premium.choosePlanYearly', { plan: meta.name })
            : t('premium.choosePlan', { plan: meta.name });
          return (
            <View key={card.plan} style={[S.card, card.founder && S.cardFounder, isRec && !card.founder && S.cardRec, isCurrent && S.cardCurrent]}>
              {isRec && (
                <View style={S.recStrip}>
                  <Ionicons name="star" size={11} color={C.accentText} />
                  <Text style={S.recStripTxt}>{card.founder ? t('premium.bestPrice') : t('premium.recommended')}</Text>
                </View>
              )}
              <View style={S.cardHead}>
                <View style={{ flex: 1 }}>
                  <View style={S.nameRow}>
                    <Text style={S.cardName}>{meta.name}</Text>
                    {card.badgeKey && <View style={[S.badge, card.founder && S.badgeFounder]}><Text style={[S.badgeTxt, card.founder && { color: '#04201b' }]}>{t(card.badgeKey, { limit: FOUNDER_SLOT_LIMIT })}</Text></View>}
                  </View>
                  {!showPeriods && !clubCard && <View style={S.priceRow}>
                    <Text style={S.cardPrice}>{pkgPrice ?? (iapLoading ? '…' : meta.priceLabel)}</Text>
                    {pkgPrice && <Text style={S.perMonth}>{t('premium.perMonth')}</Text>}
                    {/* Ersparnis ggü. Active hervorheben (Conversion-Anker für Trial-Nutzer). */}
                    {card.founder && founderAvailable && <Text style={S.savings}>{t('premium.instead', { price: activePriceStr })}</Text>}
                  </View>}
                  {showPeriods && (['monthly', 'yearly'] as const).map(period => {
                    const selected = activePeriod === period;
                    const periodPkg = period === 'yearly' ? yearlyActivePkg : monthlyActivePkg;
                    const isCurrentPeriod = isCurrentPlan && currentActivePeriod === period;
                    return (
                      <TouchableOpacity key={period} style={[S.periodOpt, selected && S.periodOptSel]} activeOpacity={0.8}
                        accessibilityRole="radio" accessibilityState={{ selected }}
                        onPress={() => { haptic.selection(); setActivePeriod(period); }}>
                        <View style={[S.periodDot, selected && S.periodDotSel]} />
                        <View style={{ flex: 1 }}>
                          <View style={S.nameRow}>
                            <Text style={S.periodName}>{t(period === 'yearly' ? 'premium.periodYearly' : 'premium.periodMonthly')}</Text>
                            {period === 'monthly' && trialOffer && !isCurrentPlan && (
                              <View style={S.giftBadge}><Text style={S.giftTxt}>{t('premium.daysFree', { days: trialDaysLabel })}</Text></View>
                            )}
                            {period === 'yearly' && freeMonths != null && freeMonths >= 1 && (
                              <View style={S.giftBadge}><Text style={S.giftTxt}>{freeMonths === 1 ? t('premium.oneMonthFree') : t('premium.monthsFree', { months: freeMonths })}</Text></View>
                            )}
                          </View>
                          <Text style={S.periodHint}>{isCurrentPeriod ? t('premium.current') : t(period === 'yearly' ? 'premium.periodYearlyHint' : 'premium.periodMonthlyHint')}</Text>
                        </View>
                        <View style={{ alignItems: 'flex-end' }}>
                          <Text style={S.periodPrice}>{periodPkg?.priceString ?? '…'}</Text>
                          <Text style={S.periodHint}>{t(period === 'yearly' ? 'premium.perYear' : 'premium.perMonth')}</Text>
                        </View>
                      </TouchableOpacity>
                    );
                  })}
                  {card.founder && <Text style={S.founderSlots}>{founderAvailable ? t('premium.slotsLeft', { remaining: slots.remaining, limit: FOUNDER_SLOT_LIMIT }) : t('premium.soldOut')}</Text>}
                </View>
              </View>

              <View style={S.featureList}>
                {card.features.map(f => (
                  <View key={f} style={S.featureRow}>
                    <Ionicons name="checkmark-circle" size={15} color={C.accent} />
                    <Text style={S.featureTxt}>{t(f)}</Text>
                  </View>
                ))}
              </View>

              {clubCard ? (
                <View style={S.currentTag}><Ionicons name="checkmark" size={15} color={C.accent} /><Text style={S.currentTxt}>{t('premium.clubCovered')}</Text></View>
              ) : isCurrent ? (
                <View style={S.currentTag}><Ionicons name="checkmark" size={15} color={C.accent} /><Text style={S.currentTxt}>{t('premium.current')}</Text></View>
              ) : soldOut ? (
                <View style={S.soldOut}><Text style={S.soldOutTxt}>{t('premium.founderSoldOut')}</Text></View>
              ) : blockedSwitch ? (
                <View style={S.soldOut}><Text style={S.soldOutTxt}>{t('membership.switchViaStore')}</Text></View>
              ) : missingStorePackage ? (
                <TouchableOpacity style={S.soldOut} onPress={() => Alert.alert(t('trainer.connectHintTitle'), card.plan === 'trainer' ? t('premium.trainerPackageUnavailable') : t('premium.packageUnavailable'))} activeOpacity={0.75}>
                  <Text style={S.soldOutTxt}>{t('premium.notLoaded')}</Text>
                </TouchableOpacity>
              ) : (
                <AnimatedPressable accessibilityRole="button" accessibilityLabel={ctaLabel} style={[S.cta, !filled && S.ctaAlt]} scale={0.97} onPress={() => choose(card.plan)} disabled={busy}>
                  {filled && <LinearGradient colors={['#00FFCC', '#00f0c8']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />}
                  {busy ? <ActivityIndicator color={filled ? C.accentText : C.white} /> : (
                    <Text style={[S.ctaTxt, filled ? { color: C.accentText } : { color: C.white }]}>
                      {ctaLabel}
                    </Text>
                  )}
                </AnimatedPressable>
              )}
              {trialCard && (
                <Text style={S.periodLegal}>{t('premium.trialThenMonthly', { days: trialDaysLabel, price: trialCard.price })}</Text>
              )}
              {showPeriods && activePeriod === 'yearly' && !isCurrent && yearlyActivePkg?.priceString && (
                <Text style={S.periodLegal}>{t('premium.yearlyRenewNotice', { price: yearlyActivePkg.priceString })}</Text>
              )}
            </View>
          );
        })}

        {/* Partner-Codes (Pokusa, 17.12.2026): iPhone = Apple-Einlösefenster, Android = Hinweis aufs Google-Kauffenster. */}
        {Platform.OS !== 'web' && hasPartnerOffer && <OfferCodeRedeemBox onPress={() => { void handleRedeemCode(); }} disabled={laden !== null} />}
        <TouchableOpacity onPress={handleRestore} disabled={laden !== null} style={S.restoreBtn} activeOpacity={0.7}>
          <Text style={S.restoreTxt}>{t('premium.restore')}</Text>
        </TouchableOpacity>
        </>)}
        {/* Vereine finden ihr Angebot dort, wo man Abos sucht (Kauf selbst: /club-purchase). */}
        <ClubPlansCard />
        {(!access.isLifetime || activeLifetime) && <Text style={S.legal}>{t('premium.autoRenewNotice')}</Text>}
        {(!access.isLifetime || activeLifetime) && <Text style={S.legal}>{t('premium.legal')}</Text>}
        <View style={S.linksRow}>
          <Text style={S.link} accessibilityRole="link" onPress={() => openLegalLink(EULA_URL)}>{t('premium.terms')}</Text>
          <Text style={S.legal}>·</Text>
          <Text style={S.link} accessibilityRole="link" onPress={() => openLegalLink(PRIVACY_URL)}>{t('premium.privacy')}</Text>
        </View>
        <View style={{ height: 30 }} />
      </ScrollView>
    </SafeAreaView>
  );
}

const S = StyleSheet.create({
  periodOpt:     { flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: 1, borderColor: '#2a2a2a', borderRadius: 14, paddingVertical: 11, paddingHorizontal: 12, marginTop: 8 },
  periodOptSel:  { borderColor: C.accent, backgroundColor: `${C.accent}12` },
  periodDot:     { width: 18, height: 18, borderRadius: 9, borderWidth: 2, borderColor: '#555' },
  periodDotSel:  { borderWidth: 6, borderColor: C.accent },
  periodName:    { color: C.white, fontSize: 15, fontWeight: '700' },
  periodHint:    { color: C.muted, fontSize: 12, marginTop: 2 },
  periodPrice:   { color: C.white, fontSize: 16, fontWeight: '800' },
  giftBadge:     { backgroundColor: `${C.accent}22`, borderRadius: 6, paddingHorizontal: 6, paddingVertical: 2 },
  giftTxt:       { color: C.accent, fontSize: 11, fontWeight: '700' },
  periodLegal:   { color: C.muted, fontSize: 11, lineHeight: 16, marginTop: 10 },
  safe:     { flex: 1, backgroundColor: C.bg },
  scroll:   { paddingHorizontal: 18, paddingBottom: 40 },
  closeBtn: { alignSelf: 'flex-end', padding: 16, marginRight: 4 },
  header:   { alignItems: 'center', paddingTop: 2, paddingBottom: 18, gap: 8 },
  headerRing:{ width: 68, height: 68, borderRadius: 34, borderWidth: 1, borderColor: `${C.accent}30`, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  headerTitel:{ fontSize: 23, color: C.white, fontWeight: '900', letterSpacing: -0.5 },
  headerSub:  { fontSize: 13, color: C.muted, textAlign: 'center' },

  trialBanner: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: C.warningDim, borderWidth: 1, borderColor: 'rgba(255,184,0,0.35)', borderRadius: 16, padding: 14, marginBottom: 16 },
  trialIcon:   { width: 38, height: 38, borderRadius: 12, backgroundColor: 'rgba(255,184,0,0.14)', alignItems: 'center', justifyContent: 'center' },
  trialTitle:  { fontSize: 15, color: C.white, fontWeight: '900', letterSpacing: -0.2 },
  trialSub:    { fontSize: 12, color: 'rgba(255,255,255,0.72)', marginTop: 2, lineHeight: 16 },
  trialCancelLink: { fontSize: 12, color: C.warning, fontWeight: '800', marginTop: 8, textDecorationLine: 'underline' },

  card:        { backgroundColor: C.card, borderRadius: 20, borderWidth: 1, borderColor: C.border, padding: 16, marginBottom: 12 },
  cardFounder: { borderColor: C.accent, backgroundColor: 'rgba(0,245,212,0.06)' },
  cardRec:     { borderColor: C.accent, backgroundColor: 'rgba(0,255,204,0.05)' },
  cardCurrent: { borderColor: C.accentMid },
  recStrip:    { flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-start', backgroundColor: C.accent, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 3, marginBottom: 10 },
  recStripTxt: { fontSize: 10, color: C.accentText, fontWeight: '900', letterSpacing: 0.6 },
  priceRow:    { flexDirection: 'row', alignItems: 'baseline', gap: 8, marginTop: 4 },
  savings:     { fontSize: 12, color: C.muted, fontWeight: '600', textDecorationLine: 'line-through' },
  cardHead:    { flexDirection: 'row', alignItems: 'flex-start' },
  nameRow:     { flexDirection: 'row', alignItems: 'center', gap: 8 },
  cardName:    { fontSize: 18, color: C.white, fontWeight: '900', letterSpacing: -0.3 },
  badge:       { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 8, backgroundColor: C.cardAlt, borderWidth: 1, borderColor: C.border },
  badgeFounder:{ backgroundColor: C.accent, borderColor: C.accent },
  badgeTxt:    { fontSize: 10, color: C.muted, fontWeight: '800', letterSpacing: 0.5 },
  perMonth:    { fontSize: 12, color: C.muted },
  offlineRow:  { flexDirection: 'row', alignItems: 'center', gap: 12 },
  offlineRetry:{ fontSize: 14, color: C.accent, fontWeight: '800' },
  cardPrice:   { fontSize: 15, color: C.white, fontWeight: '700' },
  founderSlots:{ fontSize: 12, color: C.accent, fontWeight: '700', marginTop: 3 },

  featureList: { marginTop: 12, gap: 7 },
  featureRow:  { flexDirection: 'row', alignItems: 'center', gap: 8 },
  accessBody:  { fontSize: 13, lineHeight: 19, color: 'rgba(255,255,255,0.82)', marginTop: 6 },
  featureTxt:  { fontSize: 13, color: 'rgba(255,255,255,0.82)' },

  cta:    { height: 48, borderRadius: 14, alignItems: 'center', justifyContent: 'center', overflow: 'hidden', marginTop: 14 },
  ctaAlt: { backgroundColor: C.cardAlt, borderWidth: 1, borderColor: C.borderLight },
  ctaTxt: { fontSize: 14.5, fontWeight: '800' },
  currentTag: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, marginTop: 14, paddingVertical: 12, borderRadius: 14, backgroundColor: C.accentDim },
  currentTxt: { fontSize: 14, color: C.accent, fontWeight: '800' },
  soldOut:    { alignItems: 'center', marginTop: 14, paddingVertical: 12, borderRadius: 14, backgroundColor: C.cardAlt },
  soldOutTxt: { fontSize: 14, color: C.muted, fontWeight: '700' },

  restoreBtn: { alignItems: 'center', paddingVertical: 14, marginTop: 4 },
  restoreTxt: { fontSize: 13, color: C.muted, fontWeight: '600' },
  loadingRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, paddingVertical: 24 },
  loadingTxt: { fontSize: 13, color: C.muted },
  retryRow:   { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingVertical: 16, marginBottom: 8, borderRadius: 14, borderWidth: 1, borderColor: C.border, backgroundColor: C.card },
  retryTxt:   { fontSize: 13, color: C.white, fontWeight: '700' },
  legal:      { fontSize: 12, color: C.subtle, textAlign: 'center', marginTop: 4 },
  linksRow:   { flexDirection: 'row', justifyContent: 'center', gap: 8, marginTop: 6 },
  link:       { fontSize: 12, color: C.accent, fontWeight: '600' },
});
