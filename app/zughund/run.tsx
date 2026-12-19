import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { ActivityIndicator, Alert, BackHandler, ScrollView, StyleSheet, Switch, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useLocalSearchParams, usePreventRemove, useRouter } from 'expo-router';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import * as Location from 'expo-location';
import * as Crypto from 'expo-crypto';
import { C } from '@/constants/colors';
import { useT } from '@/i18n';
import { useSession } from '@/hooks/useSession';
import { useDogs } from '@/hooks/useDogs';
import { speechLanguage } from '@/features/tracking/hooks/useTrackVoiceGuidance';
import { hapticMarker, hapticSuccess, hapticTap } from '@/features/tracking/utils/haptics';
import { syncNow } from '@/features/sync/services/syncEngine';
import { useCapabilities } from '@/hooks/useCapabilities';
import { claimNewbieQuota, quotaBlock } from '@/services/quotaService';
import { handleQuotaBlock } from '@/features/subscription/quotaUx';
import { fetchCurrentWeather } from '@/services/weatherService';
import { localDayKey } from '@/features/dogs/dateInput';
import {
  allowsFree, announceStepKm, asksPads, asksTechnique, BREATH_STATES, companionFor, discLabelKey, freeOtherFor, gearOffered,
  HARNESS_BY_DISCIPLINE, isFree, OTHER_GEAR_BY_DISCIPLINE, checkIssues, compactRoute, dogLoad, DRIVE_STATES, emptyCheck, GAIT_STATES,
  gearLabelKey, heatLevel, heatLimits, keepAllowed, liveMode, MAX_DOGS_PER_RUN, maxSpeedKmh, PAD_STATES, PAW_STATES,
  paceSecPerKm, pauseStats, PULL_DISCIPLINES, routeStats, showsSpeed, SKI_TECHNIQUES, speedKmh, SURFACES_BY_DISCIPLINE,
  ZUGHUND_DATA_VERSION, type DogCheck, type DogMode, type HeatSnapshot, type PullDiscipline, type PullGear, type PullSurface, type SkiTechnique,
  type ZughundData,
} from '@/features/zughund/model';
import {
  adoptStoredRun, beginRun, clearActiveRun, finishRun, getActiveRun, loadStoredRun, pausedMsAt, setPaused, startWatchers,
  subscribeActiveRun, type ActiveRun,
} from '@/features/zughund/recorder';
import { saveLocalZughundRun, setLocalZughundChecks } from '@/features/zughund/localRepository';
import { listZughundRuns, toLoadRuns } from '@/features/zughund/history';
import { addCheckToHealthRecord } from '@/features/zughund/health';
import { useZughundT, type ZughundKey } from '@/features/zughund/i18n';
import { activeFaehrteRecording, alertFaehrteBusy } from '@/features/zughund/recordingLock';
import { askWalkNotificationOnce, weatherPosition } from '@/features/gassi/androidStart';
import { alertGassiBusy, isGassiWalkActive } from '@/features/gassi/lock';
import {
  Chip, formatClock, formatKm, formatOneDecimal, formatPace, HeatBanner, Metric, Segmented, ZughundLocationDisclosure,
} from '@/features/zughund/ui';
import { currentPaceSec, kmMoment, liveLine, type KmMoment } from '@/features/zughund/live';
import type { SheetDetent } from '@/components/ui/sheetDetents';
import { MomentBanner } from '@/components/ui/MomentBanner';
import { ZughundLiveMap } from '@/features/zughund/LiveMap';
import { LiveSheet } from '@/features/zughund/LiveSheet';
import { startLiveStatus, stopLiveStatus, updateLiveStatus, zughundLiveContent } from '@/features/zughund/liveStatus';
import { addWatchActionListener } from '@/modules/anyvo-session-activity';
import { HarnessInfoSheet } from '@/features/zughund/HarnessInfo';
import { MusicButton } from '@/features/zughund/MusicButton';
import { getDuckMusic, setDuckMusic, speakAnnouncement } from '@/features/zughund/music';
import { useVoiceSession } from '@/features/voice/hooks/useVoiceSession';
import { runVoiceStep } from '@/features/voice/services/runVoiceBridge';
import type { FieldVoiceEffect } from '@/features/voice/services/fieldVoiceController';
import { VoiceControlCard, VoiceEndConfirm, VoiceListeningPill, VoiceMicButton } from '@/features/voice/components/FieldVoiceUi';
import { speakVoiceFeedback, statusParts } from '@/features/voice/services/voiceFeedback';
import type { TranslationKey } from '@/i18n';
import { summaryOf, toSnapshot } from '@/features/route-plans/model';
import { takePickedRoutePlan } from '@/features/route-plans/storage';
import { RoutePlanPicker, useRoutePlans } from '@/features/route-plans/RoutePlanPicker';
import { useOwnPace } from '@/features/route-plans/usePace';
import { useLivePlan } from '@/features/route-plans/useLivePlan';
import { useRoutePlansT } from '@/features/route-plans/i18n';

let Speech: typeof import('expo-speech') | null = null;
try { Speech = require('expo-speech'); } catch { Speech = null; }

// Zughund-Lauf: vorbereiten → unterwegs → Hundecheck → speichern.
// Daten: neuer Sitzungstyp 'zughund' (lokal zuerst, dann Sync). Fährten und Mantrails
// werden nie berührt. Der laufende Lauf bleibt bis zum erfolgreichen Speichern auch in
// AsyncStorage (recorder.ts), damit nichts verloren geht.

// 'saved': lokal gespeichert, Wechsel zur Auswertung folgt. Die Wegnavigations-Sperre
// ist dann aus, sonst blockiert sie router.replace und der Knopf dreht endlos.
type Phase = 'setup' | 'live' | 'check' | 'saving' | 'saved';
type HeatState = { status: 'loading' } | { status: 'unknown' } | { status: 'ok'; tempC: number; humidity: number | null };

function useActiveRun(): ActiveRun | null {
  return useSyncExternalStore(subscribeActiveRun, getActiveRun, getActiveRun);
}

