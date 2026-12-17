import { HomeDayGreeting } from "@/components/home/HomeDayGreeting";
import { DogCard } from "@/components/dogs/DogCard";
import { ActiveDogSwitcher } from "@/components/dogs/ActiveDogSwitcher";
import { AnimatedPressable } from "@/components/ui/AnimatedPressable";
import { UnitListCard } from "@/components/training/UnitListCard";
import { AnyvoActionMenu, actionMenuA11y, type AnyvoMenuAction } from "@/components/ui/AnyvoActionMenu";
import { SwipeableTrainingItem } from "@/components/training/SwipeableTrainingItem";
import { ActiveTrialGate } from "@/components/subscription/ActiveTrialGate";
import { C } from "@/constants/colors";
import { useT } from "@/i18n";
import { useDogs } from "@/hooks/useDogs";
import { useSession } from "@/hooks/useSession";
import { useProfile } from "@/hooks/useProfile";
import { useTrainingFeed } from "@/hooks/useTrainingFeed";
import { useFeedDelete } from "@/hooks/useFeedDelete";
import type { FeedItem } from "@/services/trainingFeed";
import { ConnectHeaderButton } from "@/features/anyvo-connect/ConnectHeaderButton";
import { ConnectHomeWidget } from "@/features/anyvo-connect/ConnectHomeWidget";
import { ClubHomeWidget } from "@/features/club-hub/ClubHomeWidget";
import { CaringDogsCard } from "@/components/dogs/CaringDogsCard";
import { TrainingsHomeWidget } from "@/features/trainings/TrainingsHomeWidget";
import { useConnectOverview } from "@/features/anyvo-connect/useConnectOverview";
import { useHomeScreenConfig, visibleWidgets, backpackWidgetDogIds, setHomeScreenConfig, setWidgetVisible, type HomeWidgetId } from "@/stores/homeScreenConfig";
import { TrackWeatherCard } from "@/features/track-weather/components";
import { useWeatherSportsForHome } from "@/features/track-weather/lastSparten";
import { HomeBadgesWidget } from "@/features/badges/HomeBadgesWidget";
import { GassiHomeCard } from "@/features/gassi/GassiHomeCard";
import { isWalkFeedItem, walkRoute } from "@/features/gassi/feedGuard";
import { QuickActionsWidget } from "@/components/home/QuickActionsWidget";
import { selectableSparteQuickActions } from "@/lib/availableSparten";
import { DEFAULT_SPARTEN } from "@/constants/sparten";
import { DogBackpackWidget } from "@/components/home/DogBackpackWidget";
import { HelpButton } from "@/components/help/HelpButton";
import { toISODate } from "@/features/dogs/dateInput";
import { reportScroll } from "@/stores/liveBarScroll";
import { HomeTimelineCard } from "@/components/calendar/HomeTimelineCard";
import { AiCoachCard } from "@/features/ai/components/AiCoachCard";
import { HomeHeatCard } from "@/components/dogs/HomeHeatCard";
import { OfflineBanner } from "@/features/sync/components/OfflineBanner";
import { UsageConsentCard } from "@/components/UsageConsentCard";
import { YearlyOfferCard } from "@/features/subscription/components/YearlyOfferCard";
import { PartnerHomeCard } from "@/features/partners/components/PartnerHomeCard";
import { HomeDueCard } from "@/components/home/HomeDueCard";
import { useHomeDue } from "@/features/home/useHomeDue";
import { useDogLifestyle } from "@/stores/dogLifestyle";
import { HomeEditMode } from "@/components/home/HomeEditMode";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import { haptic } from "@/lib/haptics";
import { Ionicons } from "@expo/vector-icons";
import { Image } from "expo-image";
import { LinearGradient } from "expo-linear-gradient";
import { useFocusEffect, useRouter } from "expo-router";
import { useTabScrollToTop } from "@/hooks/useTabScrollToTop";
import { useCallback, useMemo, useState, type ReactNode } from "react";
import {
    ActivityIndicator,
    Alert,
    ScrollView,
    StyleSheet,
    Text,
    TouchableOpacity,
    View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useTabContentBottomInset } from '@/hooks/useTabContentBottomInset';
