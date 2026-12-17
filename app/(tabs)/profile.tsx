import { LIFESTYLE_LABEL, useDogLifestyle } from "@/stores/dogLifestyle";
import { useTranslation } from "react-i18next";
import { setTapInsteadOfHold, useTapInsteadOfHold } from '@/features/tracking/holdAlternative';
import { useClubHubT } from "@/features/club-hub/i18n";
import { badgeText } from "@/features/anyvo-connect/connectModel";
import { useConnectOverview } from "@/features/anyvo-connect/useConnectOverview";
import { useCommunityT } from "@/features/community/i18n";
import { HOME_ZONE_NS } from "@/features/home-zone/i18n";
import { DATA_EXPORT_NS } from "@/features/data-export/i18n";
import { OFFLINE_MAPS_NS } from "@/features/offline-maps/i18n";
import { AnimatedPressable } from "@/components/ui/AnimatedPressable";
import { Glass, isGlass } from "@/components/ui/Glass";
import { C } from "@/constants/colors";
import { useDogs } from "@/hooks/useDogs";
import { usePlan } from "@/hooks/usePlan";
import { useCapabilities } from "@/hooks/useCapabilities";
import { useDiagnosticsAccess } from "@/hooks/useDiagnosticsAccess";
import { useAccess } from "@/hooks/useAccess";
import { reportScroll } from "@/stores/liveBarScroll";
import { useNotificationSetting } from "@/hooks/useNotificationSetting";
import { useAppLockSetting } from "@/hooks/useAppLockSetting";
import { getInstalledBuild, getInstalledVersion, getStoreUpdateStatus, subscribeStoreUpdateStatus } from "@/features/updates/storeVersion";
import { formatStartDiagnosis, loadStartDiagnosis, type StartDiagnosis } from "@/lib/otaStartDiagnosis";
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { usePartnerT } from '@/features/partners/i18n';
import { activeOffers } from '@/features/partners/offers';
// expo-local-authentication defensiv laden (nativ; ohne Modul kein Crash).
const LocalAuth: typeof import("expo-local-authentication") | null =
  (() => { try { return require("expo-local-authentication"); } catch { return null; } })();