export default function ZughundRunScreen() {
  const t = useZughundT();
  const { t: tc, locale } = useT();
  const router = useRouter();
  const params = useLocalSearchParams<{ resume?: string }>();
  const { session } = useSession();
  const uid = session?.user?.id ?? null;
  const { dogs } = useDogs();
  const { isPro } = useCapabilities();
  const comma = locale !== 'en';
  const run = useActiveRun();

  const [phase, setPhase] = useState<Phase>('setup');
  const [discipline, setDiscipline] = useState<PullDiscipline>('canicross');
  const [dogMode, setDogMode] = useState<DogMode>('pull');
  const [harnessInfo, setHarnessInfo] = useState(false);
  const [duckMusic, setDuckMusicState] = useState(true);
  const [pickedDogIds, setDogIds] = useState<string[] | null>(null);
  const [gear, setGear] = useState<PullGear[]>([]);
  const [surfaces, setSurfaces] = useState<PullSurface[]>([]);
  const [technique, setTechnique] = useState<SkiTechnique>('classic');
  const [voice, setVoice] = useState(true);
  // Freiwillig vorher geplante Strecke (Standard: ohne). Nur Anzeige, die Aufnahme bleibt gleich.
  const tp = useRoutePlansT();
  const { plans: routePlans } = useRoutePlans(uid);
  const ownPace = useOwnPace(uid);
  const [planId, setPlanId] = useState<string | null>(null);
  useFocusEffect(useCallback(() => {
    const picked = takePickedRoutePlan('zughund');
    if (picked) setPlanId(picked);
  }, []));
  const selectedPlan = useMemo(() => routePlans.find(p => p.id === planId) ?? null, [routePlans, planId]);
  const [heat, setHeat] = useState<HeatState>({ status: 'loading' });
  const [weekKm, setWeekKm] = useState<Record<string, number>>({});
  const [showDisclosure, setShowDisclosure] = useState(false);
  // Start-Sperre: ein zweiter Tipp während Prüfung/Kontingentbuchung wird ignoriert, sonst
  // bucht ein Doppeltipp zwei Läufe. Die Lauf-ID bleibt bis zum erfolgreichen Start dieselbe,
  // damit auch ein erneuter Versuch (z. B. nach Netzfehler) dieselbe Buchung trifft.
  const [starting, setStarting] = useState(false);
  const startLock = useRef(false);
  const beginLock = useRef(false);
  const pendingSessionId = useRef<string | null>(null);
  const [background, setBackground] = useState(true);
  const [now, setNow] = useState(Date.now());
  const [checks, setChecks] = useState<DogCheck[]>([]);
  const [toHealth, setToHealth] = useState<Record<string, boolean>>({});
  const [finished, setFinished] = useState<ActiveRun | null>(null);
  const [savedId, setSavedId] = useState<string | null>(null);
  const lastSpokenKm = useRef(0);
  const [detent, setDetent] = useState<SheetDetent>('medium');
  const [sheetH, setSheetH] = useState(300);
  const [dismissedKm, setDismissedKm] = useState(0);
  const insets = useSafeAreaInsets();
  // Stabil halten: die Karte zeichnet sonst mit jeder Uhr-Sekunde neu.
  const musicControl = useMemo(() => <MusicButton />, []);
  const mapLabels = useMemo(() => ({
    unavailable: t('mapUnavailable'), to3d: t('map3d'), to2d: t('map2d'), heading: t('mapHeading'), north: t('mapNorth'), recenter: t('mapRecenter'),
  }), [t]);

  useEffect(() => { let alive = true; void getDuckMusic().then(v => { if (alive) setDuckMusicState(v); }); return () => { alive = false; }; }, []);
  const toggleDuck = (v: boolean) => { setDuckMusicState(v); void setDuckMusic(v); };

  // Ein Hund vorausgewählt, wenn es nur einen gibt.
  const dogIds = useMemo(() => pickedDogIds ?? (dogs.length === 1 ? [dogs[0].id] : []), [pickedDogIds, dogs]);

  // Belastung je Hund für die Auswahl (nur Anzeige).
  // Nur an den Hunde-IDs festmachen: useDogs liefert beim Laden jedes Mal ein neues leeres Array.
  const dogKey = dogs.map(d => d.id).join('|');
  useEffect(() => {
    if (!uid) return;
    let alive = true;
    const ids = dogKey ? dogKey.split('|') : [];
    void listZughundRuns(uid).then(list => {
      if (!alive) return;
      const runs = toLoadRuns(list);
      const out: Record<string, number> = {};
      for (const id of ids) out[id] = dogLoad(runs, id, Date.now()).weekKm;
      setWeekKm(out);
    });
    return () => { alive = false; };
  }, [uid, dogKey]);

  // Wetter vor Ort für die Hitzeampel. Ohne Netz oder Standort: Hinweis, nie Blockade.
  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const perm = await Location.getForegroundPermissionsAsync();
        if (perm.status !== 'granted') { if (alive) setHeat({ status: 'unknown' }); return; }
        const pos = await weatherPosition();
        const w = pos ? await fetchCurrentWeather(pos.coords.latitude, pos.coords.longitude) : null;
        if (alive) setHeat(w ? { status: 'ok', tempC: w.temperature, humidity: Number.isFinite(w.humidity) ? w.humidity : null } : { status: 'unknown' });
      } catch { if (alive) setHeat({ status: 'unknown' }); }
    })();
    return () => { alive = false; };
  }, []);

  // Unterbrochenen Lauf fortsetzen oder auswerten.
  useEffect(() => {
    if (params.resume !== 'continue' && params.resume !== 'finish') return;
    let alive = true;
    void (async () => {
      const stored = getActiveRun() ?? await loadStoredRun();
      if (!alive || !stored || stored.userId !== uid) return;
      if (params.resume === 'continue') {
        // Fortsetzen nur ohne parallele Fährte; der gespeicherte Lauf bleibt sonst unverändert liegen.
        const busy = await activeFaehrteRecording();
        if (!alive) return;
        if (busy) { alertFaehrteBusy(busy, router); router.back(); return; }
      }
      await adoptStoredRun(stored);
      if (params.resume === 'continue') {
        lastSpokenKm.current = Math.floor(routeStats(stored.points).distanceM / 1000);
        setDismissedKm(lastSpokenKm.current);
        const r = await startWatchers({ notificationTitle: t('notifTitle'), notificationBody: t('notifBody'), allowBackground: true }).catch(() => ({ background: false }));
        setBackground(r.background);
        setPhase('live');
      } else {
        const done = await finishRun();
        if (done) openCheck(done);
      }
    })();
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params.resume, uid]);

  // Uhr während des Laufs.
  useEffect(() => {
    if (phase !== 'live') return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [phase]);


  usePreventRemove(phase === 'live' || phase === 'saving', useCallback(() => {
    Alert.alert(t('holdToEnd'), t('noBackground'), [{ text: tc('common.ok'), style: 'cancel' }]);
  }, [t, tc]));

  const level = heat.status === 'ok' ? heatLevel(heat.tempC, heat.humidity, discipline) : null;
  const limits = heatLimits(discipline);
  const heatSnapshot = useMemo<HeatSnapshot | null>(
    () => (heat.status === 'ok' ? { tempC: Math.round(heat.tempC * 10) / 10, humidity: heat.humidity, level } : null), [heat, level]);

  const stats = useMemo(() => {
    const r = finished ?? run;
    return r ? { ...routeStats(r.points, pausedMsAt(r, now) / 1000), maxSpeedKmh: maxSpeedKmh(r.points), pauses: pauseStats(r.points) } : null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [run?.points, finished, now]);
  const elapsedS = run ? Math.max(0, (now - run.startedAt - pausedMsAt(run, now)) / 1000) : 0;
  const lastFix = run?.points[run.points.length - 1] ?? null;
  const livePlan = useLivePlan(run?.routePlan, lastFix, stats?.distanceM ?? 0, tp, comma);
  const plannedPath = livePlan?.path ?? null;
  const statsRef = useRef<{ distanceM: number; elapsedS: number }>({ distanceM: 0, elapsedS: 0 });
  useEffect(() => { statsRef.current = { distanceM: stats?.distanceM ?? 0, elapsedS }; });

  // Kilometer-Moment: Vibration, Banner und (falls gewünscht) Ansage mit Vergleich zum km davor.
  useEffect(() => {
    if (phase !== 'live' || !stats) return;
    const km = Math.floor(stats.distanceM / 1000);
    if (km <= lastSpokenKm.current) return;
    lastSpokenKm.current = km;
    // Dogtrekking: nur alle 5 km melden.
    if (!run || km % announceStepKm(run.discipline) !== 0) return;
    if (liveMode(run.discipline) === 'trek') {
      hapticSuccess();
      if (!run.voice || !Speech) return;
      const s = Math.max(0, Math.round((Date.now() - run.startedAt - pausedMsAt(run, Date.now())) / 1000));
      try {
        void speakAnnouncement(Speech.speak, t('voiceTrek', { km, h: Math.floor(s / 3600), min: Math.floor((s % 3600) / 60) }), speechLanguage(locale), duckMusic).catch(() => {});
      } catch { /* Ansage optional */ }
      return;
    }
    const m = kmMoment(stats.splitsS, km);
    if (!m) return;
    if (m.deltaS != null && m.deltaS > 0) hapticMarker(); else hapticSuccess();
    if (!run.voice || !Speech) return;
    const extra = m.best ? t('voiceBest')
      : m.deltaS != null && m.deltaS < 0 ? t('voiceFaster', { s: -m.deltaS })
      : m.deltaS != null && m.deltaS > 0 ? t('voiceSlower', { s: m.deltaS }) : '';
    try {
      void speakAnnouncement(Speech.speak, `${t('voiceKm', { km, min: Math.floor(m.splitS / 60), sec: m.splitS % 60 })} ${extra}`.trim(), speechLanguage(locale), duckMusic).catch(() => {});
    } catch { /* Ansage optional */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, run?.voice, run?.discipline, stats, t, locale, duckMusic]);

  // Werte auf Sperrbildschirm (iOS Live-Aktivität) bzw. in der Benachrichtigung (Android). Nur Anzeige.
  const liveTitle = run ? `${run.pausedAt != null ? `${t('paused')} · ` : ''}${t(discLabelKey(run.discipline, run.dogMode) as ZughundKey)} · ${run.dogIds.map(id => dogs.find(d => d.id === id)?.name ?? '—').join(', ')}` : '';
  const liveSubtitle = run && stats ? liveLine({
    km: formatKm(stats.distanceM, comma), clock: formatClock(elapsedS),
    rate: showsSpeed(run.discipline) ? formatOneDecimal(speedKmh(stats.distanceM, elapsedS), comma) : formatPace(paceSecPerKm(stats.distanceM, elapsedS)),
    rateUnit: showsSpeed(run.discipline) ? 'km/h' : '/km',
  }) : '';
  // Grosse Anzeige (ab nächstem nativen Build): Zahlen getrennt, Balken = aktueller Kilometer.
  const liveRich = run && stats ? zughundLiveContent({
    title: `${t(discLabelKey(run.discipline, run.dogMode) as ZughundKey)} · ${run.dogIds.map(id => dogs.find(d => d.id === id)?.name ?? '—').join(', ')}`,
    distanceM: stats.distanceM, elapsedS, paused: run.pausedAt != null, comma,
    side: showsSpeed(run.discipline) ? `${formatOneDecimal(speedKmh(stats.distanceM, elapsedS), comma)} km/h` : `${formatPace(paceSecPerKm(stats.distanceM, elapsedS))} /km`,
    pausedLabel: t('paused'), kmRunningLabel: n => t('liveKmRunning', { n }),
    watchLabels: { pause: t('pause'), resume: t('resume') },
  }) : null;
  const liveStarted = useRef(false);
  useEffect(() => {
    if (phase !== 'live' || !run) return;
    const text = { title: liveTitle, subtitle: liveSubtitle || `${formatKm(0, comma)} km` };
    const rich = liveRich ? { sessionKey: String(run.startedAt), content: liveRich } : undefined;
    if (!liveStarted.current) { liveStarted.current = true; void startLiveStatus(text, t('liveChannel'), rich); return; }
    void updateLiveStatus(text, t('liveChannel'), false, rich);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- liveRich ändert sich mit denselben Werten wie der Text
  }, [phase, run, liveTitle, liveSubtitle, t, comma]);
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

  // ── Aktionen ──────────────────────────────────────────────────────────────
  const toggleDog = (id: string) => setDogIds(dogIds.includes(id) ? dogIds.filter(x => x !== id) : dogIds.length >= MAX_DOGS_PER_RUN ? dogIds : [...dogIds, id]);
  const toggle = <T extends string>(list: T[], v: T, set: (x: T[]) => void) => set(list.includes(v) ? list.filter(x => x !== v) : [...list, v]);
  // Sportart wechseln: Material und Untergrund behalten, soweit die neue Sportart sie anbietet.
  const pickDiscipline = (d: PullDiscipline) => {
    setDiscipline(d);
    setGear(cur => keepAllowed(cur, gearOffered(d, dogMode)));
    setSurfaces(cur => keepAllowed(cur, SURFACES_BY_DISCIPLINE[d]));
  };

  // Eingespannt ↔ frei mitlaufend: nur behalten, was die neue Art anbietet.
  const pickMode = (m: DogMode) => {
    setDogMode(m);
    setGear(cur => keepAllowed(cur, gearOffered(discipline, m)));
  };
  const free = isFree(discipline, dogMode);

  const begin = useCallback(async (allowBackground: boolean) => {
    if (!uid || beginLock.current) return;
    beginLock.current = true;
    setStarting(true);
    try {
      // Sperre: nie parallel zu einer laufenden Fährte/einem Mantrail aufzeichnen (rein lesend).
      const busy = await activeFaehrteRecording();
      if (busy) { alertFaehrteBusy(busy, router); return; }
      // Ebenso nicht parallel zu einem Spaziergang (Gassi-Modus). Rein lesend.
      if (await isGassiWalkActive()) { alertGassiBusy(router); return; }
      const fg = await Location.requestForegroundPermissionsAsync().catch(() => null);
      if (fg?.status !== 'granted') { Alert.alert(t('permissionDeniedTitle'), t('permissionDenied')); return; }
      if (allowBackground) {
        const bg = await Location.getBackgroundPermissionsAsync().catch(() => null);
        if (bg?.status !== 'granted') await Location.requestBackgroundPermissionsAsync().catch(() => null);
      }
      await askWalkNotificationOnce();
      // NEWBIE-Kontingent 'zughund' (2 Läufe/Monat, Entscheid 2026-12-08). Der Server entscheidet
      // (Active/Verein Plus: kein Verbrauch). Die Lauf-ID ist die Buchung: gleiche ID bucht nie doppelt.
      // Fortsetzen nach Neustart läuft nicht hier durch und bucht nichts.
      const sessionId = pendingSessionId.current ?? Crypto.randomUUID();
      pendingSessionId.current = sessionId;
      if (!isPro) {
        const block = quotaBlock((await claimNewbieQuota('zughund', sessionId)).status);
        if (block) { handleQuotaBlock(block, 'zughund', tc, () => router.push('/premium' as never)); return; }
      }
      await beginRun({
        sessionId, userId: uid, discipline, dogMode: isFree(discipline, dogMode) ? 'free' : 'pull', dogIds, gear, surfaces,
        technique: asksTechnique(discipline) ? technique : null, heat: heatSnapshot, voice, startedAt: Date.now(),
        routePlan: selectedPlan ? toSnapshot(selectedPlan) : null,
      });
      pendingSessionId.current = null;
      lastSpokenKm.current = 0;
      setDismissedKm(0);
      hapticSuccess();
      setNow(Date.now());
      setPhase('live');
      try {
        const r = await startWatchers({ notificationTitle: t('notifTitle'), notificationBody: t('notifBody'), allowBackground });
        setBackground(r.background);
      } catch {
        setBackground(false);
        Alert.alert(t('permissionDeniedTitle'), t('permissionDenied'));
      }
    } finally {
      beginLock.current = false;
      setStarting(false);
    }
  }, [uid, isPro, discipline, dogMode, dogIds, gear, surfaces, technique, heatSnapshot, voice, selectedPlan, t, tc, router]);

  const requestStart = useCallback(async () => {
    if (startLock.current || beginLock.current) return;
    if (!dogIds.length) { Alert.alert(t('pickDog')); return; }
    startLock.current = true;
    setStarting(true);
    try {
      const busy = await activeFaehrteRecording();
      if (busy) { alertFaehrteBusy(busy, router); return; }
      // Ebenso nicht parallel zu einem Spaziergang (Gassi-Modus). Rein lesend.
      if (await isGassiWalkActive()) { alertGassiBusy(router); return; }
      const go = async () => {
        const bg = await Location.getBackgroundPermissionsAsync().catch(() => null);
        if (bg?.status === 'granted') void begin(true);
        else setShowDisclosure(true);
      };
      if (level === 'hot' && heat.status === 'ok') {
        Alert.alert(t('heatConfirmTitle'), t('heatConfirmBody', { temp: Math.round(heat.tempC) }), [
          { text: t('cancel'), style: 'cancel' },
          { text: t('startAnyway'), style: 'destructive', onPress: () => { void go(); } },
        ]);
        return;
      }
      await go();
    } finally {
      startLock.current = false;
      // begin() läuft ggf. weiter und hält den Ladezustand selbst.
      if (!beginLock.current) setStarting(false);
    }
  }, [dogIds.length, level, heat, t, begin, router]);

  function openCheck(done: ActiveRun) {
    setFinished(done);
    setChecks(done.dogIds.map(emptyCheck));
    setToHealth({});
    setNow(Date.now());
    setPhase('check');
  }

  const stop = useCallback(async () => {
    const done = await finishRun();
    if (done) openCheck(done);
    else router.back();
  }, [router]);

  const discard = useCallback(() => {
    Alert.alert(t('discardTitle'), t('discardBody'), [
      { text: t('cancel'), style: 'cancel' },
      { text: t('discard'), style: 'destructive', onPress: () => { void clearActiveRun().then(() => { setPhase('setup'); router.back(); }); } },
    ]);
  }, [t, router]);

  // ── Apple Watch (nächster nativer Build, iOS 18+): Doppeltippen / Uhr-Taste / Steuerelement = Pause bzw. Weiter. ──
  // Dieselbe Funktion wie die Taste (setPaused). Nie Beenden. Nur für den Lauf, zu dem die Taste gehört.
  useEffect(() => {
    if (phase !== 'live') return undefined;
    return addWatchActionListener(event => {
      const r = getActiveRun();
      if (!r || (event.sessionKey && event.sessionKey !== String(r.startedAt))) return;
      // pauseToggle = Steuerelement (Kontrollzentrum / Action-Taste), kennt den Zustand nicht.
      const wantPause = event.action === 'pause' || (event.action === 'pauseToggle' && r.pausedAt == null);
      const wantResume = event.action === 'resume' || (event.action === 'pauseToggle' && r.pausedAt != null);
      if (wantPause && r.pausedAt == null) { hapticTap(); void setPaused(true); }
      else if (wantResume && r.pausedAt != null) { hapticTap(); void setPaused(false); }
    });
  }, [phase]);

  // ── Sprachsteuerung (12.12.2026): «Pause», «Weiter», «Wie weit?», «Stopp» + «Ja». ──
  // Jeder Befehl ruft dieselbe Funktion wie die Taste (setPaused, stop). Nur im Vordergrund;
  // erkannter Text wird nicht gespeichert. «Stopp» beendet nie sofort (Rückfrage).
  const speakFeedback = useCallback((text: string) => {
    speakVoiceFeedback(text, speechLanguage(locale));
  }, [locale]);
  const onVoiceEffect = useCallback((effect: FieldVoiceEffect) => {
    const r = getActiveRun();
    if (!r) return;
    const step = runVoiceStep(effect);
    switch (step.run) {
      case 'pause':
        if (r.pausedAt == null) { hapticTap(); void setPaused(true); }
        speakFeedback(tc(step.speakKey as TranslationKey));
        return;
      case 'resume':
        if (r.pausedAt != null) { hapticTap(); void setPaused(false); }
        speakFeedback(tc(step.speakKey as TranslationKey));
        return;
      case 'status': {
        const p = statusParts(statsRef.current.distanceM, statsRef.current.elapsedS);
        speakFeedback(tc('voiceField.statusRun', { km: comma ? p.km.replace('.', ',') : p.km, min: p.min }));
        return;
      }
      case 'ask_end': setAskingEndRef.current(true); hapticMarker(); speakFeedback(tc(step.speakKey as TranslationKey)); return;
      case 'end_cancelled': setAskingEndRef.current(false); speakFeedback(tc(step.speakKey as TranslationKey)); return;
      case 'finish': setAskingEndRef.current(false); hapticSuccess(); void stop(); return;
      default: return;
    }
  }, [speakFeedback, tc, comma, stop]);
  const voiceSession = useVoiceSession('run', phase === 'live', onVoiceEffect);
  const setAskingEndRef = useRef(voiceSession.setAskingEnd);
  useEffect(() => { setAskingEndRef.current = voiceSession.setAskingEnd; });
  const { toggle: toggleVoice, listening: voiceListening, available: voiceAvailable } = voiceSession;
  // Bildschirm wach halten, wenn kein Hintergrund-Standort läuft oder die Sprachsteuerung zuhört
  // (bei gesperrtem Bildschirm hört sie nicht zu).
  useEffect(() => {
    if (phase !== 'live' || (background && !voiceListening)) return;
    void activateKeepAwakeAsync('zughund').catch(() => {});
    return () => { deactivateKeepAwake('zughund'); };
  }, [phase, background, voiceListening]);
  // Stabil halten (Karte zeichnet sonst jede Sekunde neu): Musik + Mikrofon in der Knopfspalte.
  const mapControls = useMemo(() => (
    <View style={{ gap: 10 }}>
      {musicControl}
      {voiceAvailable ? <VoiceMicButton listening={voiceListening} onPress={() => { hapticTap(); toggleVoice(); }} /> : null}
    </View>
  ), [musicControl, voiceAvailable, voiceListening, toggleVoice]);
  useEffect(() => {
    if (voiceSession.status === 'denied') Alert.alert(tc('voiceField.denied'));
    else if (voiceSession.status === 'error' && voiceSession.wanted) Alert.alert(tc('voiceField.failed'));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- nur beim Wechsel des Status melden
  }, [voiceSession.status]);

  const dogName = useCallback((id: string) => dogs.find(d => d.id === id)?.name ?? '—', [dogs]);

  const save = useCallback(async (force = false) => {
    const r = finished;
    if (!r || !uid) return;
    const st = routeStats(r.points, r.pausedMs / 1000);
    if (!force && st.distanceM < 50) {
      // Nur auf ausdrücklichen Tipp verworfen; «Trotzdem speichern» bleibt möglich.
      Alert.alert(t('tooShortTitle'), t('tooShortDiscardBody'), [
        { text: t('cancel'), style: 'cancel' },
        { text: t('saveAnyway'), onPress: () => { void save(true); } },
        { text: t('discard'), style: 'destructive', onPress: () => { void clearActiveRun().then(() => { setPhase('setup'); router.back(); }); } },
      ]);
      return;
    }
    setPhase('saving');
    const endedMs = r.points.length ? r.points[r.points.length - 1].t : Date.now();
    const data: ZughundData = {
      version: ZUGHUND_DATA_VERSION, discipline: r.discipline, dogIds: r.dogIds, gear: r.gear, surfaces: r.surfaces, heat: r.heat,
      distanceM: st.distanceM, durationS: st.durationS, movingS: st.movingS, elevationGainM: st.elevationGainM, splitsS: st.splitsS,
      route: compactRoute(r.points), checks: asksPads(r.discipline) ? checks : checks.map(c => ({ ...c, pads: null })),
      technique: asksTechnique(r.discipline) ? r.technique ?? null : null,
      maxSpeedKmh: maxSpeedKmh(r.points),
      dogMode: isFree(r.discipline, r.dogMode) ? 'free' : 'pull',
      ...(() => { const p = pauseStats(r.points); return { pauseCount: p.count, pauseS: p.totalS }; })(),
      // Nur Name und Länge der geplanten Strecke, nie ihre Punkte (bleiben auf dem Gerät).
      ...(r.routePlan ? { plannedRoute: summaryOf(r.routePlan) } : {}),
    };
    let localId: string;
    try {
      localId = await saveLocalZughundRun({
        localId: r.sessionId, userId: uid, title: t(discLabelKey(r.discipline, r.dogMode) as ZughundKey),
        startedAt: new Date(r.startedAt).toISOString(), endedAt: new Date(endedMs).toISOString(), data,
      });
    } catch {
      setPhase('check');
      Alert.alert(t('saveFailed'));
      return;
    }
    // Gespeichert: erst jetzt den Zwischenspeicher der Aufnahme löschen.
    await clearActiveRun();

    // Gesundheitsakte nur auf Wunsch; ein Fehlschlag verliert nichts (Nachholen in der Auswertung).
    const day = localDayKey(new Date(r.startedAt).toISOString()) ?? new Date(r.startedAt).toISOString().slice(0, 10);
    const disc = t(discLabelKey(r.discipline, r.dogMode) as ZughundKey);
    const note = t('issueNote', { disc, date: new Date(r.startedAt).toLocaleDateString(), km: formatKm(st.distanceM, comma) });
    let failed = false;
    const next = [...checks];
    for (let i = 0; i < next.length; i++) {
      const c = next[i];
      if (!checkIssues(c).length || toHealth[c.dogId] === false) continue;
      const id = await addCheckToHealthRecord(c, { title: issue => t(`issue.${issue}` as ZughundKey, { disc }), note }, day);
      if (id) next[i] = { ...c, healthConditionId: id }; else failed = true;
    }
    if (next.some((c, i) => c !== checks[i])) await setLocalZughundChecks(localId, next).catch(() => false);
    void syncNow().catch(() => {});
    hapticSuccess();
    if (failed) Alert.alert(t('healthFailed'));
    // Erst nach dem Rendern ohne Sperre navigieren (siehe Effekt unten).
    setSavedId(localId);
    setPhase('saved');
  }, [finished, uid, checks, toHealth, t, comma, router]);

  useEffect(() => {
    if (phase === 'saved' && savedId) router.replace(`/zughund/${savedId}` as never);
  }, [phase, savedId, router]);

  // ── Darstellung ───────────────────────────────────────────────────────────
  if (phase === 'live' && run) {
    const paused = run.pausedAt != null;
    const mode = liveMode(run.discipline);
    const speedMode = mode !== 'pace';
    const dist = stats?.distanceM ?? 0;
    const nowPace = currentPaceSec(run.points);
    const rate = speedMode ? formatOneDecimal(nowPace ? 3600 / nowPace : null, comma) : formatPace(nowPace);
    const avgRate = speedMode ? formatOneDecimal(speedKmh(dist, elapsedS), comma) : formatPace(paceSecPerKm(dist, elapsedS));
    const climb = stats?.elevationGainM != null ? `+${stats.elevationGainM}` : '–';
    const pauses = stats?.pauses ?? { count: 0, totalS: 0 };
    const pauseText = t('pausesValue', { n: pauses.count, min: Math.round(pauses.totalS / 60) });
    const climbTile = { label: t('liveClimb'), value: climb, unit: 'm' };
    const tiles = mode === 'trek'
      ? [climbTile, { label: t('pauses'), value: pauseText, unit: '' }, { label: t('liveAvgSpeed'), value: avgRate, unit: 'km/h' }]
      : mode === 'speed'
        ? [{ label: t('liveSpeed'), value: rate, unit: 'km/h' }, { label: t('liveMaxSpeed'), value: formatOneDecimal(stats?.maxSpeedKmh ?? null, comma), unit: 'km/h' }, climbTile]
        : [{ label: t('livePace'), value: rate, unit: '/km' }, { label: t('liveAvgPace'), value: avgRate, unit: '/km' }, climbTile];
    const splits = stats?.splitsS ?? [];
    const fastest = splits.length ? Math.min(...splits) : 0;
    const splitRows = splits.map((sp, i) => ({ km: i + 1, text: formatPace(sp), share: fastest > 0 ? Math.max(0.15, fastest / sp) : 0, best: splits.length > 1 && sp === fastest }));
    const heatInfo = run.heat?.tempC != null ? t('heatAtStart', { temp: Math.round(run.heat.tempC) }) : null;
    const dogsLine = run.dogIds.map(dogName).join(', ');
    // Banner für den zuletzt vollendeten Kilometer, bis es sich ausblendet.
    const doneKm = Math.floor(dist / 1000);
    const step = announceStepKm(run.discipline);
    const moment: KmMoment | null = doneKm > dismissedKm && doneKm % step === 0 ? kmMoment(splits, doneKm) : null;
    const momentDetail = moment
      ? moment.best ? t('kmBest')
        : moment.deltaS == null ? null
        : moment.deltaS < 0 ? t('kmFaster', { s: -moment.deltaS, prev: moment.km - 1 })
        : moment.deltaS > 0 ? t('kmSlower', { s: moment.deltaS, prev: moment.km - 1 })
        : t('kmSame', { prev: moment.km - 1 })
      : null;
    return (
      <View style={st.liveRoot}>
        <StatusBar style="light" />
        <ZughundLiveMap points={run.points} topInset={insets.top + 52} bottomInset={sheetH + 8} labels={mapLabels} paused={paused}
          extraControl={mapControls} plannedPath={plannedPath} />
        <View style={[st.topBar, { top: insets.top + 8 }]} pointerEvents="none">
          <View style={st.topPill}>
            <View style={[st.dot, paused && { backgroundColor: C.warning }]} />
            <Text style={st.topPillText} numberOfLines={1}>{`${t(discLabelKey(run.discipline, run.dogMode) as ZughundKey)} · ${dogsLine}`}</Text>
          </View>
          <View style={st.topPill}>
            <Text style={st.topPillText}>{run.lastAccuracy != null ? t('gpsAccuracy', { m: run.lastAccuracy }) : t('gpsWaiting')}</Text>
          </View>
          {voiceSession.status === 'listening' ? <VoiceListeningPill offline={voiceSession.offline} /> : null}
        </View>
        <VoiceEndConfirm visible={voiceSession.askingEnd} title={tc('voiceEnd.title.run')}
          onConfirm={() => { voiceSession.closeEndAsk(); hapticSuccess(); void stop(); }}
          onCancel={voiceSession.closeEndAsk} />
        {moment && (
          <MomentBanner key={moment.km} testID="zughund-km-banner" top={insets.top + 6} title={mode === 'trek' ? t('kmBannerTrek', { km: moment.km, time: formatClock(elapsedS) }) : t('kmBannerTitle', { km: moment.km, split: `${formatPace(moment.splitS)} /km` })}
            detail={mode === 'trek' ? null : momentDetail} onDone={() => setDismissedKm(doneKm)} />
        )}
        <LiveSheet
          detent={detent} onDetent={setDetent} bottomInset={insets.bottom} onHeight={setSheetH}
          values={{
            km: formatKm(dist, comma), clock: formatClock(elapsedS),
            rate: mode === 'trek' ? climb : rate, rateLabel: mode === 'trek' ? t('liveClimb') : speedMode ? t('liveSpeed') : t('livePace'),
            tiles,
          }}
          labels={{
            distance: t('liveDistance'), time: t('time'), pause: t('pause'), resume: t('resume'), paused: t('paused'),
            holdToEnd: t('holdToEndLong'), more: t('sheetMore'), less: t('sheetLess'), splits: t('splits'), bands: t('paceBands'), kmRunning: t('kmRunning'),
          }}
          splits={splitRows} nextKm={splits.length + 1}
          info={[dogsLine, heatInfo].filter(Boolean).join(' · ') || null}
          plan={livePlan ? { share: livePlan.share, planText: livePlan.planText, leftText: livePlan.leftText } : null}
          warning={background ? null : t('noBackground')}
          paused={paused}
          onTogglePause={() => { hapticTap(); void setPaused(!paused); }}
          onEnd={() => { void stop(); }}
        />
      </View>
    );
  }

  if ((phase === 'check' || phase === 'saving' || phase === 'saved') && finished) {
    return (
      <SafeAreaView style={st.safe} edges={['top', 'bottom']}>
        <View style={st.header}>
          <TouchableOpacity accessibilityRole="button" accessibilityLabel={t('discard')} onPress={discard} style={st.iconBtn} disabled={phase === 'saving' || phase === 'saved'}>
            <Ionicons name="close" size={22} color={C.white} />
          </TouchableOpacity>
          <Text style={st.title}>{`${t(discLabelKey(finished.discipline, finished.dogMode) as ZughundKey)} · ${formatKm(stats?.distanceM ?? 0, comma)} km`}</Text>
          <View style={st.iconBtn} />
        </View>
        <ScrollView contentContainerStyle={st.content} keyboardShouldPersistTaps="handled">
          <View style={st.row3}>
            <Metric label={t('time')} value={formatClock(stats?.durationS ?? 0)} />
            <Metric label={showsSpeed(finished.discipline) ? t('avgSpeed') : t('avgPace')}
              value={showsSpeed(finished.discipline) ? formatOneDecimal(speedKmh(stats?.distanceM ?? 0, stats?.durationS ?? 0), comma) : formatPace(paceSecPerKm(stats?.distanceM ?? 0, stats?.durationS ?? 0))} />
            <Metric label={t('elevation')} value={stats?.elevationGainM != null ? `+${stats.elevationGainM}` : '–'} />
          </View>
          {checks.map((c, i) => {
            const set = (patch: Partial<DogCheck>) => setChecks(cur => cur.map((x, j) => (j === i ? { ...x, ...patch } : x)));
            const issues = checkIssues(c);
            const disc = t(discLabelKey(finished.discipline, finished.dogMode) as ZughundKey);
            return (
              <View key={c.dogId} style={st.card} testID={`zughund-check-${c.dogId}`}>
                <Text style={st.cardTitle}>{t('checkTitle', { name: dogName(c.dogId) })}</Text>
                <Text style={st.meta}>{t('checkSub')}</Text>
                <Segmented label={t('paws')} value={c.paws} onChange={v => set({ paws: v })}
                  options={PAW_STATES.map(v => ({ value: v, label: t(`paws.${v}` as ZughundKey) }))} tone={v => (v === 'ok' ? 'ok' : 'warn')} />
                {asksPads(finished.discipline) && (
                  <Segmented label={t('pads')} value={c.pads} onChange={v => set({ pads: v })}
                    options={PAD_STATES.map(v => ({ value: v, label: t(`pads.${v}` as ZughundKey) }))} tone={v => (v === 'ok' ? 'ok' : 'warn')} />
                )}
                <Segmented label={t('breath')} value={c.breath} onChange={v => set({ breath: v })}
                  options={BREATH_STATES.map(v => ({ value: v, label: t(`breath.${v}` as ZughundKey) }))} tone={v => (v === 'recovered' ? 'ok' : 'warn')} />
                <Segmented label={t('gait')} value={c.gait} onChange={v => set({ gait: v })}
                  options={GAIT_STATES.map(v => ({ value: v, label: t(`gait.${v}` as ZughundKey) }))} tone={v => (v === 'normal' ? 'ok' : 'warn')} />
                <Segmented label={t('drive')} value={c.drive} onChange={v => set({ drive: v })}
                  options={DRIVE_STATES.map(v => ({ value: v, label: t(`drive.${v}` as ZughundKey) }))} tone={() => 'neutral'} />
                <TextInput style={st.input} placeholder={t('checkNote')} placeholderTextColor={C.textPlaceholder}
                  value={c.note ?? ''} onChangeText={v => set({ note: v.slice(0, 500) || null })} multiline accessibilityLabel={t('checkNote')} />
                {issues.length > 0 && (
                  <View style={st.healthBox}>
                    <View style={st.healthRow}>
                      <Text style={st.healthLabel}>{t('healthToggle')}</Text>
                      <Switch value={toHealth[c.dogId] !== false} onValueChange={v => setToHealth(cur => ({ ...cur, [c.dogId]: v }))} accessibilityLabel={t('healthToggle')} />
                    </View>
                    {toHealth[c.dogId] !== false && (
                      <Text style={st.healthHint}>{t('healthHint', { title: issues.map(x => t(`issue.${x}` as ZughundKey, { disc })).join(' · '), name: dogName(c.dogId) })}</Text>
                    )}
                  </View>
                )}
              </View>
            );
          })}
        </ScrollView>
        <View style={st.footer}>
          <TouchableOpacity testID="zughund-save" accessibilityRole="button" style={[st.primary, (phase === 'saving' || phase === 'saved') && { opacity: 0.6 }]} disabled={phase === 'saving' || phase === 'saved'} onPress={() => { void save(); }}>
            {phase === 'saving' || phase === 'saved' ? <ActivityIndicator color={C.accentText} /> : <Text style={st.primaryText}>{t('save')}</Text>}
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  // setup
  const heatTitle = heat.status === 'loading' ? t('heatLoading') : heat.status === 'unknown' || !level ? t('heatUnknown') : t(`heat.${level}` as ZughundKey);
  return (
    <SafeAreaView style={st.safe} edges={['top', 'bottom']}>
      <View style={st.header}>
        <TouchableOpacity accessibilityRole="button" accessibilityLabel={t('back')} onPress={() => router.back()} style={st.iconBtn}>
          <Ionicons name="chevron-back" size={22} color={C.white} />
        </TouchableOpacity>
        <View style={{ flex: 1, alignItems: 'center' }}>
          <Text style={st.title}>{t('startRun')}</Text>
          <Text style={st.sub}>{t('prepareSub')}</Text>
        </View>
        <View style={st.iconBtn} />
      </View>
      <ScrollView contentContainerStyle={st.content}>
        <HeatBanner level={level} title={heatTitle}
          detail={heat.status === 'ok' ? t('heatDetail', { temp: Math.round(heat.tempC), hum: heat.humidity != null ? Math.round(heat.humidity) : '–' }) : null}
          hint={t('heatHint', { good: limits.goodBelowC, hot: limits.hotFromC })} />
        <VoiceControlCard mode="run" value={voiceSession.wanted} onChange={voiceSession.setWanted} offline={voiceSession.offline}
          available={voiceSession.available} testID="zughund-voice-card" />

        <Text style={st.label}>{t('discipline')}</Text>
        <View style={st.chips}>
          {PULL_DISCIPLINES.map(d => <Chip key={d} testID={`zughund-disc-${d}`} label={t(`disc.${d}` as ZughundKey)} active={discipline === d} onPress={() => pickDiscipline(d)} />)}
        </View>

        <Text style={st.label}>{t('dogs')}</Text>
        <View style={st.card}>
          {dogs.map(d => {
            const on = dogIds.includes(d.id);
            return (
              <TouchableOpacity key={d.id} accessibilityRole="checkbox" accessibilityState={{ checked: on }} style={st.dogRow} onPress={() => toggleDog(d.id)}>
                <View style={{ flex: 1 }}>
                  <Text style={st.dogName}>{d.name}</Text>
                  <Text style={st.meta}>{t('weekKm', { km: formatOneDecimal(weekKm[d.id] ?? 0, comma) })}</Text>
                </View>
                <Ionicons name={on ? 'checkbox' : 'square-outline'} size={24} color={on ? C.accent : C.muted} />
              </TouchableOpacity>
            );
          })}
        </View>

        <RoutePlanPicker plans={routePlans} selectedId={selectedPlan?.id ?? null} onSelect={setPlanId} t={tp} comma={comma}
          paceSecPerKm={ownPace?.paceSecPerKm ?? null}
          onNew={() => router.push('/strecken?new=1&pick=zughund' as never)}
          onAll={() => router.push('/strecken?pick=zughund' as never)}
          onEdit={id => router.push(`/strecken?edit=${encodeURIComponent(id)}&pick=zughund` as never)}
          linkedHint={tp('linkedHintZughund')} />

        {asksTechnique(discipline) && (
          <View style={{ marginTop: 16 }} testID="zughund-technique">
            <Segmented label={t('technique')} value={technique} onChange={v => { if (v) setTechnique(v); }}
              options={SKI_TECHNIQUES.map(v => ({ value: v, label: t(`technique.${v}` as ZughundKey) }))} tone={() => 'ok'} />
          </View>
        )}

        {allowsFree(discipline) && (
          <View style={{ marginTop: 16 }} testID="zughund-dog-mode">
            <Segmented label={t('dogModeTitle')} value={dogMode} onChange={v => { if (v) pickMode(v); }}
              options={[{ value: 'pull' as const, label: t('dogModePull') }, { value: 'free' as const, label: t('dogModeFree') }]} tone={() => 'ok'} />
          </View>
        )}

        {free ? (
          <>
            <Text style={st.label}>{t('companionTitle')}</Text>
            <View style={st.chips}>
              {companionFor(discipline).map(g => (
                <Chip key={g} testID={`zughund-gear-${g}`} label={t(gearLabelKey(g, discipline) as ZughundKey)} active={gear.includes(g)} onPress={() => toggle(gear, g, setGear)} />
              ))}
            </View>
            <View style={st.note} testID="zughund-leash-note"><Text style={st.noteText}>{t('leashNote')}</Text></View>
          </>
        ) : (
          <>
            <View style={st.labelRow}>
              <Text style={[st.label, { marginTop: 0, marginBottom: 0 }]}>{t('harnessTitle')}</Text>
              {HARNESS_BY_DISCIPLINE[discipline].includes('xback') && (
                <TouchableOpacity testID="zughund-harness-info-open" accessibilityRole="button" accessibilityLabel={t('harnessInfoA11y')}
                  onPress={() => setHarnessInfo(true)} hitSlop={12} style={st.infoBtn}>
                  <Ionicons name="information-circle-outline" size={20} color={C.accent} />
                </TouchableOpacity>
              )}
            </View>
            <View style={st.chips}>
              {HARNESS_BY_DISCIPLINE[discipline].map(g => (
                <Chip key={g} testID={`zughund-gear-${g}`} label={t(gearLabelKey(g, discipline) as ZughundKey)} active={gear.includes(g)} onPress={() => toggle(gear, g, setGear)} />
              ))}
            </View>
          </>
        )}
        <Text style={st.label}>{t('gearTitle')}</Text>
        <View style={st.chips}>
          {(free ? freeOtherFor(discipline) : OTHER_GEAR_BY_DISCIPLINE[discipline]).map(g => (
            <Chip key={g} testID={`zughund-gear-${g}`} label={t(gearLabelKey(g, discipline) as ZughundKey)} active={gear.includes(g)} onPress={() => toggle(gear, g, setGear)} />
          ))}
        </View>
        <Text style={st.label}>{t('surfaceTitle')}</Text>
        <View style={st.chips}>
          {SURFACES_BY_DISCIPLINE[discipline].map(x => (
            <Chip key={x} testID={`zughund-surface-${x}`} label={t(`surface.${x}` as ZughundKey)} active={surfaces.includes(x)} onPress={() => toggle(surfaces, x, setSurfaces)} />
          ))}
        </View>

        {Speech ? (
          <View style={st.toggleRow}>
            <Text style={st.toggleLabel}>{t('voice')}</Text>
            <Switch value={voice} onValueChange={setVoice} accessibilityLabel={t('voice')} />
          </View>
        ) : null}
        {Speech && voice ? (
          <View style={st.toggleRow}>
            <Text style={st.toggleLabel}>{t('duckMusic')}</Text>
            <Switch testID="zughund-duck-music" value={duckMusic} onValueChange={toggleDuck} accessibilityLabel={t('duckMusic')} />
          </View>
        ) : null}
      </ScrollView>
      <View style={st.footer}>
        <TouchableOpacity testID="zughund-start" accessibilityRole="button" accessibilityState={{ busy: starting, disabled: starting }} disabled={starting}
          style={[st.primary, (!dogIds.length || starting) && { opacity: 0.5 }]} onPress={() => { void requestStart(); }}>
          {starting ? <ActivityIndicator size="small" color={C.accentText} /> : <Ionicons name="play" size={18} color={C.accentText} />}
          <Text style={st.primaryText}>{t('startRun')}</Text>
        </TouchableOpacity>
      </View>
      <HarnessInfoSheet visible={harnessInfo} onClose={() => setHarnessInfo(false)} />
      <ZughundLocationDisclosure visible={showDisclosure} title={t('disclosureTitle')} body={t('disclosureBody')} notNow={t('notNow')} cont={t('continue')}
        onCancel={() => { setShowDisclosure(false); void begin(false); }}
        onContinue={() => { setShowDisclosure(false); void begin(true); }} />
    </SafeAreaView>
  );
}

const st = StyleSheet.create({
  safe: { flex: 1, backgroundColor: C.bg },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingVertical: 6 },
  iconBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  title: { color: C.white, fontSize: 17, fontWeight: '800', flex: 1, textAlign: 'center' },
  sub: { color: C.textMuted, fontSize: 12 },
  content: { paddingHorizontal: 18, paddingBottom: 120, gap: 4 },
  label: { color: C.muted, fontSize: 12, fontWeight: '700', marginTop: 20, marginBottom: 8, textTransform: 'uppercase', letterSpacing: 1 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  card: { backgroundColor: C.card, borderRadius: 18, borderWidth: 1, borderColor: C.border, padding: 14, marginTop: 12 },
  cardTitle: { color: C.white, fontSize: 17, fontWeight: '800' },
  dogRow: { flexDirection: 'row', alignItems: 'center', minHeight: 52, gap: 10 },
  dogName: { color: C.white, fontSize: 15, fontWeight: '700' },
  meta: { color: C.textMuted, fontSize: 12, marginTop: 2 },
  labelRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 20, marginBottom: 8 },
  infoBtn: { width: 28, height: 28, alignItems: 'center', justifyContent: 'center' },
  note: { marginTop: 10, borderRadius: 12, borderWidth: 1, borderColor: '#23413a', backgroundColor: '#121a18', padding: 11 },
  noteText: { color: '#cfe0db', fontSize: 12.5, lineHeight: 18 },
  toggleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 20, minHeight: 44 },
  toggleLabel: { color: C.white, fontSize: 15, fontWeight: '600' },
  footer: { position: 'absolute', left: 0, right: 0, bottom: 0, padding: 16, paddingBottom: 28, backgroundColor: C.bg },
  primary: { minHeight: 56, borderRadius: 16, backgroundColor: C.accent, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 8 },
  primaryText: { color: C.accentText, fontSize: 16, fontWeight: '900' },
  liveRoot: { flex: 1, backgroundColor: '#0b1214' },
  topBar: { position: 'absolute', left: 14, right: 72, flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
  topPill: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: 'rgba(12,16,17,0.78)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.14)', borderRadius: 999, paddingHorizontal: 12, paddingVertical: 8, maxWidth: '100%' },
  topPillText: { color: '#fff', fontSize: 12.5, fontWeight: '700', flexShrink: 1 },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: '#00FFCC' },
  row3: { flexDirection: 'row', gap: 8, marginTop: 6 },
  input: { minHeight: 44, borderRadius: 12, borderWidth: 1, borderColor: C.border, backgroundColor: C.input, color: C.white, paddingHorizontal: 12, paddingVertical: 10, marginTop: 14, fontSize: 14 },
  healthBox: { marginTop: 14, borderRadius: 12, borderWidth: 1, borderColor: `${C.warning}55`, backgroundColor: C.warningDim, padding: 12 },
  healthRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  healthLabel: { color: C.white, fontSize: 14, fontWeight: '700', flex: 1 },
  healthHint: { color: '#ffd98a', fontSize: 12, lineHeight: 17, marginTop: 6 },
});
