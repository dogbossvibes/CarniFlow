import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { ActivityIndicator, Alert, BackHandler, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, usePreventRemove, useRouter } from 'expo-router';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import * as Location from 'expo-location';
import * as Crypto from 'expo-crypto';
import { useT } from '@/i18n';
import { useSession } from '@/hooks/useSession';
import { useDogs } from '@/hooks/useDogs';
import { GlassDetentSheet } from '@/components/ui/GlassDetentSheet';
import { HoldToConfirmPill } from '@/components/ui/HoldToConfirmPill';
import type { SheetDetent } from '@/components/ui/sheetDetents';
import { hapticMarker, hapticSuccess, hapticTap } from '@/features/tracking/utils/haptics';
import { addWatchActionListener } from '@/modules/anyvo-session-activity';
import { clearWatchRecording, setWatchRecording } from '@/modules/anyvo-watch-bridge';
import { speechLanguage } from '@/features/tracking/hooks/useTrackVoiceGuidance';
import { syncNow } from '@/features/sync/services/syncEngine';
import { fetchCurrentWeather } from '@/services/weatherService';
import { loadHomeZones, useHomeZones } from '@/features/home-zone/store';
import { insideHomeZone, type HomeZone } from '@/features/home-zone/zones';
import { askWalkNotificationOnce, weatherPosition } from '@/features/gassi/androidStart';
import { ZughundLocationDisclosure } from '@/features/zughund/ui';
import { startLiveStatus, stopLiveStatus, updateLiveStatus } from '@/features/zughund/liveStatus';
import { useVoiceSession } from '@/features/voice/hooks/useVoiceSession';
import type { FieldVoiceEffect } from '@/features/voice/services/fieldVoiceController';
import { VoiceEndConfirm, VoiceListeningPill, VoiceMicButton } from '@/features/voice/components/FieldVoiceUi';
import { speakVoiceFeedback, statusParts } from '@/features/voice/services/voiceFeedback';
import type { TranslationKey } from '@/i18n';
import { formatTime } from '@/i18n/format';
import {
  countMarks, currentStreak, formatAmount, formatClock, formatKm, GASSI_DATA_VERSION, HOT_PAVEMENT_C, marksForStorage,
  resolveGoal, routeForStorage, SHORT_WALK_S, walkAmount, walkDistanceM, walkDurationS, weekProgress,
  type GassiData, type MarkKind,
} from '@/features/gassi/model';
import { autoGoal } from '@/features/gassi/activity';
import {
  addWalkMark, adoptStoredWalk, beginWalk, clearActiveWalk, finishWalk, getActiveWalk, loadStoredWalk, pausedMsAt,
  setWalkPaused, setWalkTemp, startWalkWatchers, subscribeActiveWalk, undoWalkMark, type ActiveWalk,
} from '@/features/gassi/recorder';
import { saveLocalWalk } from '@/features/gassi/repository';
import { getRouteMode, setLastDogs } from '@/features/gassi/settings';
import { blockWalkStart } from '@/features/gassi/lock';
import { useGassiT } from '@/features/gassi/i18n';
import { walkVoiceStep } from '@/features/gassi/voice';
import { GassiLiveMap } from '@/features/gassi/GassiLiveMap';
import { RouteThumb } from '@/features/gassi/RouteThumb';
import { refreshGoalReminder, useGassiWeek } from '@/features/gassi/useGassiWeek';
import { summaryOf, toSnapshot } from '@/features/route-plans/model';
import { getRoutePlan } from '@/features/route-plans/storage';
import { useLivePlan } from '@/features/route-plans/useLivePlan';
import { useRoutePlansT } from '@/features/route-plans/i18n';
import { PlannedVsActual } from '@/features/route-plans/PlannedVsActual';

// Spaziergang: Start (ein Tipp auf der Startseite) → unterwegs → Rückblick → speichern.
// Daten: Sitzungstyp 'gassi' (lokal zuerst, dann Sync). Fährten, Mantrails und Zughund-Läufe
// werden nie berührt. Der laufende Spaziergang liegt bis zum Speichern auch in AsyncStorage
// (recorder.ts), damit nach einem Absturz nichts verloren geht.

type Phase = 'boot' | 'live' | 'end' | 'saving' | 'saved';
const ACCENT = '#00FFCC';
const PEE_BLUE = '#7cc7ff';

function useActiveWalk(): ActiveWalk | null {
  return useSyncExternalStore(subscribeActiveWalk, getActiveWalk, getActiveWalk);
}