import { splitIntoColumns, useWideLayout } from '@/hooks/useWideLayout';

function berechneSerie(sessions: { session_date: string }[]): string {
  if (sessions.length === 0) return "0";
  const tage = new Set(sessions.map((s) => s.session_date));
  let serie = 0;
  const heute = new Date();
  for (let i = 0; i < 365; i++) {
    const d = new Date(heute);
    d.setDate(heute.getDate() - i);
    const key = toISODate(d);
    if (tage.has(key)) serie++;
    else if (i > 0) break;
  }
  return String(serie);
}

// Jede Karte bekommt ihre eigene Geste: react-native-gesture-handler erlaubt
// eine Gesten-Instanz nur an genau einem GestureDetector. Eine gemeinsame Instanz
// für alle Karten konnte das lange Drücken verlieren, sobald eine Karte verschwand.
function LongPressCard({ onLongPress, children }: { onLongPress: () => void; children: ReactNode }) {
  const gesture = useMemo(
    () => Gesture.LongPress().minDuration(450).runOnJS(true).onStart(onLongPress),
    [onLongPress],
  );
  return (
    <GestureDetector gesture={gesture}>
      <View collapsable={false}>{children}</View>
    </GestureDetector>
  );
}

export default function HomeScreen() {
  const bottomInset = useTabContentBottomInset();
  const { wide } = useWideLayout();
  const router = useRouter();
  const scrollRef = useTabScrollToTop();
  const { t } = useT();
  const { user } = useSession();
  const { profile: homeProfile, loading: profileLoading } = useProfile();
  const { dogs, loading: hundeLoading, refresh: refreshDogs } = useDogs();
  const { feed, loading: feedLoading, refresh: refreshFeed } = useTrainingFeed();
  const { onDelete: deleteItem, toast } = useFeedDelete();
  const config = useHomeScreenConfig(user?.id);
  // «Wie lebst du mit deinem Hund?» (12.12.2026). «Als Nächstes» ist ein normales
  // Widget ('due'); abgefragt wird nur, wenn es sichtbar ist.
  const { lifestyle } = useDogLifestyle(user?.id);
  const dueVisible = visibleWidgets(config).includes("due");
  // Nur reine Alltags-Halter: Fällig-Zahlen und «Dein Hund. Dein Alltag.» oben; «Beides» behält Trainingszahlen und englischen Slogan.
  const everydayStats = lifestyle === "alltag";
  const due = useHomeDue(dogs, dueVisible);
  const refetchDue = due.refetch;
  // Anyvis: eine Abfrage für Zahl oben rechts und Widget.
  const { overview: connect } = useConnectOverview();

  useFocusEffect(
    useCallback(() => {
      refreshDogs();
      refreshFeed();
      if (dueVisible) void refetchDue();
    }, [refreshDogs, refreshFeed, dueVisible, refetchDue]),
  );

  const openFeedItem = (item: FeedItem) => {
    if      (item.source === 'unit')  router.push({ pathname: '/unit/detail', params: { id: item.id } });
    else if (item.source === 'track') router.push(`/track/${item.id}` as never);
    else if (isWalkFeedItem(item))     router.push(walkRoute(item.id) as never);
    else                              router.push(`/training/${item.id}` as never);
  };

  // Schnellmenü (langer Druck) für «Letzte Einheiten»: nur Abkürzungen zu
  // bestehenden Wegen. Bearbeiten nutzt dieselben Routen wie das Logbuch
  // (Fährten haben kein Bearbeiten); Löschen zeigt dieselbe Rückfrage wie
  // das Wischen und ruft danach denselben Löschweg. Spaziergänge («Als Training
  // zählen») nur öffnen: Ändern und Löschen gibt es auf der Spaziergang-Seite.
  const [menuItem, setMenuItem] = useState<FeedItem | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const feedItemActions = (item: FeedItem): AnyvoMenuAction[] => [
    { key: "open", label: t("common.open"), icon: "open-outline", onPress: () => openFeedItem(item) },
    ...(item.source === "track" ? [] : [{
      key: "edit", label: t("common.edit"), icon: "create-outline" as const,
      onPress: () => {
        if (item.source === "unit") router.push({ pathname: "/unit/document", params: { id: item.id } } as never);
        else router.push({ pathname: "/training/[id]", params: { id: item.id, edit: "true" } } as never);
      },
    }]),
    {
      key: "delete", label: t("common.delete"), icon: "trash-outline", destructive: true,
      onPress: () => Alert.alert(t("training.deleteTitle"), t("training.deleteConfirm"), [
        { text: t("common.cancel"), style: "cancel" },
        { text: t("common.delete"), style: "destructive", onPress: () => { void deleteItem(item); } },
      ]),
    },
  ].filter(a => a.key === "open" || !isWalkFeedItem(item)) as AnyvoMenuAction[];
  const feedItemTitle = (item: FeedItem) => {
    const [y, mo, day] = item.session_date.split("-");
    const date = y && mo && day ? `${day}.${mo}.${y}` : item.session_date;
    return [date, item.dog?.name].filter(Boolean).join(" · ");
  };

  const letzteHunde = dogs.slice(0, 3);
  // Vereinheitlichte Zeitleiste (alt + neu) als Aktivitätsbasis.
  const serie = berechneSerie(feed);
  // Sparten-Teile der Wetter-Karte nur für Sparten, die unter «Meine Sparten» aktiv sind.
  // Solange das Profil lädt, keine Teile; ohne ladbares Profil die zuletzt gemerkte Wahl (siehe lastSparten.ts).
  const weatherSportList = useWeatherSportsForHome(user?.id, homeProfile, profileLoading);
  // Sparten-Schnellzugriffe nur für Sparten, die im Profil aktiv sind. Ohne geladenes
  // Profil (lädt noch / offline) bleibt alles Gewählte sichtbar, damit nichts verschwindet.
  const homeSpartenKey = homeProfile ? JSON.stringify(homeProfile.aktive_sparten ?? DEFAULT_SPARTEN) : null;
  const quickSparten = useMemo(
    () => (homeSpartenKey ? selectableSparteQuickActions(JSON.parse(homeSpartenKey) as string[]) : undefined),
    [homeSpartenKey],
  );
  const dogIds = useMemo(() => dogs.map((d) => d.id), [dogs]);
  const dueSoon = due.soonCount;
  const nextDueDays = due.items.length ? Math.max(0, due.items[0].days) : null;

  // Widget-Renderer: bildet eine Widget-ID auf die bestehende Komponente ab.
  // Zentrale Zuordnung statt duplizierter Switch-Blöcke; nur Darstellung.
  const renderWidget = (id: HomeWidgetId) => {
    switch (id) {
      case "gassi":
        return <GassiHomeCard key={id} dogs={dogs} style={s.gassiCard} />;
      case "heat":
        return <HomeHeatCard key={id} onOpen={(dogId) => router.push(`/dog-heat-overview/${dogId}` as never)} />;
      case "caring":
        return <CaringDogsCard key={id} />;
      case "due":
        return <HomeDueCard key={id} items={due.items} loading={due.loading || hundeLoading} firstDogId={dogs[0]?.id ?? null} />;
      case "connect":
        return <ConnectHomeWidget key={id} overview={connect} />;
      case "club":
        return <ClubHomeWidget key={id} />;
      case "trainings":
        return <TrainingsHomeWidget key={id} />;
      case "week":
        return (
          <View key={id} style={{ marginBottom: 24 }}>
            <HomeTimelineCard />
          </View>
        );
      case "track_weather":
        return (
          <TrackWeatherCard
            key={id}
            sports={weatherSportList}
            onOpen={() => router.push("/track")}
            onOpenMantrail={() => router.push("/mantrail" as never)}
            onOpenPull={() => router.push("/zughund" as never)}
            onOpenInfo={() => router.push({ pathname: "/help", params: { open: "pullHeat" } } as never)}
            onHide={() => setHomeScreenConfig(setWidgetVisible(config, "track_weather", false))}
          />
        );
      case "smart_analysis":
        return (
          <View key={id} style={{ marginBottom: 24 }}>
            <AiCoachCard />
          </View>
        );
      case "quick_actions":
        return (
          <QuickActionsWidget
            key={id}
            actions={config.quickActions}
            layout={config.layout}
            dogs={dogs}
            availableSparten={quickSparten}
          />
        );
      case "recent_sessions":
        if (feed.length === 0) return null;
        return (
          <View key={id} style={s.sektion}>
            <View style={s.sektionKopf}>
              <Text style={s.sektionTitel}>{t("home.recentSessions")}</Text>
            </View>
            {feed.slice(0, 3).map((item) => (
              <SwipeableTrainingItem
                key={`${item.source}-${item.id}`}
                trainingId={item.id}
                enabled={!isWalkFeedItem(item)}
                onDelete={() => deleteItem(item)}
              >
                <UnitListCard unit={item} onPress={() => openFeedItem(item)}
                  onLongPress={() => { setMenuItem(item); setMenuOpen(true); }}
                  {...actionMenuA11y(feedItemActions(item))} />
              </SwipeableTrainingItem>
            ))}
          </View>
        );
      case "badges":
        return (
          <HomeBadgesWidget
            key={id}
            feed={feed}
            dogIds={dogIds}
            dogs={dogs}
            onOpen={() => router.push("/erfolge" as never)}
          />
        );
      case "dogs":
        return (
          <View key={id} style={s.sektion}>
            <View style={s.sektionKopf}>
              <Text style={s.sektionTitel}>{t("dogs.title")}</Text>
              <TouchableOpacity
                onPress={() => router.push("/(tabs)/dogs")}
                activeOpacity={0.7}
              >
                <Text style={s.sektionLink}>{t("home.viewAllDogs")}</Text>
              </TouchableOpacity>
            </View>

            {hundeLoading ? (
              <ActivityIndicator color={C.accent} style={{ marginVertical: 20 }} />
            ) : letzteHunde.length > 0 ? (
              <View style={s.hundeListe}>
                {letzteHunde.map((hund) => (
                  <DogCard key={hund.id} dog={hund} />
                ))}
              </View>
            ) : (
              <AnimatedPressable style={s.leerKarte} onPress={() => router.push("/add-dog")}>
                <View style={s.leerIcon}>
                  <Ionicons name="add" size={24} color={C.accent} />
                </View>
                <View>
                  <Text style={s.leerTitel}>{t("home.addFirstDog")}</Text>
                  <Text style={s.leerUnter}>{t("home.tapToStart")}</Text>
                </View>
              </AnimatedPressable>
            )}
          </View>
        );
      case "dog_backpack": {
        const selectedDogIds = backpackWidgetDogIds(config);
        if (selectedDogIds.length === 0) {
          return (
            <DogBackpackWidget
              key={id}
              userId={user?.id}
              dogId={undefined}
              dogName={undefined}
              layout={config.layout}
              onConfigure={() => router.push('/home-customize')}
              onOpen={() => {}}
            />
          );
        }
        return (
          <View key={id}>
            {selectedDogIds.map(dogId => {
              const dog = dogs.find(item => item.id === dogId);
              return (
                <DogBackpackWidget
                  key={dogId}
                  userId={user?.id}
                  dogId={dogId}
                  dogName={dog?.name}
                  layout={config.layout}
                  onConfigure={() => router.push('/home-customize')}
                  onOpen={() => {
                    if (!dog) return;
                    router.push({ pathname: '/dog-backpack/[id]', params: { id: dog.id, name: dog.name } } as never);
                  }}
                />
              );
            })}
          </View>
        );
      }
      default:
        return null; // unbekannte/veraltete Widget-ID → still überspringen
    }
  };

  // Bearbeiten-Modus (Variante A, 12.12.2026): lange auf eine Karte drücken.
  // «Letzte Einheiten» behält sein eigenes Schnellmenü beim langen Drücken und
  // startet den Modus darum nicht; dorthin führt jede andere Karte oder der
  // Regler-Knopf (Bedienungshilfe-Aktion «Startseite bearbeiten»).
  const [editing, setEditing] = useState(false);
  const startEditing = useCallback(() => {
    haptic.medium();
    setMenuOpen(false);
    setEditing(true);
  }, []);
  const stopEditing = useCallback(() => setEditing(false), []);
  const renderEditable = (id: HomeWidgetId) => {
    const node = renderWidget(id);
    if (!node || id === "recent_sessions") return node;
    return (
      <LongPressCard key={id} onLongPress={startEditing}>{node}</LongPressCard>
    );
  };

  if (editing) {
    return <HomeEditMode config={config} onDone={stopEditing} bottomInset={bottomInset} renderCard={renderWidget} />;
  }

  return (
    <SafeAreaView style={s.safe} edges={["top"]}>
      <ScrollView
        ref={scrollRef}
        style={s.scroll}
        contentContainerStyle={s.inhalt}
        showsVerticalScrollIndicator={false}
        onScroll={(e) => reportScroll(e.nativeEvent.contentOffset.y)}
        scrollEventThrottle={16}
      >
        {/* ── HEADER ── */}
        <View style={s.header}>
          <View style={s.logoReihe}>
            <Image
              source={require("@/assets/images/anyvologo.png")}
              style={s.logoIcon}
              contentFit="contain"
            />
            <Text style={s.logoText}>ANYVO</Text>
          </View>
          <ConnectHeaderButton count={connect?.badge ?? 0} />
        </View>

        {/* ── HERO-BANNER ── */}
        <View style={s.hero}>
          {/* Hund-Kopf: contentPosition="top" zeigt oberen Bildbereich */}
          <Image
            source={require("@/assets/images/yam20.jpg")}
            style={s.heroImg}
            contentFit="cover"
            contentPosition="top"
          />

          {/* Vignette oben */}
          <LinearGradient
            colors={["rgba(9,9,15,0.85)", "transparent"]}
            style={s.vignOben}
            pointerEvents="none"
          />
          {/* Vignette links */}
          <LinearGradient
            colors={["rgba(9,9,15,0.5)", "transparent"]}
            start={{ x: 0, y: 0.5 }}
            end={{ x: 1, y: 0.5 }}
            style={s.vignLinks}
            pointerEvents="none"
          />
          {/* Vignette rechts */}
          <LinearGradient
            colors={["transparent", "rgba(9,9,15,0.5)"]}
            start={{ x: 0, y: 0.5 }}
            end={{ x: 1, y: 0.5 }}
            style={s.vignRechts}
            pointerEvents="none"
          />
          {/* Goldener Glow */}
          <LinearGradient
            colors={["transparent", "rgba(196,168,0,0.08)"]}
            style={StyleSheet.absoluteFill}
            pointerEvents="none"
          />
          {/* Starker Fade nach unten */}
          <LinearGradient
            colors={["transparent", "rgba(9,9,15,0.7)", "#09090F"]}
            style={s.vignUnten}
            pointerEvents="none"
          />

          <View style={s.heroKopf}>
            <HomeDayGreeting key={user?.id ?? 'signed-out'} ownerId={user?.id}
              ready={!profileLoading}
              name={homeProfile?.id === user?.id ? homeProfile?.full_name ?? user?.user_metadata?.full_name : user?.user_metadata?.full_name}
              username={homeProfile?.id === user?.id ? homeProfile?.username : null} />
            {/* Dezenter Anpassen-Button + Hilfe (Coachmark „home") */}
            <View style={s.heroBtnReihe}>
              {/* Aktiver Hund (app-weit) — nur bei mehr als einem Hund sichtbar */}
              <ActiveDogSwitcher dogs={dogs} />
              <HelpButton topicId="home" autoShow tint={C.white} style={s.heroIconBtn} />
              <TouchableOpacity
                style={s.anpassenBtn}
                onPress={() => router.push("/home-customize")}
                onLongPress={startEditing}
                activeOpacity={0.7}
                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                accessibilityRole="button"
                accessibilityLabel={t("home.customizeTitle")}
                accessibilityActions={[{ name: "editHome", label: t("home.editTitle") }]}
                onAccessibilityAction={(e) => { if (e.nativeEvent.actionName === "editHome") startEditing(); }}
              >
                <Ionicons name="options-outline" size={20} color={C.white} />
              </TouchableOpacity>
            </View>
          </View>

          <View style={s.heroStats}>
            <View style={s.heroStatElement}>
              <Text style={s.heroStatWert}>
                {hundeLoading ? "—" : dogs.length}
              </Text>
              <Text style={s.heroStatLabel}>{t("home.statDogs")}</Text>
            </View>
            <View style={s.heroStatTrenner} />
            {everydayStats ? (
              <>
                <View style={s.heroStatElement}>
                  <Text style={[s.heroStatWert, dueSoon > 0 && s.heroStatAkzent]}>
                    {due.loading ? "—" : dueSoon}
                  </Text>
                  <Text style={s.heroStatLabel}>{t("home.statDueSoon")}</Text>
                </View>
                <View style={s.heroStatTrenner} />
                <View style={s.heroStatElement}>
                  <Text style={s.heroStatWert}>
                    {due.loading || nextDueDays == null ? "—" : t("home.statDaysShort", { count: nextDueDays })}
                  </Text>
                  <Text style={s.heroStatLabel}>{t("home.statNextDue")}</Text>
                </View>
              </>
            ) : (
              <>
                <View style={s.heroStatElement}>
                  <Text style={s.heroStatWert}>
                    {feedLoading ? "—" : feed.length}
                  </Text>
                  <Text style={s.heroStatLabel}>{t("home.statUnits")}</Text>
                </View>
                <View style={s.heroStatTrenner} />
                <View style={s.heroStatElement}>
                  <Text
                    style={[
                      s.heroStatWert,
                      parseInt(serie) > 0 && s.heroStatAkzent,
                    ]}
                  >
                    {serie}
                  </Text>
                  <Text style={s.heroStatLabel}>{t("home.statStreak")}</Text>
                </View>
              </>
            )}
          </View>

          {/* ── SLOGAN ── dezent unter den Zahlen, damit nichts über dem Hund liegt */}
          <View style={s.slogan} pointerEvents="none">
            {/* Hundesport/Beides/Trainer: englischer Slogan wie bisher; Alltag: «Dein Hund. Dein Alltag.» (Nutzerin 12.12.) */}
            {everydayStats ? (
              t("auth.heroTitle").split("\n").map((zeile, i) => (
                <Text key={i} style={[s.sloganZeile, i > 0 && s.sloganGold]}>{zeile.toUpperCase()}</Text>
              ))
            ) : (
              <>
                <Text style={s.sloganZeile}>TRAIN.</Text>
                <Text style={[s.sloganZeile, s.sloganGrau]}>ANALYZE.</Text>
                <Text style={[s.sloganZeile, s.sloganGold]}>IMPROVE.</Text>
              </>
            )}
          </View>
        </View>

        <OfflineBanner />

        {/* Einmalige Frage «Nutzungsstatistik teilen?» für bisherige Nutzer:innen (12.12.2026). */}
        <UsageConsentCard variant="home" />

        {/* Einmaliger Hinweis «Neu: Active jährlich» nur für Active monatlich (09.12.2026). */}
        <YearlyOfferCard />

        {/* Einmaliger Hinweis «Neu: Partner-Vorteile» (Pokusa, 17.12.2026). */}
        <PartnerHomeCard />

        {/* Läufigkeit und «Du betreust …» sind seit 12.12.2026 normale Widgets
            (heat/caring): standardmässig ganz oben, aber verschieb- und ausblendbar. */}

        {/* ── KONFIGURIERBARE WIDGETS (Reihenfolge/Sichtbarkeit aus der Config) ── */}
        {/* Breiter Bildschirm (Falthandy offen, iPhone Duo innen, Tablet): zwei
            Spalten in derselben Reihenfolge; Handy: eine Spalte wie bisher. */}
        {wide ? (
          <View style={s.spalten}>
            {splitIntoColumns(visibleWidgets(config)).map((ids, i) => (
              <View key={i} style={s.spalte}>{ids.map(renderEditable)}</View>
            ))}
          </View>
        ) : (
          visibleWidgets(config).map(renderEditable)
        )}

        <View style={{ height: bottomInset }} />
      </ScrollView>
      <AnyvoActionMenu visible={menuOpen} onClose={() => setMenuOpen(false)}
        title={menuItem ? feedItemTitle(menuItem) : undefined}
        actions={menuItem ? feedItemActions(menuItem) : []} />
      {toast}
      {/* Proaktives ACTIVE-Trial-Angebot (nur eligible NEWBIE nach 1. Training, mit Cooldown). */}
      <ActiveTrialGate />
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  safe:   { flex: 1, backgroundColor: C.bg },
  scroll: { flex: 1 },
  inhalt: { paddingBottom: 0 },
  gassiCard: { marginHorizontal: 20 },
  // Zwei Spalten auf breitem Bildschirm: jedes Widget bringt seine 20 pt
  // Seitenabstand selbst mit, die Spalten liegen deshalb ohne Zusatzabstand nebeneinander.
  spalten: { flexDirection: 'row', alignItems: 'flex-start' },
  spalte:  { flex: 1, minWidth: 0 },

  header: {
    flexDirection:     'row',
    justifyContent:    'space-between',
    alignItems:        'center',
    paddingHorizontal: 20,
    paddingTop:        8,
    paddingBottom:     12,
  },
  logoReihe: {
    flexDirection: 'row',
    alignItems:    'center',
    gap:           10,
  },
  logoIcon: {
    width:        36,
    height:       36,
    borderRadius: 8,
  },
  logoText: {
    color:         '#00FFCC',
    fontSize:      16,
    fontWeight:    '800',
    letterSpacing: 2.5,
  },
  bellBtn: {
    width:           38,
    height:          38,
    borderRadius:    19,
    backgroundColor: '#13131E',
    borderWidth:     1,
    borderColor:     '#1C1C2C',
    alignItems:      'center',
    justifyContent:  'center',
  },

  hero: {
    minHeight: 380,
    marginBottom: 20,
    justifyContent: "space-between",
    overflow: "hidden",
  },
  heroImg: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 },

  slogan: {
    // Normaler Fluss unter der Statistik; bei grosser Schrift umbrechen statt abschneiden.
    paddingHorizontal: 20,
    paddingBottom: 18,
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "center",
    columnGap: 8,
  },
  sloganZeile: {
    fontSize: 11,
    fontWeight: "700",
    color: "#FFFFFF",
    letterSpacing: 2,
    lineHeight: 18,
  },
  sloganGrau: { color: "#888888" },
  sloganGold: { color: "#00FFCC" },

  vignOben: { position: "absolute", top: 0, left: 0, right: 0, height: 120 },
  vignUnten: {
    position: "absolute",
    bottom: 0,
    left: 0,
    right: 0,
    height: 200,
  },
  vignLinks: { position: "absolute", top: 0, bottom: 0, left: 0, width: 80 },
  vignRechts: { position: "absolute", top: 0, bottom: 0, right: 0, width: 80 },

  heroKopf: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingHorizontal: 20,
    paddingTop: 16,
  },
  heroBtnReihe: { flexDirection: "row", alignItems: "center", gap: 6 },
  heroIconBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: "rgba(255,255,255,0.12)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.18)",
  },
  anpassenBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: "rgba(255,255,255,0.12)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.18)",
    alignItems: "center",
    justifyContent: "center",
  },
  benachrichtigungBtn: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: "rgba(255,255,255,0.10)",
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.15)",
    alignItems: "center",
    justifyContent: "center",
  },

  heroStats: { flexDirection: "row", marginTop: "auto", paddingTop: 24, paddingHorizontal: 20, paddingBottom: 14 },
  heroStatElement: { flex: 1, alignItems: "center" },
  heroStatTrenner: {
    width: 1,
    backgroundColor: "rgba(255,255,255,0.12)",
    marginVertical: 4,
  },
  heroStatWert: {
    fontSize: 22,
    color: C.white,
    fontWeight: "900",
    letterSpacing: -0.5,
    marginBottom: 2,
  },
  heroStatAkzent: { color: C.accent },
  heroStatLabel: {
    fontSize: 9,
    color: "rgba(255,255,255,0.55)",
    fontWeight: "700",
    letterSpacing: 1.2,
  },

  wocheKarte: {
    backgroundColor: C.card,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: C.border,
    padding: 16,
    marginHorizontal: 20,
    marginBottom: 16,
  },
  glassBg:   { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 },
  wocheLabel: {
    fontSize: 9,
    color: C.muted,
    fontWeight: "700",
    letterSpacing: 1.5,
    marginBottom: 12,
  },
  wocheReihe: { flexDirection: "row", justifyContent: "space-between" },
  tagSpalte: { alignItems: "center", gap: 8 },
  tagText: { fontSize: 11, color: C.muted, fontWeight: "600" },
  tagTextAktiv: { color: C.white, fontWeight: "800" },
  tagPunkt: { width: 8, height: 8, borderRadius: 4, backgroundColor: C.border },
  tagPunktHeute: {
    borderWidth: 1.5,
    borderColor: C.accent,
    backgroundColor: "transparent",
  },
  tagPunktGefuellt: { backgroundColor: C.accent },

  ctaBanner: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    borderRadius: 20,
    padding: 22,
    marginHorizontal: 20,
    marginBottom: 28,
    overflow: "hidden",
  },
  ctaTitel: {
    fontSize: 18,
    color: C.accentText,
    fontWeight: "900",
    letterSpacing: 0.5,
    marginBottom: 4,
  },
  ctaUnter: { fontSize: 13, color: `${C.accentText}80` },
  ctaIcon: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: "rgba(0,0,0,0.15)",
    alignItems: "center",
    justifyContent: "center",
  },

  mainActions: { flexDirection: "row", gap: 12, paddingHorizontal: 20, marginBottom: 28 },
  mainCard: {
    flex: 1, minHeight: 120, borderRadius: 22, padding: 16,
    justifyContent: "space-between", gap: 8, overflow: "hidden",
  },
  mainCardAlt:   { backgroundColor: C.card, borderWidth: 1, borderColor: C.border },
  mainTitelDark: { fontSize: 16, color: C.accentText, fontWeight: "900", letterSpacing: -0.3 },
  mainSubDark:   { fontSize: 12, color: `${C.accentText}99`, fontWeight: "600" },
  mainTitel:     { fontSize: 16, color: C.white, fontWeight: "900", letterSpacing: -0.3 },
  mainSub:       { fontSize: 12, color: C.muted, fontWeight: "600" },

  sektion: { marginBottom: 28, paddingHorizontal: 20 },
  sektionKopf: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 14,
  },
  sektionTitel: {
    fontSize: 15,
    color: C.white,
    fontWeight: "800",
    letterSpacing: 0.3,
  },
  sektionLink: { fontSize: 13, color: C.accent, fontWeight: "700" },

  hundeListe: { gap: 10 },

  leerKarte: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    backgroundColor: C.card,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: C.border,
    borderStyle: "dashed",
    padding: 18,
  },
  leerIcon: {
    width: 48,
    height: 48,
    borderRadius: 14,
    backgroundColor: C.accentDim,
    alignItems: "center",
    justifyContent: "center",
  },
  leerTitel: {
    fontSize: 15,
    color: C.white,
    fontWeight: "700",
    marginBottom: 2,
  },
  leerUnter: { fontSize: 13, color: C.muted },

  aktionen: { flexDirection: "row", gap: 10, marginTop: 12 },
  aktion: { flex: 1, alignItems: "center", gap: 8 },
  aktionIcon: {
    width: 56,
    height: 56,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
  },
  aktionLabel: {
    fontSize: 10,
    color: C.muted,
    fontWeight: "600",
    textAlign: "center",
    letterSpacing: 0.3,
  },
});