import { useAutoDetectSetting } from "@/hooks/useAutoDetectSetting";
import { useVolumeKeyArticleSetting } from "@/hooks/useVolumeKeyArticleSetting";
import { useTrackWeatherSetting } from "@/features/track-weather/setting";
import { useStepLengthSetting } from "@/hooks/useStepLengthSetting";
import { useCrashReporting } from "@/hooks/useCrashReporting";
import { useUsageStats } from "@/hooks/useUsageStats";
import { useUsageStatsAccess } from "@/hooks/useUsageStatsAccess";
import { useProfile } from "@/hooks/useProfile";
import { useSession } from "@/hooks/useSession";
import { useTrainingSessions } from "@/hooks/useTrainingSessions";
import { signOut, deleteAccount } from "@/services/auth";
import { LEGAL_CONTACT_EMAIL } from "@/constants/legal";
import { getPlanSubscription, cancelTrial } from "@/services/subscriptionService";
import { setShareTrainingsDefault } from "@/services/profileService";
import { getMyInvitations } from "@/services/umfrageService";
import type { TrainerUmfrage } from "@/types/umfrage";
import { supabase, SUPABASE_BACKEND_ENV } from "@/lib/supabase";
import { queryClient } from "@/lib/queryClient";
import { openStoreReviewPage } from "@/lib/storeReview";
import { ALLE_SPARTEN, DEFAULT_SPARTEN } from "@/constants/sparten";
import { useT, NATIVE_NAME, getSpeechLocale } from "@/i18n";
import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import { useFocusEffect, useRouter } from "expo-router";
import { useTabScrollToTop } from "@/hooks/useTabScrollToTop";
import {
    Alert,
    Image,
    type ImageSourcePropType,
    Linking,
    Platform,
    ScrollView,
    StyleSheet,
    Switch,
    Text,
    TouchableOpacity,
    View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { SparteBadge } from "@/components/training/SparteBadge";
import { DISCIPLINES } from "@/constants/disciplines";
import { SPARTEN_STIL } from "@/constants/spartenStil";
import { useTabContentBottomInset } from '@/hooks/useTabContentBottomInset';

type IconName = React.ComponentProps<typeof Ionicons>["name"];

/** Sparten-Kachel (Buchstabe) für eine Profil-Sparte, falls es eine gibt (IGP, Begleithund … haben keine). */
function badgeKey(label: string): string | null {
  const key = DISCIPLINES.find(d => d.label === label && !d.custom)?.key;
  return key && SPARTEN_STIL[key]?.buchstabe ? key : null;
}

function EinstellungZeile({
  icon,
  label,
  sub,
  wert,
  gefahr,
  onPress,
}: {
  icon: IconName;
  label: string;
  /** Kurze Erklärung unter dem Titel (z. B. wofür der Vereinshub ist). */
  sub?: string;
  wert?: string;
  gefahr?: boolean;
  onPress?: () => void;
}) {
  return (
    <TouchableOpacity
      style={s.zeile}
      onPress={onPress}
      activeOpacity={0.7}
      disabled={!onPress}
    >
      <View style={[s.zeileIcon, gefahr && s.zeileIconGefahr]}>
        <Ionicons name={icon} size={17} color={gefahr ? C.danger : C.muted} />
      </View>
      {sub ? (
        <View style={{ flex: 1 }}>
          <Text style={[s.zeileLabel, { flex: 0 }, gefahr && { color: C.danger }]}>{label}</Text>
          <Text style={s.zeileSub}>{sub}</Text>
        </View>
      ) : (
        <Text style={[s.zeileLabel, gefahr && { color: C.danger }]}>{label}</Text>
      )}
      <View style={s.zeileRechts}>
        {wert && <Text style={s.zeileWert}>{wert}</Text>}
        {!gefahr && (
          <Ionicons name="chevron-forward" size={14} color={C.subtle} />
        )}
      </View>
    </TouchableOpacity>
  );
}

type GruppeId = 'konto' | 'track' | 'sparten' | 'hilfe';

// Gruppen-Icons im Stil der Sparten-Icons (dunkles Glas, Mint-Buchstabe, PR #542).
// Fährten nutzt das vorhandene Fährte-Icon. Bilder: assets/images/profil/ (300 × 300 px,
// Kachel 80 %, darum wie SparteBadge um 1024/820 grösser gezeichnet).
const GRUPPEN_BILD: Record<Exclude<GruppeId, 'track'>, ImageSourcePropType> = {
  konto: require('@/assets/images/profil/konto.png'),
  sparten: require('@/assets/images/profil/sparten.png'),
  hilfe: require('@/assets/images/profil/hilfe.png'),
};
const GRUPPEN_ICON = 36;
const GRUPPEN_BILD_GROESSE = GRUPPEN_ICON * (1024 / 820);

function GruppeIcon({ id }: { id: GruppeId }) {
  if (id === 'track') return <SparteBadge sparteKey="faehrte" size={GRUPPEN_ICON} />;
  const off = (GRUPPEN_ICON - GRUPPEN_BILD_GROESSE) / 2;
  return (
    <View style={{ width: GRUPPEN_ICON, height: GRUPPEN_ICON }} accessible={false} importantForAccessibility="no-hide-descendants">
      <Image
        source={GRUPPEN_BILD[id]}
        style={{ position: 'absolute', width: GRUPPEN_BILD_GROESSE, height: GRUPPEN_BILD_GROESSE, left: off, top: off }}
        resizeMode="contain"
      />
    </View>
  );
}

/** Einklappbare Einstellungs-Gruppe: Kopf mit Icon, Titel, Kurzinhalt und Anzahl; Inhalt nur, wenn offen. */
function EinstellungGruppe({
  id, titel, sub, anzahl, offen, onToggle, testID, children,
}: {
  id: GruppeId;
  titel: string;
  sub: string;
  anzahl: number;
  offen: boolean;
  onToggle: () => void;
  testID?: string;
  children: React.ReactNode;
}) {
  return (
    <View style={[s.karte, s.gruppe, offen && s.gruppeOffen, isGlass && s.glassTransparent]}>{isGlass && <Glass style={s.glassBg} />}
      <TouchableOpacity
        style={s.gruppeKopf}
        onPress={onToggle}
        activeOpacity={0.7}
        accessibilityRole="button"
        accessibilityLabel={titel}
        accessibilityHint={sub}
        accessibilityState={{ expanded: offen }}
        testID={testID}
      >
        <GruppeIcon id={id} />
        <View style={{ flex: 1 }}>
          <Text style={s.gruppeTitel} numberOfLines={1}>{titel}</Text>
          <Text style={s.zeileSub} numberOfLines={1}>{sub}</Text>
        </View>
        <Text style={s.gruppeAnzahl}>{anzahl}</Text>
        <Ionicons name={offen ? 'chevron-up' : 'chevron-down'} size={16} color={C.accent} />
      </TouchableOpacity>
      {offen ? (<>
        <View style={s.trenner} />
        {children}
      </>) : null}
    </View>
  );
}

export default function ProfilScreen() {
  const bottomInset = useTabContentBottomInset();
  const router = useRouter();
  const tc = useCommunityT();
  const { overview: connectOverview } = useConnectOverview();
  const connectBadge = badgeText(connectOverview?.badge ?? 0);
  const scrollRef = useTabScrollToTop();
  const { user } = useSession();
  const { dogs } = useDogs();
  const { sessions } = useTrainingSessions();
  const { profile, refresh: refreshProfile } = useProfile();

  const toggleShare = async (value: boolean) => {
    if (!user?.id) return;
    await setShareTrainingsDefault(user.id, value);
    refreshProfile();
  };

  const { t, locale } = useT();
  const pt = usePartnerT();
  const hasPartnerOffer = useMemo(() => activeOffers().length > 0, []);
  const tClub = useClubHubT();
  const { t: homeZoneText } = useTranslation(HOME_ZONE_NS);
  const { t: dataExportText } = useTranslation(DATA_EXPORT_NS);
  const { t: offlineMapsText } = useTranslation(OFFLINE_MAPS_NS);
  const storeUpdateStatus = useSyncExternalStore(subscribeStoreUpdateStatus, getStoreUpdateStatus, getStoreUpdateStatus);
  const spracheLabel = NATIVE_NAME[locale];
  const { lifestyle } = useDogLifestyle(user?.id);
  // Diagnose der OTA-Startprüfung (nur lokal, letzter Eintrag); beim Öffnen des Profils neu lesen.
  const [startDiagnosis, setStartDiagnosis] = useState<StartDiagnosis | null>(null);
  useFocusEffect(useCallback(() => {
    let alive = true;
    void loadStartDiagnosis().then(d => { if (alive) setStartDiagnosis(d); });
    return () => { alive = false; };
  }, []));
  const startDiagnosisText = startDiagnosis ? formatStartDiagnosis(startDiagnosis, t, getSpeechLocale(locale)) : null;

  const benachrichtigungen = useNotificationSetting(user?.id);
  const crashReporting = useCrashReporting();
  const usageStats = useUsageStats();
  const zahlenZugang = useUsageStatsAccess(user?.id);
  const winkelErkennung = useAutoDetectSetting();
  const volumeKeyArticle = useVolumeKeyArticleSetting();
  const trackWeather = useTrackWeatherSetting();
  const tapInsteadOfHold = useTapInsteadOfHold();

  const showShortcutHelp = () => Alert.alert(t('profile.shortcutObject'), t('profile.shortcutHelp'));

  const [einladungen, setEinladungen] = useState<TrainerUmfrage[]>([]);
  // Einstellungs-Gruppen: höchstens eine offen; erneutes Tippen schliesst sie.
  const [offeneGruppe, setOffeneGruppe] = useState<GruppeId | null>(null);
  const gruppeUmschalten = (id: GruppeId) => setOffeneGruppe(g => (g === id ? null : id));
  useEffect(() => { if (user?.id) getMyInvitations(user.id).then(setEinladungen); }, [user?.id]);

  const [aktiveSparten, setAktiveSparten] = useState<string[]>(DEFAULT_SPARTEN);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- vorbestehend seit Production 2f7a1e7f; Logik bewusst unverändert
  useEffect(() => { setAktiveSparten(profile?.aktive_sparten ?? DEFAULT_SPARTEN); }, [profile?.aktive_sparten]);

  const aktiveSpartenListe = ALLE_SPARTEN.filter(sp => aktiveSparten.includes(sp.id));

  const toggleSparte = async (id: string) => {
    const neu = aktiveSparten.includes(id) ? aktiveSparten.filter(x => x !== id) : [...aktiveSparten, id];
    setAktiveSparten(neu);
    if (!user?.id) return;
    await supabase.from('profiles').update({ aktive_sparten: neu }).eq('id', user.id);
    queryClient.invalidateQueries({ queryKey: ['profile'] });
  };

  const handleBenachrichtigungen = async (value: boolean) => {
    const { blocked } = await benachrichtigungen.toggle(value);
    if (blocked) {
      Alert.alert(t('profile.notificationsBlocked'), t('profile.notificationsBlockedBody'), [
        { text: t('common.later'), style: 'cancel' },
        { text: t('profile.openSettings'), onPress: benachrichtigungen.openSystemSettings },
      ]);
    }
  };

  const appLock = useAppLockSetting();
  const stepLength = useStepLengthSetting();

  // App-Sperre umschalten: beim Aktivieren prüfen, ob Biometrie/Geräte-Code
  // eingerichtet ist — sonst Hinweis und nicht aktivieren.
  const handleAppLock = async (value: boolean) => {
    if (value) {
      if (!LocalAuth) {
        Alert.alert(t('premium.notAvailable'), t('profile.appLockUnavailable'));
        return;
      }
      const hasHw = await LocalAuth.hasHardwareAsync().catch(() => false);
      const enrolled = await LocalAuth.isEnrolledAsync().catch(() => false);
      if (!hasHw || !enrolled) {
        Alert.alert(
          t('profile.appLockNotConfigured'),
          t('profile.appLockNotConfiguredBody'),
        );
        return;
      }
    }
    await appLock.setAppLock(value);
  };

  const { expiresAt } = usePlan();
  const { isPro, isTrainerModule, hasClubRights, plan } = useCapabilities();
  const diagnosticsAccess = useDiagnosticsAccess();   // intern: Diagnose-Bereich (fail closed)
  const { access } = useAccess();
  // Sichtbares Plan-Label für die Mitgliedschafts-Row. „Lifetime"/Sonderrechte
  // werden NIE als solche benannt → neutral „Dauerhaft freigeschaltet".
  const membershipLabel =
    access.planType === 'trainer'        ? t('membership.trainer')
    : access.planType === 'founder_active' ? t('membership.founder')
    : access.planType === 'active'         ? t('membership.active')
    : access.isLifetime                    ? t('membership.permanentAccess')
    : t('membership.free');
  const PLAN_LABEL = { free: 'Free', pro: 'Active', trainer: 'Trainer' } as const;

  // Trial-Status fürs Abo-Karten-UI (Kündigen / gekündigt-Hinweis).
  const [trialSub, setTrialSub] = useState<{ status: string | null; trialEndsAt: string | null; cancelAtPeriodEnd: boolean } | null>(null);
  useEffect(() => {
    const uid = user?.id;
    if (!uid) return;
    getPlanSubscription(uid).then(s => { if (s) setTrialSub({ status: s.status, trialEndsAt: s.trial_ends_at, cancelAtPeriodEnd: s.cancel_at_period_end === true }); });
  }, [user?.id]);

  const trialEnd = trialSub?.trialEndsAt ? new Date(trialSub.trialEndsAt) : null;
  // eslint-disable-next-line react-hooks/purity -- vorbestehend seit Production 2f7a1e7f; Logik bewusst unverändert
  const isActiveTrial = trialSub?.status === 'trialing' && (!trialEnd || trialEnd.getTime() > Date.now());
  const trialEndLabel = trialEnd ? trialEnd.toLocaleDateString('de-CH') : null;
  const trialCancelled = trialSub?.cancelAtPeriodEnd === true;

  const handleCancelTrial = () => {
    const uid = user?.id; if (!uid) return;
    Alert.alert(
      t('premium.cancelTrialTitle'),
      trialEndLabel
        ? t('premium.cancelTrialBodyDate', { date: trialEndLabel })
        : t('premium.cancelTrialBody'),
      [
        { text: t('common.cancel'), style: 'cancel' },
        { text: t('premium.cancel'), style: 'destructive', onPress: async () => {
          const { error } = await cancelTrial(uid);
          if (error) { Alert.alert(t('common.notice'), t('premium.cancelError')); return; }
          setTrialSub(t => t ? { ...t, cancelAtPeriodEnd: true } : t);
          queryClient.invalidateQueries({ queryKey: ['capabilities'] });
          queryClient.invalidateQueries({ queryKey: ['userAccess'] });
        } },
      ],
    );
  };

  const anzeigeName = user?.user_metadata?.full_name ?? t('profile.defaultName');
  const email = user?.email ?? "";
  const initialen = anzeigeName
    .split(" ")
    .map((w: string) => w[0])
    .join("")
    .toUpperCase()
    .slice(0, 2);

  const handleAbmelden = () => {
    Alert.alert(t('profile.logout'), t('profile.logoutConfirm'), [
      { text: t('common.back'), style: 'cancel' },
      {
        text: t('profile.logout'),
        style: "destructive",
        onPress: async () => {
          await signOut();
          router.replace("/(auth)/login");
        },
      },
    ]);
  };

  const handleKontoLoeschen = () => {
    Alert.alert(
      t('profile.deleteTitle'),
      `${t('profile.deleteBody')}\n\n${dataExportText('deleteHint')}`,
      [
        { text: t('profile.deleteBack'), style: "cancel" },
        { text: dataExportText('deleteHintButton'), onPress: () => router.push('/meine-daten' as never) },
        {
          text: t('profile.deleteConfirm'),
          style: "destructive",
          onPress: () => {
            Alert.alert(
              t('profile.deleteSureTitle'),
              t('profile.deleteSureBody', { email }),
              [
                { text: t('profile.deleteBack'), style: "cancel" },
                {
                  text: t('profile.deleteYes'),
                  style: "destructive",
                  onPress: async () => {
                    if (!user?.id) return;
                    // Vollständige Löschung serverseitig (Storage + auth.users CASCADE).
                    const { error } = await deleteAccount();
                    if (error) {
                      Alert.alert(t('profile.deleteFailedTitle'), t('profile.deleteFailedBody', { email: LEGAL_CONTACT_EMAIL }));
                      return;
                    }
                    router.replace("/(auth)/login");
                  },
                },
              ]
            );
          },
        },
      ]
    );
  };

  return (
    <SafeAreaView style={s.safe} edges={["top"]}>
      <ScrollView
        ref={scrollRef}
        style={s.scroll}
        contentContainerStyle={[s.inhalt, { paddingBottom: bottomInset }]}
        showsVerticalScrollIndicator={false}
        onScroll={(e) => reportScroll(e.nativeEvent.contentOffset.y)}
        scrollEventThrottle={16}
      >
        {/* Kopfzeile */}
        <View style={s.kopf}>
          <Text style={s.augenbraue}>{t('profile.yourAccountUpper')}</Text>
          <Text style={s.titel}>{t('profile.title')}</Text>
        </View>

        {/* Identitätskarte */}
        <View style={s.identitaet}>
          <LinearGradient
            colors={["#1A1A08", "#111111"]}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={StyleSheet.absoluteFill}
          />
          <View style={s.avatarKreis}>
            <LinearGradient
              colors={[`${C.accent}30`, `${C.accent}10`]}
              style={StyleSheet.absoluteFill}
            />
            <Text style={s.avatarText}>{initialen || "?"}</Text>
          </View>
          <View style={s.identitaetInfo}>
            <Text style={s.anzeigeName}>{anzeigeName}</Text>
            {profile?.username ? <Text style={s.usernameText}>@{profile.username}</Text> : null}
            <Text style={s.emailText}>{email}</Text>
          </View>
          <TouchableOpacity style={s.bearbeitenBtn} activeOpacity={0.7} onPress={() => router.push('/edit-profile')}
            accessibilityRole="button" accessibilityLabel={t('profile.editProfile')} hitSlop={6}>
            <Ionicons name="create-outline" size={17} color={C.muted} />
          </TouchableOpacity>
        </View>

        {/* Mitgliedschaft-Row → Membership-Seite (immer sichtbar, zeigt aktuellen Plan) */}
        <TouchableOpacity
          style={[s.planBtn, isPro && s.planBtnAktiv]}
          onPress={() => router.push('/membership')}
          activeOpacity={0.8}
        >
          {isPro && (
            <LinearGradient
              colors={[`${C.accent}15`, 'transparent']}
              start={{ x: 0, y: 0.5 }}
              end={{ x: 1, y: 0.5 }}
              style={StyleSheet.absoluteFill}
            />
          )}
          <Ionicons
            name={isPro ? "star" : "star-outline"}
            size={15}
            color={isPro ? C.accent : C.muted}
          />
          <Text style={[s.planBtnText, isPro && s.planBtnTextAktiv]}>
            {t('membership.membershipRow')} · {membershipLabel}
          </Text>
          <Ionicons name="chevron-forward" size={14} color={C.subtle} />
        </TouchableOpacity>

        {/* Statistiken */}
        <View style={[s.statsReihe, isGlass && s.glassTransparent]}>{isGlass && <Glass style={s.glassBg} />}
          {[
            { label: t('profile.dogsUpper'), wert: String(dogs.length) },
            { label: t('analyse.units').toUpperCase(), wert: String(sessions.length) },
            { label: t('profile.streakUpper'), wert: "—" },
          ].map(({ label, wert }, i, arr) => (
            <View
              key={label}
              style={[s.stat, i < arr.length - 1 && s.statTrenner]}
            >
              <Text style={s.statWert}>{wert}</Text>
              <Text style={s.statLabel}>{label}</Text>
            </View>
          ))}
        </View>

        {/* Premium-Banner — nur für Free-User */}
        {!isPro && (
          <View style={s.proBanner}>
            <Image
              source={require("@/assets/images/yam20.jpg")}
              style={s.proBannerImg}
              resizeMode="cover"
            />
            <LinearGradient
              colors={["rgba(5,5,5,0.2)", "rgba(5,5,5,0.55)", "rgba(5,5,5,0.92)"]}
              locations={[0, 0.5, 1]}
              style={StyleSheet.absoluteFill}
              pointerEvents="none"
            />
            <LinearGradient
              colors={["transparent", "rgba(0,255,204,0.08)"]}
              style={{ position: "absolute", bottom: 0, left: 0, right: 0, height: 80 }}
              pointerEvents="none"
            />
            <LinearGradient
              colors={["rgba(5,5,5,0.6)", "transparent", "rgba(5,5,5,0.6)"]}
              start={{ x: 0, y: 0.5 }}
              end={{ x: 1, y: 0.5 }}
              style={StyleSheet.absoluteFill}
              pointerEvents="none"
            />
            <View style={s.proInhalt}>
              <View style={s.proAbzeichen}>
                <LinearGradient
                  colors={["#00FFCC", "#00FFCC"]}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 0 }}
                  style={StyleSheet.absoluteFill}
                />
                <Text style={s.proAbzeichenText}>ACTIVE</Text>
              </View>
              <Text style={s.proUeberschrift}>
                {t('premium.unlockPotential')}
              </Text>
              <Text style={s.proUntertitel}>
                {t('premium.profileBannerSub')}
              </Text>
              <AnimatedPressable style={s.proBtn} onPress={() => router.push('/premium')} scale={0.97}>
                <LinearGradient
                  colors={["#00FFCC", "#00FFCC"]}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 1 }}
                  style={StyleSheet.absoluteFill}
                />
                <Text style={s.proBtnText}>{t('premium.upgradeActive')}</Text>
              </AnimatedPressable>
            </View>
          </View>
        )}

        {/* Mitgliedschafts-Status — nur für Pro/Trainer */}
        {isPro && (
          <View style={s.premiumKarte}>
            <LinearGradient
              colors={["rgba(0,255,204,0.08)", "rgba(0,240,200,0.05)"]}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={StyleSheet.absoluteFill}
            />
            <View style={s.premiumKopf}>
              <View style={s.proAbzeichen}>
                <LinearGradient
                  colors={["#00FFCC", "#00FFCC"]}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 0 }}
                  style={StyleSheet.absoluteFill}
                />
                <Text style={s.proAbzeichenText}>{isActiveTrial ? 'TESTPHASE' : plan === 'trainer' ? 'TRAINER' : 'ACTIVE'}</Text>
              </View>
              <View style={s.premiumAktivBadge}>
                <Ionicons name="checkmark-circle" size={13} color={C.success} />
                <Text style={s.premiumAktivText}>{t('premium.current')}</Text>
              </View>
            </View>
            <Text style={s.premiumTitel}>
              {isActiveTrial
                ? t('premium.trialActive')
                : (plan === 'trainer' ? t('premium.trainerActiveShort') : t('premium.activeShort'))}
            </Text>
            <Text style={s.premiumSub}>
              {isActiveTrial
                ? (trialCancelled
                    ? (trialEndLabel ? t('premium.cancelledAccessEndsDate', { date: trialEndLabel }) : t('premium.cancelledAccessEnds'))
                    : (trialEndLabel ? t('premium.freeTrialUntil', { date: trialEndLabel }) : t('premium.trialActive')))
                : expiresAt
                  ? t('premium.renewsAt', { date: expiresAt.toLocaleDateString("de-CH") })
                  : t('premium.unlimitedActive')}
            </Text>
            {isActiveTrial && !trialCancelled && (
              <TouchableOpacity onPress={handleCancelTrial} activeOpacity={0.7} style={s.trialCancelBtn}>
                <Text style={s.trialCancelTxt}>{t('premium.cancelTrialLink')}</Text>
              </TouchableOpacity>
            )}
          </View>
        )}

        {/* Partner-Vorteile (17.12.2026, Mockup pokusa/mockup-pokusa.png A): nur solange ein Angebot läuft, für alle Angemeldeten. */}
        {hasPartnerOffer && (
          <View style={[s.karte, isGlass && s.glassTransparent]}>{isGlass && <Glass style={s.glassBg} />}
            <EinstellungZeile icon="gift-outline" label={pt('profileEntry')} sub={pt('profileEntrySub')}
              onPress={() => router.push('/partner-vorteile' as never)} />
          </View>
        )}

        {/* Mit anderen (11.12.2026, Mockup betreuung-trainer-ablauf/ordnung.png): alle Rollen an einem Ort.
            Nur umsortiert: dieselben Ziele wie bisher (Anyvis, Trainer, Pläne, Betreuung, Vereinshub, Trainer-Hub). */}
        <Text style={s.abschnitt}>{t('profile.secTogether')}</Text>
        <View style={[s.karte, isGlass && s.glassTransparent]}>{isGlass && <Glass style={s.glassBg} />}
          <EinstellungZeile icon="chatbubbles-outline" label={tc('cxTitle')} sub={t('profile.anyvisSub')}
            wert={connectBadge ?? undefined} onPress={() => router.push('/anyvo-connect' as never)} />
          <View style={s.trenner} />
          <EinstellungZeile icon="school-outline" label={t('profile.myTrainers')} sub={t('profile.myTrainersSub')}
            onPress={() => router.push('/trainer' as never)} />
          <View style={s.trenner} />
          <EinstellungZeile icon="clipboard-outline" label={t('profile.myPlans')} sub={t('profile.myPlansSub')}
            onPress={() => router.push('/plaene')} />
          <View style={s.trenner} />
          <EinstellungZeile icon="hand-left-outline" label={t('profile.careShared')} sub={t('profile.careSharedSub')}
            onPress={() => router.push('/shared-dogs' as never)} />
          <View style={s.trenner} />
          {/* Vereinshub: für alle sichtbar; ohne Verein erklärt der Hub, wie es geht. */}
          <EinstellungZeile icon="business-outline" label={tClub('profileEntry')} sub={tClub('profileEntrySub')} onPress={() => router.push('/club-hub' as never)} />
          <View style={s.trenner} />
          {/* Trainer-Hub mit Trainer-Modul oder Vereinsplatz; sonst führt «Trainer werden» zum Trainer-Plan. */}
          {isTrainerModule || hasClubRights ? (
            <EinstellungZeile icon="grid-outline" label={t('profile.trainerHub')} sub={t('profile.trainerHubSub')} onPress={() => router.push('/trainer-hub')} />
          ) : (
            <EinstellungZeile icon="ribbon-outline" label={t('profile.becomeTrainer')} sub={t('profile.trainerHubSub')} onPress={() => router.push('/premium')} />
          )}
          <View style={s.trenner} />
          <View style={s.zeile}>
            <View style={s.zeileIcon}>
              <Ionicons name="share-social-outline" size={17} color={C.muted} />
            </View>
            <Text style={[s.zeileLabel, { flex: 1 }]}>{t('profile.shareUnits')}</Text>
            <Switch
              value={profile?.share_trainings_default ?? false}
              onValueChange={toggleShare}
              trackColor={{ false: C.cardAlt, true: C.accent }}
              thumbColor={C.white}
            />
          </View>
        </View>

        {einladungen.length > 0 && (
          <>
            <Text style={s.abschnitt}>{t('profile.secInvites')}</Text>
            <View style={[s.karte, isGlass && s.glassTransparent]}>{isGlass && <Glass style={s.glassBg} />}
              {einladungen.map((u, i) => (
                <View key={u.id}>
                  <EinstellungZeile
                    icon="megaphone-outline"
                    label={t('profile.pollFrom', { trainer: u.trainer_name })}
                    wert={u.titel || u.training_arten.join(', ') || undefined}
                    onPress={() => router.push(`/umfrage/${u.id}`)}
                  />
                  {i < einladungen.length - 1 && <View style={s.trenner} />}
                </View>
              ))}
            </View>
          </>
        )}

        {/* Intern: Diagnose-Zugang NUR mit persönlicher Diagnoseberechtigung (
            serverseitig geschützt — siehe hooks/useDiagnosticsAccess.ts).
            Für alle anderen wird der Bereich gar nicht gerendert (kein Platzhalter). */}
        {diagnosticsAccess.allowed && (
          <>
            <Text style={s.abschnitt}>{t('profile.secDiagnostics')}</Text>
            <View style={[s.karte, isGlass && s.glassTransparent]}>{isGlass && <Glass style={s.glassBg} />}
              <TouchableOpacity
                style={s.zeile}
                onPress={() => router.push('/dev/precision-location-test' as never)}
                activeOpacity={0.7}
                accessibilityRole="button"
                accessibilityLabel={t('profile.trackDiagnostics')}
              >
                <View style={s.zeileIcon}>
                  <Ionicons name="pulse-outline" size={17} color={C.muted} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={s.zeileLabel}>{t('profile.trackDiagnostics')}</Text>
                  <Text style={{ fontSize: 12, color: C.muted, marginTop: 2 }}>
                    {t('profile.trackDiagnosticsSub')}
                  </Text>
                </View>
                <Ionicons name="chevron-forward" size={18} color={C.muted} />
              </TouchableOpacity>
            </View>
          </>
        )}

        {/* Einstellungen als einklappbare Gruppen (Variante E, Nutzerin 11.12.2026,
            Mockup profil-gliederung/mockup-mischung.png). Nur Darstellung: alle Zeilen,
            Schalter und Ziele sind dieselben wie vorher; es ist immer höchstens eine Gruppe offen. */}
        <Text style={s.abschnitt}>{t('profile.secSettings')}</Text>
        <View style={s.gruppen}>
          <EinstellungGruppe
            id="konto"
            titel={t('profile.groupAccount')}
            sub={t('profile.groupAccountSub')}
            anzahl={zahlenZugang ? 11 : 10}
            offen={offeneGruppe === 'konto'}
            onToggle={() => gruppeUmschalten('konto')}
            testID="profile-group-konto"
          >
          <View style={s.zeile}>
            <View style={s.zeileIcon}>
              <Ionicons name="notifications-outline" size={17} color={C.muted} />
            </View>
            <Text style={[s.zeileLabel, { flex: 1 }]}>{t('profile.notifications')}</Text>
            <Switch
              value={benachrichtigungen.enabled}
              onValueChange={handleBenachrichtigungen}
              disabled={benachrichtigungen.busy || !benachrichtigungen.loaded}
              trackColor={{ false: C.cardAlt, true: C.accent }}
              thumbColor={C.white}
            />
          </View>
          <View style={s.trenner} />
          <View style={s.zeile}>
            <View style={s.zeileIcon}>
              <Ionicons name="lock-closed-outline" size={17} color={C.muted} />
            </View>
            <Text style={[s.zeileLabel, { flex: 1 }]}>{t('profile.appLock')}</Text>
            <Switch
              value={appLock.enabled}
              onValueChange={handleAppLock}
              disabled={!appLock.loaded}
              trackColor={{ false: C.cardAlt, true: C.accent }}
              thumbColor={C.white}
            />
          </View>
          <View style={s.trenner} />
          <EinstellungZeile
            icon="shield-checkmark-outline"
            label={t('profile.accountSecurity')}
            onPress={() => router.push('/account-security' as never)}
          />
          <View style={s.trenner} />
          <EinstellungZeile
            icon="language-outline"
            label={t('profile.language')}
            wert={spracheLabel}
            onPress={() => router.push('/language')}
          />
          <View style={s.trenner} />
          <EinstellungZeile
            icon="paw-outline"
            label={t('lifestyle.settingTitle')}
            wert={lifestyle ? t(LIFESTYLE_LABEL[lifestyle].title) : t('lifestyle.notSet')}
            onPress={() => router.push('/lifestyle' as never)}
          />
          <View style={s.trenner} />
          <EinstellungZeile
            icon="home-outline"
            label={t('profile.homeScreen')}
            onPress={() => router.push('/home-customize')}
          />
          <View style={s.trenner} />
          <EinstellungZeile
            icon="sync-outline"
            label={t('profile.syncCenter')}
            onPress={() => router.push('/sync')}
          />
          <View style={s.trenner} />
          <EinstellungZeile
            icon="navigate-circle-outline"
            label={homeZoneText('profileRow')}
            onPress={() => router.push('/home-zone' as never)}
          />
          <View style={s.trenner} />
          <EinstellungZeile
            icon="map-outline"
            label={offlineMapsText('profileRow')}
            onPress={() => router.push('/offline-maps' as never)}
          />
          <View style={s.trenner} />
          <View style={s.zeile}>
            <View style={s.zeileIcon}>
              <Ionicons name="bug-outline" size={17} color={C.muted} />
            </View>
            <Text style={[s.zeileLabel, { flex: 1 }]}>{t('profile.crashReports')}</Text>
            <Switch
              value={crashReporting.enabled}
              onValueChange={crashReporting.toggle}
              trackColor={{ false: C.cardAlt, true: C.accent }}
              thumbColor={C.white}
            />
          </View>
          <View style={s.trenner} />
          <View style={s.zeile}>
            <View style={s.zeileIcon}>
              <Ionicons name="stats-chart-outline" size={17} color={C.muted} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={s.zeileLabel}>{t('profile.usageStats')}</Text>
              <Text style={{ fontSize: 12, color: C.muted, marginTop: 2 }}>{t('profile.usageStatsSub')}</Text>
            </View>
            <Switch
              value={usageStats.enabled}
              onValueChange={usageStats.answer}
              disabled={!usageStats.loaded}
              accessibilityLabel={t('profile.usageStats')}
              trackColor={{ false: C.cardAlt, true: C.accent }}
              thumbColor={C.white}
              testID="profile-usage-stats"
            />
          </View>
          {zahlenZugang && (
            <>
              <View style={s.trenner} />
              <EinstellungZeile
                icon="bar-chart-outline"
                label={t('zahlen.title')}
                sub={t('profile.zahlenSub')}
                onPress={() => router.push('/zahlen' as never)}
              />
            </>
          )}
          </EinstellungGruppe>
          <EinstellungGruppe
            id="track"
            titel={t('profile.groupTrack')}
            sub={t('profile.groupTrackSub')}
            anzahl={4}
            offen={offeneGruppe === 'track'}
            onToggle={() => gruppeUmschalten('track')}
            testID="profile-track-settings"
          >
          <View style={s.zeile}>
            <View style={s.zeileIcon}>
              <Ionicons name="git-branch-outline" size={17} color={C.muted} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={s.zeileLabel}>{t('profile.autoAngle')}</Text>
              <Text style={{ fontSize: 12, color: C.muted, marginTop: 2 }}>
                {t('profile.autoAngleSub')}
              </Text>
            </View>
            <Switch
              value={winkelErkennung.autoDetect}
              onValueChange={(v) => void winkelErkennung.setAutoDetect(v)}
              disabled={!winkelErkennung.loaded}
              trackColor={{ false: C.cardAlt, true: C.accent }}
              thumbColor={C.white}
            />
          </View>

          <View style={s.trenner} />
          <View style={s.zeile}>
            <View style={s.zeileIcon}>
              <Ionicons name="leaf-outline" size={17} color={C.muted} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={s.zeileLabel}>{t('profile.trackWeather')}</Text>
              <Text style={{ fontSize: 12, color: C.muted, marginTop: 2 }}>
                {t('profile.trackWeatherSub')}
              </Text>
            </View>
            <Switch
              value={trackWeather.enabled}
              onValueChange={(v) => void trackWeather.setEnabled(v)}
              disabled={!trackWeather.loaded}
              trackColor={{ false: C.cardAlt, true: C.accent }}
              thumbColor={C.white}
              accessibilityLabel={t('profile.trackWeather')}
            />
          </View>

          <View style={s.trenner} />
          <View style={s.zeile}>
            <View style={s.zeileIcon}>
              <Ionicons name="hand-left-outline" size={17} color={C.muted} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={s.zeileLabel}>{t('profile.tapInsteadOfHold')}</Text>
              <Text style={{ fontSize: 12, color: C.muted, marginTop: 2 }}>
                {t('profile.tapInsteadOfHoldSub')}
              </Text>
            </View>
            <Switch
              testID="profile-tap-instead-of-hold"
              value={tapInsteadOfHold}
              onValueChange={setTapInsteadOfHold}
              trackColor={{ false: C.cardAlt, true: C.accent }}
              thumbColor={C.white}
              accessibilityLabel={t('profile.tapInsteadOfHold')}
            />
          </View>

          <View style={s.trenner} />
          {Platform.OS === 'android' ? (
            <View style={s.zeile}>
              <View style={s.zeileIcon}>
                <Ionicons name="volume-high-outline" size={17} color={C.muted} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={s.zeileLabel}>{t('profile.volumeKey')}</Text>
                <Text style={{ fontSize: 12, color: C.muted, marginTop: 2 }}>
                  {t('profile.volumeKeySub')}
                </Text>
              </View>
              <Switch
                value={volumeKeyArticle.enabled}
                onValueChange={(v) => void volumeKeyArticle.setEnabled(v)}
                disabled={!volumeKeyArticle.loaded}
                trackColor={{ false: C.cardAlt, true: C.accent }}
                thumbColor={C.white}
              />
            </View>
          ) : (
            <TouchableOpacity style={s.zeile} onPress={showShortcutHelp} activeOpacity={0.7}>
              <View style={s.zeileIcon}>
                <Ionicons name="flash-outline" size={17} color={C.muted} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={s.zeileLabel}>{t('profile.shortcutObject')}</Text>
                <Text style={{ fontSize: 12, color: C.muted, marginTop: 2 }}>
                  {t('profile.shortcutObjectSub')}
                </Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color={C.muted} />
            </TouchableOpacity>
          )}

          <View style={s.trenner} />
          <EinstellungZeile
            icon="footsteps-outline"
            label={t('profile.stepLength')}
            wert={stepLength.stepLengthM != null ? t('profile.stepLengthPersonal', { cm: Math.round(stepLength.stepLengthM * 100) }) : t('profile.stepLengthDefault')}
            onPress={() => router.push('/track/kalibrierung' as never)}
          />
          </EinstellungGruppe>
          <EinstellungGruppe
            id="sparten"
            titel={t('profile.disciplinesCardTitle')}
            sub={aktiveSpartenListe.length > 0 ? aktiveSpartenListe.map(sp => sp.label).join(', ') : t('profile.disciplinesNone')}
            anzahl={aktiveSpartenListe.length}
            offen={offeneGruppe === 'sparten'}
            onToggle={() => gruppeUmschalten('sparten')}
            testID="profile-sparten-toggle"
          >
          <Text style={s.sparteHint}>{t('profile.disciplinesHint')}</Text>
          {ALLE_SPARTEN.map((sp, i) => {
            const aktiv = aktiveSparten.includes(sp.id);
            return (
              <View key={sp.id}>
                <View style={s.zeile}>
                  {badgeKey(sp.label) ? (
                    <View style={!aktiv && s.sparteBadgeOff}><SparteBadge sparteKey={badgeKey(sp.label)!} size={36} /></View>
                  ) : (
                    <View style={[s.sparteIcon, aktiv && s.sparteIconOn]}>
                      <Text style={{ fontSize: 16 }}>{sp.icon}</Text>
                    </View>
                  )}
                  <Text style={[s.zeileLabel, { flex: 1 }, !aktiv && { color: C.muted }]}>{sp.label}</Text>
                  <Switch
                    value={aktiv}
                    onValueChange={() => toggleSparte(sp.id)}
                    trackColor={{ false: C.cardAlt, true: C.accent }}
                    thumbColor={C.white}
                  />
                </View>
                {i < ALLE_SPARTEN.length - 1 && <View style={s.trenner} />}
              </View>
            );
          })}
          </EinstellungGruppe>
          <EinstellungGruppe
            id="hilfe"
            titel={t('profile.groupHelp')}
            sub={t('profile.groupHelpSub')}
            anzahl={5}
            offen={offeneGruppe === 'hilfe'}
            onToggle={() => gruppeUmschalten('hilfe')}
            testID="profile-group-hilfe"
          >
          <EinstellungZeile
            icon="compass-outline"
            label={t('help.centerTitle')}
            onPress={() => router.push('/help-center' as never)}
          />
          <View style={s.trenner} />
          <EinstellungZeile
            icon="chatbubble-outline"
            label={t('profile.sendFeedback')}
            onPress={() =>
              Linking.openURL(`mailto:shadesofym@gmail.com?subject=${encodeURIComponent('ANYVO Feedback')}`)
                .catch(() => Alert.alert(t('profile.noMailApp'), t('profile.mailFallback')))
            }
          />
          <View style={s.trenner} />
          <EinstellungZeile
            icon="star-outline"
            label={t('profile.rateApp')}
            onPress={() => {
              void openStoreReviewPage().then((opened) => {
                if (!opened) Alert.alert(t('profile.rateAppError'));
              });
            }}
          />
          <View style={s.trenner} />
          <EinstellungZeile
            icon="document-text-outline"
            label={t('profile.terms')}
            onPress={() => router.push('/terms')}
          />
          <View style={s.trenner} />
          <EinstellungZeile
            icon="shield-checkmark-outline"
            label={t('profile.privacy')}
            onPress={() => router.push('/privacy')}
          />
          <View style={s.trenner} />
          <EinstellungZeile
            icon="download-outline"
            label={dataExportText('profileRow')}
            sub={dataExportText('profileRowHint')}
            onPress={() => router.push('/meine-daten' as never)}
          />
          </EinstellungGruppe>
        </View>


        {__DEV__ && (
          <>
            <Text style={s.abschnitt}>{t('profile.secDev')}</Text>
            <View style={[s.karte, isGlass && s.glassTransparent]}>{isGlass && <Glass style={s.glassBg} />}
              <TouchableOpacity style={s.zeile} onPress={() => router.push('/dev/dog-hub-preview' as never)} activeOpacity={0.7}>
                <View style={s.zeileIcon}><Ionicons name="cube-outline" size={17} color={C.muted} /></View>
                <Text style={[s.zeileLabel, { flex: 1 }]}>Dog Hub – Preview</Text>
                <Ionicons name="chevron-forward" size={18} color={C.muted} />
              </TouchableOpacity>
            </View>
          </>
        )}


        <View style={[s.karte, isGlass && s.glassTransparent, { marginBottom: 24 }]}>{isGlass && <Glass style={s.glassBg} />}
          <EinstellungZeile
            icon="log-out-outline"
            label={t('profile.logout')}
            gefahr
            onPress={handleAbmelden}
          />
        </View>

        <View style={[s.karte, isGlass && s.glassTransparent, { marginBottom: 0 }]}>{isGlass && <Glass style={s.glassBg} />}
          <EinstellungZeile
            icon="trash-outline"
            label={t('profile.deleteAccount')}
            gefahr
            onPress={handleKontoLoeschen}
          />
        </View>

        <View style={s.versionBlock}>
          <Text style={s.version}>ANYVO</Text>
          <Text style={s.versionDetail}>{t('updates.version', { version: getInstalledVersion() ?? '–' })}</Text>
          <Text style={s.versionDetail}>{t('updates.build', { build: getInstalledBuild() ?? '–' })}</Text>
          {storeUpdateStatus !== 'unknown' && (
            <Text style={s.versionDetail}>
              {t('updates.status')}: {t(storeUpdateStatus === 'available' ? 'updates.available' : 'updates.current')}
            </Text>
          )}
          {startDiagnosisText && (
            <View testID="profile-start-check" style={s.startCheck}>
              <Text style={s.versionDetail}>{startDiagnosisText.line}</Text>
              {startDiagnosisText.detail && <Text style={s.startCheckDetail}>{startDiagnosisText.detail}</Text>}
            </View>
          )}
        </View>
        {SUPABASE_BACKEND_ENV === 'staging' && (
          <Text style={s.backendIndicator}>Backend: STAGING</Text>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: C.bg },
  scroll: { flex: 1 },
  inhalt: { paddingHorizontal: 20, paddingBottom: 120 },

  kopf: { paddingTop: 16, paddingBottom: 22 },
  augenbraue: {
    fontSize: 10,
    color: C.muted,
    fontWeight: "700",
    letterSpacing: 1.5,
    marginBottom: 2,
  },
  titel: {
    fontSize: 28,
    color: C.white,
    fontWeight: "900",
    letterSpacing: -0.5,
  },

  identitaet: {
    flexDirection: "row",
    alignItems: "center",
    borderRadius: 20,
    borderWidth: 1,
    borderColor: C.border,
    padding: 20,
    gap: 14,
    marginBottom: 14,
    overflow: "hidden",
  },
  avatarKreis: {
    width: 60,
    height: 60,
    borderRadius: 30,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1.5,
    borderColor: `${C.accent}40`,
    overflow: "hidden",
  },
  avatarText: { fontSize: 20, color: C.accent, fontWeight: "900" },
  identitaetInfo: { flex: 1 },
  anzeigeName: {
    fontSize: 17,
    color: C.white,
    fontWeight: "700",
    marginBottom: 3,
  },
  usernameText: { fontSize: 13, color: C.accent, fontWeight: "600", marginBottom: 3 },
  emailText: { fontSize: 13, color: C.muted },
  bearbeitenBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: C.cardAlt,
    borderWidth: 1,
    borderColor: C.border,
    alignItems: "center",
    justifyContent: "center",
  },

  statsReihe: {
    flexDirection: "row",
    backgroundColor: C.card,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: C.border,
    marginBottom: 24,
    overflow: "hidden",
  },
  stat: { flex: 1, alignItems: "center", paddingVertical: 18 },
  statTrenner: { borderRightWidth: 1, borderRightColor: C.border },
  statWert: {
    fontSize: 22,
    color: C.white,
    fontWeight: "900",
    marginBottom: 3,
    letterSpacing: -0.5,
  },
  statLabel: {
    fontSize: 9,
    color: C.muted,
    fontWeight: "700",
    letterSpacing: 1.2,
  },

  proBanner: {
    height: 240,
    borderRadius: 24,
    overflow: "hidden",
    marginBottom: 28,
    borderWidth: 1,
    borderColor: `${C.accent}20`,
    justifyContent: "flex-end",
    backgroundColor: C.bg,
  },
  proBannerImg: {
    position: 'absolute',
    top: 0, left: 0, right: 0, bottom: 0,
    width: '100%', height: '100%',
  },
  proInhalt: { padding: 22 },
  proAbzeichen: {
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 4,
    overflow: "hidden",
    alignSelf: "flex-start",
    marginBottom: 12,
  },
  proAbzeichenText: {
    fontSize: 11,
    color: C.accentText,
    fontWeight: "900",
    letterSpacing: 1.5,
  },
  proUeberschrift: {
    fontSize: 26,
    color: C.white,
    fontWeight: "900",
    letterSpacing: -0.5,
    lineHeight: 30,
    marginBottom: 8,
  },
  proUntertitel: {
    fontSize: 13,
    color: "rgba(255,255,255,0.55)",
    marginBottom: 18,
    lineHeight: 19,
  },
  proBtn: {
    borderRadius: 14,
    paddingVertical: 16,
    alignItems: "center",
    overflow: "hidden",
  },
  proBtnText: { fontSize: 15, color: C.accentText, fontWeight: "900" },

  abschnitt: {
    fontSize: 10,
    color: C.muted,
    fontWeight: "700",
    letterSpacing: 1.5,
    marginBottom: 10,
  },
  gateCard: {
    backgroundColor: C.card,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: C.border,
    padding: 16,
    marginBottom: 24,
  },
  gateTitle:  { fontSize: 15, color: C.white, fontWeight: "700", marginBottom: 6 },
  gateSub:    { fontSize: 13, color: C.muted, lineHeight: 19, marginBottom: 14 },
  regBtn:     { backgroundColor: C.accentDim, borderRadius: 12, borderWidth: 1, borderColor: `${C.accent}40`, paddingVertical: 13, alignItems: "center" },
  regBtnTxt:  { fontSize: 14, color: C.accent, fontWeight: "700" },
  upgradeBtn: { backgroundColor: C.warningDim, borderRadius: 12, borderWidth: 1, borderColor: `${C.warning}40`, paddingVertical: 13, alignItems: "center" },
  upgradeBtnTxt: { fontSize: 14, color: C.warning, fontWeight: "700" },
  sparteHint:    { fontSize: 12, color: C.muted, lineHeight: 17, padding: 14, borderBottomWidth: 1, borderBottomColor: C.border },
  sparteIcon:    { width: 36, height: 36, borderRadius: 10, backgroundColor: C.cardAlt, borderWidth: 1, borderColor: C.border, alignItems: "center", justifyContent: "center" },
  sparteIconOn:  { backgroundColor: C.accentDim, borderColor: `${C.accent}40` },
  sparteBadgeOff: { opacity: 0.55 },
  karte: {
    backgroundColor: C.card,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: C.border,
    overflow: "hidden",
    marginBottom: 24,
  },
  glassTransparent: { backgroundColor: "transparent" },
  gruppen:      { marginBottom: 24, gap: 10 },
  gruppe:       { marginBottom: 0 },
  gruppeOffen:  { borderColor: `${C.accent}55` },
  gruppeKopf:   { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 64, paddingHorizontal: 14, paddingVertical: 12 },
  gruppeTitel:  { fontSize: 15, color: C.white, fontWeight: "800" },
  gruppeAnzahl: { fontSize: 13, color: C.muted, fontWeight: "600", marginRight: 2 },
  glassBg:          { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 },
  zeile: { flexDirection: "row", alignItems: "center", padding: 16, gap: 12 },
  zeileIcon: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: C.cardAlt,
    alignItems: "center",
    justifyContent: "center",
  },
  zeileIconGefahr: { backgroundColor: C.dangerDim },
  zeileLabel: { flex: 1, fontSize: 15, color: C.white, fontWeight: "500" },
  zeileSub: { fontSize: 12, color: C.muted, marginTop: 2 },
  zeileRechts: { flexDirection: "row", alignItems: "center", gap: 4 },
  zeileWert: { fontSize: 13, color: C.muted },
  trenner: { height: 1, backgroundColor: C.border, marginLeft: 64 },

  versionBlock: { alignItems: 'center', gap: 4, marginTop: 20 },
  versionDetail: { textAlign: 'center', fontSize: 11, color: C.subtle },
  startCheck: { marginTop: 6, paddingHorizontal: 12 },
  startCheckDetail: { textAlign: 'center', fontSize: 10, color: C.subtle, opacity: 0.7, marginTop: 1 },
  version: {
    textAlign: "center",
    fontSize: 12,
    color: C.subtle,
    fontWeight: '800',
  },
  backendIndicator: {
    textAlign: "center",
    fontSize: 11,
    color: C.warning,
    marginTop: 6,
    fontWeight: "700",
    letterSpacing: 0.4,
  },

  planBtn: {
    flexDirection:     "row",
    alignItems:        "center",
    gap:               8,
    borderRadius:      14,
    borderWidth:       1,
    borderColor:       C.border,
    backgroundColor:   C.card,
    paddingHorizontal: 16,
    paddingVertical:   13,
    marginBottom:      14,
    overflow:          "hidden",
  },
  planBtnAktiv:    { borderColor: `${C.accent}40` },
  planBtnText:     { flex: 1, fontSize: 14, color: C.muted,  fontWeight: "600" },
  planBtnTextAktiv:{ flex: 1, fontSize: 14, color: C.accent, fontWeight: "700" },

  premiumKarte: {
    borderRadius:    24,
    borderWidth:     1,
    borderColor:     `${C.accent}25`,
    padding:         22,
    marginBottom:    28,
    overflow:        "hidden",
    gap:             6,
  },
  premiumKopf: {
    flexDirection:  "row",
    alignItems:     "center",
    gap:            10,
    marginBottom:   10,
  },
  premiumAktivBadge: {
    flexDirection:  "row",
    alignItems:     "center",
    gap:            4,
    backgroundColor: C.successDim,
    borderRadius:   20,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderWidth:    1,
    borderColor:    `${C.success}30`,
  },
  premiumAktivText: { fontSize: 12, color: C.success, fontWeight: "700" },
  premiumTitel: { fontSize: 20, color: C.white, fontWeight: "900", letterSpacing: -0.3 },
  premiumSub:   { fontSize: 13, color: C.muted },
  trialCancelBtn: { alignSelf: 'flex-start', marginTop: 12, paddingVertical: 8, paddingHorizontal: 14, borderRadius: 12, borderWidth: 1, borderColor: C.border, backgroundColor: C.cardAlt },
  trialCancelTxt: { fontSize: 13, color: C.muted, fontWeight: '700' },
});