export default function GassiRunScreen() {
  const t = useGassiT();
  const { t: tc, locale } = useT();
  const router = useRouter();
  const params = useLocalSearchParams<{ start?: string; dogs?: string; plan?: string }>();
  const tp = useRoutePlansT();
  const { session } = useSession();
  const uid = session?.user?.id ?? null;
  const { dogs } = useDogs();
  const insets = useSafeAreaInsets();
  const comma = locale !== 'en';
  const walk = useActiveWalk();
  const zonesLive = useHomeZones();

  const [phase, setPhase] = useState<Phase>('boot');
  const [now, setNow] = useState(() => Date.now());
  const [background, setBackground] = useState(true);
  const [showDisclosure, setShowDisclosure] = useState(false);
  const [detent, setDetent] = useState<SheetDetent>('medium');
  const [sheetH, setSheetH] = useState(320);
  const [finished, setFinished] = useState<{ walk: ActiveWalk; endedAt: number } | null>(null);
  const [zones, setZones] = useState<HomeZone[]>([]);
  const [note, setNote] = useState('');
  const booted = useRef(false);
  const startDogs = useRef<string[]>([]);

  const dogName = useCallback((id: string) => dogs.find(d => d.id === id)?.name ?? '—', [dogs]);

  // Ziele und Verlauf der Woche (für Fortschritt live und im Rückblick). Nur lesend.
  const week = useGassiWeek(uid);
  const history = week.walks;
  const goals = week.goals;

  // ── Start ────────────────────────────────────────────────────────────────
  const begin = useCallback(async (allowBackground: boolean) => {
    if (!uid) return;
    const ids = startDogs.current;
    const fg = await Location.requestForegroundPermissionsAsync().catch(() => null);
    if (fg?.status !== 'granted') { Alert.alert(t('permissionDeniedTitle'), t('permissionDenied')); router.back(); return; }
    if (allowBackground) {
      const bg = await Location.getBackgroundPermissionsAsync().catch(() => null);
      if (bg?.status !== 'granted') await Location.requestBackgroundPermissionsAsync().catch(() => null);
    }
    await askWalkNotificationOnce();
    const walkId = Crypto.randomUUID();
    const routeMode = await getRouteMode(uid);
    // Freiwillig gewählte Strecke (nur Anzeige); fehlt sie inzwischen, startet der Spaziergang ohne.
    const plan = await getRoutePlan(uid, params.plan).catch(() => null);
    await beginWalk({ walkId, userId: uid, dogIds: ids, routeMode, tempC: null, startedAt: Date.now(), routePlan: plan ? toSnapshot(plan) : null });
    void setLastDogs(uid, ids);
    hapticSuccess();
    setNow(Date.now());
    setPhase('live');
    try {
      const r = await startWalkWatchers({ notificationTitle: t('notifTitle'), notificationBody: t('notifBody'), allowBackground });
      setBackground(r.background);
    } catch {
      setBackground(false);
      Alert.alert(t('permissionDeniedTitle'), t('permissionDenied'));
    }
    // Wetter erst nach dem Start: der Start wartet nie auf das Netz.
    void (async () => {
      try {
        const pos = await weatherPosition();
        const w = pos ? await fetchCurrentWeather(pos.coords.latitude, pos.coords.longitude) : null;
        if (w && Number.isFinite(w.temperature)) await setWalkTemp(walkId, w.temperature);
      } catch { /* Wetter ist optional */ }
    })();
  }, [uid, t, router, params.plan]);

  // Beim Öffnen: laufenden Spaziergang zeigen, unterbrochenen fortsetzen oder neu starten.
  useEffect(() => {
    if (booted.current || !uid) return;
    booted.current = true;
    void (async () => {
      const inMemory = getActiveWalk();
      // Beendet, aber noch nicht gespeichert (z. B. Zurück-Taste, App geschlossen): wieder zum Abschluss.
      const reopenEnd = async () => {
        const done = await finishWalk();
        if (!done) { router.replace('/gassi' as never); return; }
        setFinished(done); setZones(await loadHomeZones().catch(() => [])); setPhase('end');
      };
      if (inMemory && inMemory.userId === uid) {
        if (inMemory.endedAt != null) { await reopenEnd(); return; }
        setPhase('live'); return;
      }
      const stored = await loadStoredWalk();
      if (stored && stored.userId === uid) {
        await adoptStoredWalk(stored);
        if (stored.endedAt != null) { await reopenEnd(); return; }
        const lastT = stored.points[stored.points.length - 1]?.t ?? stored.startedAt;
        // Seit Stunden liegengeblieben (Akku leer, Absturz): gleich zum Rückblick, nichts geht verloren.
        if (Date.now() - lastT > 6 * 3_600_000) {
          const done = await finishWalk(true);
          if (done) { setFinished(done); setZones(await loadHomeZones().catch(() => [])); setPhase('end'); }
          return;
        }
        const r = await startWalkWatchers({ notificationTitle: t('notifTitle'), notificationBody: t('notifBody'), allowBackground: true }).catch(() => ({ background: false }));
        setBackground(r.background);
        setPhase('live');
        return;
      }
      if (params.start !== '1') { router.replace('/gassi' as never); return; }
      const ids = (params.dogs ?? '').split(',').filter(Boolean).slice(0, 4);
      if (!ids.length) { Alert.alert(t('pickDogFirst')); router.back(); return; }
      startDogs.current = ids;
      if (await blockWalkStart(router)) { router.back(); return; }
      const bg = await Location.getBackgroundPermissionsAsync().catch(() => null);
      if (bg?.status === 'granted') void begin(true);
      else setShowDisclosure(true);
    })();
  }, [uid, params.start, params.dogs, begin, router, t]);

  // Uhr während des Spaziergangs.
  useEffect(() => {
    if (phase !== 'live') return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [phase]);

  // Verlassen nur bewusst: während der Aufnahme gar nicht, auf dem Abschluss (Android-Zurück)
  // nur mit «Speichern» oder «Verwerfen». Nach dem Speichern/Verwerfen gibt leave() den Weg frei.
  const saveRef = useRef<(force?: boolean) => Promise<void>>(async () => {});
  const allowLeave = usePreventRemove(phase === 'live' || phase === 'saving' || phase === 'end', useCallback(({ repeat }: { repeat: () => void }) => {
    if (phase !== 'end') {
      Alert.alert(t('holdToEnd'), t('noBack'), [{ text: tc('common.ok'), style: 'cancel' }]);
      return;
    }
    Alert.alert(t('leaveEndTitle'), t('leaveEndBody'), [
      { text: t('cancel'), style: 'cancel' },
      { text: t('discard'), style: 'destructive', onPress: () => { void clearActiveWalk().then(() => { setPhase('saved'); repeat(); }); } },
      { text: t('save'), onPress: () => { void saveRef.current(); } },
    ]);
  }, [phase, t, tc]));

  const distanceM = useMemo(() => walkDistanceM((finished?.walk ?? walk)?.points ?? []), [finished, walk]);
  const livePlan = useLivePlan(walk?.routePlan, walk?.points[walk.points.length - 1] ?? null, distanceM, tp, comma);
  const elapsedS = walk ? Math.max(0, (now - walk.startedAt - pausedMsAt(walk, now)) / 1000) : 0;
  const statsRef = useRef({ distanceM: 0, elapsedS: 0 });
  useEffect(() => { statsRef.current = { distanceM, elapsedS }; });

  // Fortschritt je Hund (Woche) inklusive des laufenden Spaziergangs.
  const progressFor = useCallback((dogId: string, extra: { distanceM: number; durationS: number }) => {
    const dog = dogs.find(d => d.id === dogId);
    const goal = resolveGoal(goals, dogId, dog?.birth_date ?? null, Date.now(), autoGoal(dog, Date.now()));
    const before = weekProgress(history, dogId, goal, Date.now());
    const add = walkAmount(extra, goal.unit);
    const done = before.done + add;
    const ratio = goal.unit === 'none' || !(goal.target > 0) ? 0 : Math.min(1, done / goal.target);
    return { goal, before, add, done, ratio, reached: goal.unit !== 'none' && done >= goal.target };
  }, [dogs, goals, history]);

  // ── Sperrbildschirm (iOS Live-Aktivität) bzw. laufende Mitteilung (Android). Nur Anzeige. ──
  const liveTitle = walk ? `${walk.pausedAt != null ? `${t('paused')} · ` : ''}${t('liveTitle')} · ${walk.dogIds.map(dogName).join(', ')}` : '';
  const liveSubtitle = walk ? `${formatClock(elapsedS)} · ${formatKm(distanceM, comma)} km` : '';
  const liveStarted = useRef(false);
  useEffect(() => {
    if (phase !== 'live' || !walk) return;
    const text = { title: liveTitle, subtitle: liveSubtitle };
    // ANYVO-Uhr-App (Paket B): Zeit, Strecke und Tasten Pipi / Kot / Pause. Nie Beenden.
    setWatchRecording({
      kind: 'gassi', title: `${t('liveTitle')} · ${walk.dogIds.map(dogName).join(', ')}`,
      value: formatKm(distanceM, comma), unit: 'km', side: '', elapsedS, paused: walk.pausedAt != null, pausedLabel: t('paused'),
      buttons: [{ action: 'pee', label: t('pee') }, { action: 'poo', label: t('poo') },
        { action: 'pauseToggle', label: walk.pausedAt != null ? t('resume') : t('pause') }],
    });
    if (!liveStarted.current) { liveStarted.current = true; void startLiveStatus(text, t('liveChannel')); return; }
    void updateLiveStatus(text, t('liveChannel'));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- Uhr-Werte ändern sich mit denselben Werten wie der Text
  }, [phase, walk, liveTitle, liveSubtitle, t]);
  useEffect(() => { if (phase !== 'live') clearWatchRecording('gassi'); }, [phase]);
  useEffect(() => () => clearWatchRecording('gassi'), []);
  useEffect(() => {
    if (phase === 'live') return;
    if (liveStarted.current) { liveStarted.current = false; void stopLiveStatus(); }
  }, [phase]);

  // Android: Zurück verkleinert zuerst das Panel.
  useEffect(() => {
    if (phase !== 'live' || detent !== 'large') return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { setDetent('medium'); return true; });
    return () => sub.remove();
  }, [phase, detent]);

  // ── Aktionen ─────────────────────────────────────────────────────────────
  const stop = useCallback(async () => {
    const done = await finishWalk();
    if (!done) { allowLeave(); router.back(); return; }
    setFinished(done);
    setZones(await loadHomeZones().catch(() => []));
    setPhase('end');
  }, [router, allowLeave]);

  const mark = useCallback((kind: MarkKind) => {
    hapticMarker();
    void addWalkMark(kind);
  }, []);

  // Apple Watch / Kontrollzentrum (nächster nativer Build, iOS 18+): Steuerelemente Pipi, Kot,
  // Pause/Weiter. Dieselben Funktionen wie die Tasten hier. Nie Beenden, nur während des Gassi.
  useEffect(() => {
    if (phase !== 'live') return undefined;
    return addWatchActionListener(event => {
      const w = getActiveWalk();
      if (!w) return;
      if (event.action === 'pee' || event.action === 'poo') mark(event.action);
      else if (event.action === 'pauseToggle') { hapticTap(); void setWalkPaused(w.pausedAt == null); }
    });
  }, [phase, mark]);

  const discard = useCallback(() => {
    Alert.alert(t('discardTitle'), t('discardBody'), [
      { text: t('cancel'), style: 'cancel' },
      { text: t('discard'), style: 'destructive', onPress: () => { void clearActiveWalk().then(() => { setPhase('saved'); allowLeave(); router.back(); }); } },
    ]);
  }, [t, router, allowLeave]);

  // ── Sprachsteuerung: «Pipi», «Kot», «Pause», «Weiter», «Wie weit?», «Stopp» + «Ja». ──
  // Jeder Befehl ruft dieselbe Funktion wie die Taste. Erkannter Text wird nicht gespeichert.
  const speak = useCallback((text: string) => { speakVoiceFeedback(text, speechLanguage(locale)); }, [locale]);
  const setAskingEndRef = useRef<(v: boolean) => void>(() => {});
  const onVoiceEffect = useCallback((effect: FieldVoiceEffect) => {
    const w = getActiveWalk();
    if (!w) return;
    const step = walkVoiceStep(effect);
    switch (step.run) {
      case 'mark': mark(step.mark); speak(t(step.mark === 'pee' ? 'voicePee' : 'voicePoo')); return;
      case 'pause': if (w.pausedAt == null) { hapticTap(); void setWalkPaused(true); } speak(tc(step.speakKey as TranslationKey)); return;
      case 'resume': if (w.pausedAt != null) { hapticTap(); void setWalkPaused(false); } speak(tc(step.speakKey as TranslationKey)); return;
      case 'status': {
        const p = statusParts(statsRef.current.distanceM, statsRef.current.elapsedS);
        speak(t('voiceStatus', { min: p.min, km: comma ? p.km.replace('.', ',') : p.km }));
        return;
      }
      case 'ask_end': setAskingEndRef.current(true); hapticMarker(); speak(tc(step.speakKey as TranslationKey)); return;
      case 'end_cancelled': setAskingEndRef.current(false); speak(tc(step.speakKey as TranslationKey)); return;
      case 'finish': setAskingEndRef.current(false); hapticSuccess(); void stop(); return;
      default: return;
    }
  }, [mark, speak, t, tc, comma, stop]);
  const voice = useVoiceSession('walk', phase === 'live', onVoiceEffect);
  useEffect(() => { setAskingEndRef.current = voice.setAskingEnd; });
  const { toggle: toggleVoice, listening: voiceListening, available: voiceAvailable } = voice;
  useEffect(() => {
    if (voice.status === 'denied') Alert.alert(tc('voiceField.denied'));
    else if (voice.status === 'error' && voice.wanted) Alert.alert(tc('voiceField.failed'));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- nur beim Wechsel des Status melden
  }, [voice.status]);
  // Bildschirm wach halten, wenn kein Hintergrund-Standort läuft oder die Sprachsteuerung zuhört.
  useEffect(() => {
    if (phase !== 'live' || (background && !voiceListening)) return;
    void activateKeepAwakeAsync('gassi').catch(() => {});
    return () => { deactivateKeepAwake('gassi'); };
  }, [phase, background, voiceListening]);
  const micControl = useMemo(() => (voiceAvailable
    ? <VoiceMicButton listening={voiceListening} onPress={() => { hapticTap(); toggleVoice(); }} testID="gassi-voice-toggle" />
    : null), [voiceAvailable, voiceListening, toggleVoice]);
  const mapLabels = useMemo(() => ({ unavailable: t('mapUnavailable'), recenter: t('mapRecenter') }), [t]);

  // ── Speichern ────────────────────────────────────────────────────────────
  // «Trotzdem speichern» im Hinweis ruft save erneut auf (über die Referenz, immer die aktuelle Fassung).
  const save = useCallback(async (force = false) => {
    if (!finished || !uid) return;
    const { walk: w, endedAt } = finished;
    const durationS = walkDurationS(w.startedAt, endedAt, w.pausedMs);
    if (!force && durationS < SHORT_WALK_S) {
      Alert.alert(t('tooShortTitle'), t('tooShortBody'), [
        { text: t('cancel'), style: 'cancel' },
        { text: t('saveAnyway'), onPress: () => { void saveRef.current(true); } },
        { text: t('discard'), style: 'destructive', onPress: () => { void clearActiveWalk().then(() => { setPhase('saved'); allowLeave(); router.back(); }); } },
      ]);
      return;
    }
    setPhase('saving');
    // Seit 17.12. wird immer die ganze Route gespeichert (routeMode 'full' oder 'none'); die Heimzone
    // braucht es nur noch für den Altwert 'noHome' und darf das Speichern sonst nie blockieren.
    let zonesNow: HomeZone[] = [];
    if (w.routeMode === 'noHome') {
      try { zonesNow = await loadHomeZones(); } catch { setPhase('end'); Alert.alert(t('saveFailed')); return; }
    }
    const { route, homeCut } = routeForStorage(w.points, w.startedAt, w.routeMode, zonesNow);
    const data: GassiData = {
      version: GASSI_DATA_VERSION, dogIds: w.dogIds, distanceM: walkDistanceM(w.points), durationS,
      tempC: w.tempC, routeMode: w.routeMode, route, homeCut, marks: marksForStorage(w.marks, w.routeMode, zonesNow),
      note: note.trim() ? note.trim().slice(0, 500) : null,
      // Nur Name und Länge der geplanten Strecke, nie ihre Punkte (bleiben auf dem Gerät).
      ...(w.routePlan ? { plannedRoute: summaryOf(w.routePlan) } : {}),
    };
    try {
      await saveLocalWalk({
        localId: w.walkId, userId: uid, title: t('liveTitle'),
        startedAt: new Date(w.startedAt).toISOString(), endedAt: new Date(endedAt).toISOString(), data,
      });
    } catch {
      setPhase('end');
      Alert.alert(t('saveFailed'));
      return;
    }
    // Gespeichert: erst jetzt den Zwischenspeicher der Aufnahme löschen.
    await clearActiveWalk();
    void syncNow().catch(() => {});
    void refreshGoalReminder(uid, dogs, t, comma).catch(() => {});
    hapticSuccess();
    setPhase('saved');
    allowLeave();
    router.replace('/gassi' as never);
  }, [finished, uid, note, t, router, dogs, comma, allowLeave]);
  useEffect(() => { saveRef.current = save; });

  // ── Darstellung: Start ───────────────────────────────────────────────────
  if (phase === 'boot') {
    return (
      <SafeAreaView style={st.safe}>
        <View style={st.center}><ActivityIndicator color={ACCENT} /></View>
        <ZughundLocationDisclosure visible={showDisclosure} title={t('disclosureTitle')} body={t('disclosureBody')}
          notNow={t('notNow')} cont={t('continue')}
          onCancel={() => { setShowDisclosure(false); void begin(false); }}
          onContinue={() => { setShowDisclosure(false); void begin(true); }} />
      </SafeAreaView>
    );
  }

  // ── Darstellung: unterwegs ───────────────────────────────────────────────
  if (phase === 'live' && walk) {
    const paused = walk.pausedAt != null;
    const counts = countMarks(walk.marks);
    const last = walk.points[walk.points.length - 1];
    const inHome = !!last && walk.routeMode === 'noHome' && !!zonesLive?.length && insideHomeZone(last, zonesLive);
    const hot = walk.tempC != null && walk.tempC >= HOT_PAVEMENT_C;
    const extra = { distanceM, durationS: elapsedS };
    return (
      <View style={st.liveRoot}>
        <StatusBar style="light" />
        <GassiLiveMap points={walk.points} marks={walk.marks} zones={zonesLive ?? []} topInset={insets.top + 52} bottomInset={sheetH + 8}
          labels={mapLabels} extraControl={micControl} plannedPath={livePlan?.path ?? null} />
        <View style={[st.topBar, { top: insets.top + 8 }]} pointerEvents="none">
          <View style={st.topPill}>
            <View style={[st.dot, paused && { backgroundColor: '#f5c542' }]} />
            <Text style={st.topPillText} numberOfLines={1}>{`${paused ? `${t('paused')} · ` : ''}${t('liveTitle')} · ${walk.dogIds.map(dogName).join(', ')}`}</Text>
          </View>
          <View style={st.topPill}>
            <Text style={st.topPillText}>{walk.tempC != null ? `${Math.round(walk.tempC)} °C` : walk.lastAccuracy != null ? `± ${walk.lastAccuracy} m` : t('gpsWaiting')}</Text>
          </View>
          {voice.status === 'listening' ? <VoiceListeningPill offline={voice.offline} /> : null}
        </View>
        {inHome && (
          <View style={[st.homePill, { bottom: sheetH + 18 }]} pointerEvents="none">
            <Text style={st.homePillText}>{`🏠 ${t('homeZoneLive')}`}</Text>
          </View>
        )}
        <VoiceEndConfirm visible={voice.askingEnd} title={t('endAsk')}
          onConfirm={() => { voice.closeEndAsk(); hapticSuccess(); void stop(); }} onCancel={voice.closeEndAsk} />
        <GlassDetentSheet detent={detent} onDetent={setDetent} moreLabel={t('sheetMore')} lessLabel={t('sheetLess')}
          bottomInset={insets.bottom} onHeight={setSheetH} testID={`gassi-sheet-${detent}`}>
          {detent === 'small' ? (
            <View style={st.smallRow}>
              <Text style={st.smallVal} testID="gassi-live-time">{formatClock(elapsedS)}</Text>
              <Text style={st.smallVal}>{`${formatKm(distanceM, comma)} km`}</Text>
              <TouchableOpacity accessibilityRole="button" accessibilityLabel={paused ? t('resume') : t('pause')} style={st.pauseSmall}
                onPress={() => { hapticTap(); void setWalkPaused(!paused); }}>
                <Ionicons name={paused ? 'play' : 'pause'} size={20} color="#00231b" />
              </TouchableOpacity>
            </View>
          ) : (
            <View style={{ paddingHorizontal: 18 }}>
              <View style={st.bigRow}>
                <View>
                  <Text style={st.lbl}>{t('time')}</Text>
                  <Text style={st.bigNum} testID="gassi-live-time" accessibilityLabel={`${t('time')} ${formatClock(elapsedS)}`}>{formatClock(elapsedS)}</Text>
                </View>
                <View style={{ alignItems: 'flex-end' }}>
                  <Text style={st.lbl}>{t('distance')}</Text>
                  <Text style={st.midNum}>{formatKm(distanceM, comma)}<Text style={st.unit}> km</Text></Text>
                </View>
              </View>
              {livePlan ? (
                <View testID="gassi-plan-progress" accessible accessibilityLabel={[livePlan.planText, livePlan.leftText].filter(Boolean).join(', ')}>
                  <View style={st.planTrack}><View style={[st.planFill, { width: `${Math.round(livePlan.share * 100)}%` }]} /></View>
                  <View style={st.planRow}>
                    <Text style={st.planText} numberOfLines={1}>{livePlan.planText}</Text>
                    {livePlan.leftText ? <Text style={st.planLeft} numberOfLines={1}>{livePlan.leftText}</Text> : null}
                  </View>
                </View>
              ) : null}
              <View style={st.tiles}>
                {walk.dogIds.slice(0, 4).map(id => {
                  const p = progressFor(id, extra);
                  const pct = Math.round(p.ratio * 100);
                  const left = Math.max(0, p.goal.target - p.done);
                  return (
                    <View key={id} style={st.tile}>
                      <Text style={st.lbl} numberOfLines={1}>{t('weekLabel', { name: dogName(id) })}</Text>
                      {p.goal.unit === 'none' ? (
                        <Text style={st.tileSub}>{formatAmount(p.done, 'min', comma)}</Text>
                      ) : (
                        <>
                          <View style={st.bar}><View style={[st.barFill, { width: `${pct}%` }]} /></View>
                          <Text style={st.tileSub} numberOfLines={2}>
                            {p.reached ? t('weekReached', { pct }) : t('weekLeft', { pct, left: formatAmount(left, p.goal.unit, comma) })}
                          </Text>
                        </>
                      )}
                    </View>
                  );
                })}
              </View>
              <View style={st.markRow}>
                {(['pee', 'poo'] as const).map(kind => (
                  <TouchableOpacity key={kind} testID={`gassi-mark-${kind}`} accessibilityRole="button"
                    accessibilityLabel={t('markA11y', { kind: t(kind), n: counts[kind] })}
                    accessibilityActions={[{ name: 'undo', label: t('undoMark', { kind: t(kind) }) }]}
                    onAccessibilityAction={e => { if (e.nativeEvent.actionName === 'undo') void undoWalkMark(kind); }}
                    onPress={() => mark(kind)}
                    onLongPress={() => {
                      if (!counts[kind]) return;
                      Alert.alert(t('undoMark', { kind: t(kind) }), undefined, [
                        { text: t('cancel'), style: 'cancel' },
                        { text: t('undo'), onPress: () => { void undoWalkMark(kind); } },
                      ]);
                    }}
                    style={st.markBtn}>
                    <Text style={st.markText}>{`${kind === 'pee' ? '💧' : '💩'} ${t(kind)} · ${counts[kind]}`}</Text>
                  </TouchableOpacity>
                ))}
              </View>
              {detent === 'large' && (
                <View style={{ gap: 6, marginBottom: 10 }}>
                  {hot && <Text style={st.warn}>{t('heatHint')}</Text>}
                  <Text style={st.info}>{walk.routeMode === 'none' ? t('routeNoneLive') : walk.routeMode === 'noHome' ? t('routeNoHomeLive') : t('routeFullLive')}</Text>
                  <Text style={st.info}>{t('markHint')}</Text>
                </View>
              )}
              {detent !== 'large' && hot && <Text style={[st.warn, { marginBottom: 8 }]} numberOfLines={3}>{t('heatHint')}</Text>}
              {!background && <Text style={[st.warn, { marginBottom: 8 }]}>{t('noBackground')}</Text>}
              <View style={st.ctrlRow}>
                <TouchableOpacity accessibilityRole="button" accessibilityLabel={paused ? t('resume') : t('pause')} testID="gassi-pause"
                  onPress={() => { hapticTap(); void setWalkPaused(!paused); }} style={st.pauseBtn}>
                  <Ionicons name={paused ? 'play' : 'pause'} size={26} color="#00231b" />
                </TouchableOpacity>
                <View style={{ flex: 1 }}>
                  <HoldToConfirmPill label={t('holdToEnd')} onConfirm={() => { void stop(); }} testID="gassi-end" />
                </View>
              </View>
            </View>
          )}
        </GlassDetentSheet>
      </View>
    );
  }

  // ── Darstellung: Rückblick ───────────────────────────────────────────────
  if ((phase === 'end' || phase === 'saving' || phase === 'saved') && finished) {
    const { walk: w, endedAt } = finished;
    const durationS = walkDurationS(w.startedAt, endedAt, w.pausedMs);
    const counts = countMarks(w.marks);
    const preview = routeForStorage(w.points, w.startedAt, w.routeMode, zones);
    const fmtTime = (ms: number) => formatTime(new Date(ms), undefined, locale);
    const extra = { distanceM, durationS };
    const reachedNow = w.dogIds.map(id => ({ id, p: progressFor(id, extra) }))
      .filter(x => x.p.reached && !x.p.before.reached);
    const privacyLine = w.routeMode === 'none' ? t('routeNoneInfo')
      : w.routeMode === 'noHome' && !zones.length ? null
      : preview.homeCut ? t('homeCutInfo') : null;
    return (
      <SafeAreaView style={st.safe} edges={['top', 'bottom']}>
        <View style={st.header}>
          <TouchableOpacity accessibilityRole="button" accessibilityLabel={t('discard')} onPress={discard} style={st.iconBtn} disabled={phase !== 'end'}>
            <Ionicons name="close" size={22} color="#fff" />
          </TouchableOpacity>
          <View style={st.iconBtn} />
        </View>
        <ScrollView contentContainerStyle={st.content} keyboardShouldPersistTaps="handled">
          <Text style={st.endTitle} accessibilityRole="header">{t('endTitle')}</Text>
          <Text style={st.endSub}>{[`${fmtTime(w.startedAt)} – ${fmtTime(endedAt)}`, w.tempC != null ? `${Math.round(w.tempC)} °C` : null].filter(Boolean).join(' · ')}</Text>
          {w.routeMode !== 'none' && (
            <RouteThumb route={preview.route} zones={w.routeMode === 'noHome' ? zones : []} marks={marksForStorage(w.marks, w.routeMode, zones)}
              homeLabel={t('homeZone')} style={{ marginTop: 12 }} />
          )}
          {privacyLine && <Text style={[st.info, { marginTop: 8 }]}>{privacyLine}</Text>}
          {w.routeMode === 'noHome' && !zones.length && (
            <TouchableOpacity accessibilityRole="link" onPress={() => router.push('/home-zone' as never)} style={{ marginTop: 8 }}>
              <Text style={st.info}>{t('noZoneInfo')} <Text style={st.link}>{t('setZone')}</Text></Text>
            </TouchableOpacity>
          )}
          <View style={st.tilesEnd}>
            <View style={st.tileEnd}><Text style={st.lbl}>{t('time')}</Text><Text style={st.endNum}>{formatAmount(durationS / 60, 'min', comma)}</Text></View>
            <View style={st.tileEnd}><Text style={st.lbl}>{t('distance')}</Text><Text style={st.endNum}>{`${formatKm(distanceM, comma)} km`}</Text></View>
            <View style={st.tileEnd}><Text style={st.lbl}>{t('marksLabel')}</Text><Text style={st.endNum}>{`${counts.pee} · ${counts.poo}`}</Text></View>
          </View>
          {w.routePlan ? <PlannedVsActual planned={summaryOf(w.routePlan)} actualM={distanceM} comma={comma} /> : null}
          <View style={st.card}>
            {w.dogIds.map((id, i) => {
              const p = progressFor(id, extra);
              const color = i % 2 ? PEE_BLUE : ACCENT;
              return (
                <View key={id} style={[st.dogRow, i > 0 && { marginTop: 12 }]}>
                  <View style={[st.av, { backgroundColor: color }]}><Text style={st.avText}>{dogName(id).slice(0, 1).toUpperCase()}</Text></View>
                  <View style={{ flex: 1 }}>
                    <Text style={st.dogName}>{dogName(id)} <Text style={{ color }}>{`+${formatAmount(p.add, p.goal.unit === 'none' ? 'min' : p.goal.unit, comma)}`}</Text></Text>
                    {p.goal.unit !== 'none' && <View style={st.bar}><View style={[st.barFill, { width: `${Math.round(p.ratio * 100)}%`, backgroundColor: color }]} /></View>}
                  </View>
                  <Text style={[st.pct, p.reached && { color, fontWeight: '800' }]}>
                    {p.goal.unit === 'none' ? t('noGoal') : p.reached ? t('goalReached') : `${Math.round(p.ratio * 100)} %`}
                  </Text>
                </View>
              );
            })}
          </View>
          {reachedNow.map(({ id, p }) => {
            const streak = currentStreak([...history, { id: w.walkId, startedAt: new Date(w.startedAt).toISOString(), dogIds: w.dogIds, distanceM, durationS }], id, p.goal, endedAt);
            return (
              <View key={id} style={st.moment} accessibilityLiveRegion="polite">
                <Text style={{ fontSize: 28 }}>🏅</Text>
                <View style={{ flex: 1 }}>
                  <Text style={st.dogName}>{t('goalReachedTitle', { name: dogName(id) })}</Text>
                  <Text style={st.info}>{streak > 1 ? t('streakWeeks', { n: streak }) : t('streakFirst')}</Text>
                </View>
              </View>
            );
          })}
          <TextInput style={st.input} placeholder={t('note')} placeholderTextColor="#6f7f7b" value={note} maxLength={500}
            onChangeText={setNote} multiline accessibilityLabel={t('note')} />
          <TouchableOpacity accessibilityRole="button" testID="gassi-save" onPress={() => { void save(); }} disabled={phase !== 'end'}
            style={[st.saveBtn, phase !== 'end' && { opacity: 0.6 }]}>
            {phase === 'end' ? <Text style={st.saveText}>{t('save')}</Text> : <ActivityIndicator color="#00231b" />}
          </TouchableOpacity>
        </ScrollView>
      </SafeAreaView>
    );
  }

  return <SafeAreaView style={st.safe}><View style={st.center}><ActivityIndicator color={ACCENT} /></View></SafeAreaView>;
}

const st = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#000' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  liveRoot: { flex: 1, backgroundColor: '#000' },
  topBar: { position: 'absolute', left: 14, right: 14, flexDirection: 'row', flexWrap: 'wrap', gap: 8, justifyContent: 'space-between' },
  topPill: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: 'rgba(12,16,17,0.78)', borderRadius: 999, paddingHorizontal: 12, paddingVertical: 8, maxWidth: '72%', borderWidth: 1, borderColor: 'rgba(255,255,255,0.16)' },
  topPillText: { color: '#fff', fontSize: 13, fontWeight: '700' },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: ACCENT },
  homePill: { position: 'absolute', alignSelf: 'center', backgroundColor: 'rgba(12,16,17,0.82)', borderRadius: 999, paddingHorizontal: 12, paddingVertical: 7, borderWidth: 1, borderColor: 'rgba(255,255,255,0.2)' },
  homePillText: { color: '#fff', fontSize: 12, fontWeight: '700' },
  smallRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20, paddingBottom: 4 },
  smallVal: { color: '#fff', fontSize: 24, fontWeight: '800', fontVariant: ['tabular-nums'] },
  pauseSmall: { width: 48, height: 48, borderRadius: 24, backgroundColor: ACCENT, alignItems: 'center', justifyContent: 'center' },
  bigRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end' },
  lbl: { color: '#93a5a0', fontSize: 11, fontWeight: '800', letterSpacing: 1.2, textTransform: 'uppercase' },
  bigNum: { color: '#fff', fontSize: 56, fontWeight: '800', fontVariant: ['tabular-nums'], lineHeight: 62 },
  midNum: { color: '#fff', fontSize: 28, fontWeight: '800', fontVariant: ['tabular-nums'] },
  unit: { color: '#a9bbb6', fontSize: 14, fontWeight: '700' },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginVertical: 12 },
  tile: { flexGrow: 1, flexBasis: '45%', backgroundColor: 'rgba(255,255,255,0.07)', borderRadius: 16, padding: 10 },
  tileSub: { color: '#9fb3ad', fontSize: 12, marginTop: 5 },
  bar: { height: 6, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.12)', marginTop: 7, overflow: 'hidden' },
  barFill: { height: 6, borderRadius: 3, backgroundColor: ACCENT },
  markRow: { flexDirection: 'row', gap: 8, marginBottom: 12 },
  markBtn: { flex: 1, minHeight: 48, borderRadius: 24, backgroundColor: 'rgba(255,255,255,0.1)', alignItems: 'center', justifyContent: 'center' },
  markText: { color: '#fff', fontSize: 15, fontWeight: '800' },
  ctrlRow: { flexDirection: 'row', gap: 10, alignItems: 'center' },
  pauseBtn: { width: 64, height: 64, borderRadius: 32, backgroundColor: ACCENT, alignItems: 'center', justifyContent: 'center' },
  warn: { color: '#f5c542', fontSize: 12.5, lineHeight: 17 },
  info: { color: '#9fb3ad', fontSize: 12.5, lineHeight: 17 },
  planTrack: { height: 8, borderRadius: 4, backgroundColor: 'rgba(255,255,255,0.10)', overflow: 'hidden', marginTop: 10 },
  planFill: { height: '100%', borderRadius: 4, backgroundColor: ACCENT },
  planRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 8, marginTop: 5 },
  planText: { color: '#8fa29d', fontSize: 12.5, flexShrink: 1 },
  planLeft: { color: ACCENT, fontSize: 12.5, fontWeight: '800', flexShrink: 1, textAlign: 'right' },
  link: { color: ACCENT, fontWeight: '700' },
  header: { flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 12, paddingTop: 4 },
  iconBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  content: { paddingHorizontal: 18, paddingBottom: 40 },
  endTitle: { color: '#fff', fontSize: 26, fontWeight: '800' },
  endSub: { color: '#8fa29d', fontSize: 13, marginTop: 2 },
  tilesEnd: { flexDirection: 'row', gap: 8, marginVertical: 12 },
  tileEnd: { flex: 1, backgroundColor: '#14191b', borderRadius: 16, padding: 10, borderWidth: 1, borderColor: '#222b2e' },
  endNum: { color: '#fff', fontSize: 20, fontWeight: '800', marginTop: 2, fontVariant: ['tabular-nums'] },
  card: { backgroundColor: '#14191b', borderRadius: 18, padding: 14, borderWidth: 1, borderColor: '#222b2e' },
  dogRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  av: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  avText: { color: '#001a14', fontWeight: '800' },
  dogName: { color: '#fff', fontSize: 15, fontWeight: '800' },
  pct: { color: '#8fa29d', fontSize: 12, minWidth: 62, textAlign: 'right' },
  moment: { flexDirection: 'row', gap: 12, alignItems: 'center', marginTop: 10, padding: 14, borderRadius: 18, backgroundColor: '#123a33', borderWidth: 1, borderColor: '#2a6b5d' },
  input: { marginTop: 10, minHeight: 56, color: '#fff', backgroundColor: '#14191b', borderRadius: 16, borderWidth: 1, borderColor: '#222b2e', padding: 12, fontSize: 14 },
  saveBtn: { marginTop: 16, height: 54, borderRadius: 27, backgroundColor: ACCENT, alignItems: 'center', justifyContent: 'center' },
  saveText: { color: '#00231b', fontSize: 17, fontWeight: '800' },
});
