import { isScoredObject, isTrainingJoker, objectNumbers } from '@/features/tracking/utils/objectMarkers';
import { countLaidCorners, projectAngleMarkers, specialAngleBadge } from '@/features/tracking/utils/specialAngleGeometry';
import { ANGLE_LABEL, ANGLE_SHORT } from '@/features/tracking/utils/angleClassify';
import { cornerGlowRange, nextSearchEvents, nextEventArcM, type SearchEvent } from '@/features/tracking/utils/searchMapView';
import { useDistractionOverlays } from '@/features/tracking-distractions/useDistractions';
import { useSession } from '@/hooks/useSession';
import { liveSidePanel } from '@/hooks/useWideLayout';
import { onTrainingSaved } from '@/lib/reviewPrompt';
import { useTransferRunScope } from '@/features/tracking-transfer/useRunScope';
import type { TransferRunIdentity } from '@/features/tracking-transfer/runScope';
import { mapBottomOverlayLayout } from '@/features/tracking/utils/mapScaleBar';
import { readContinuityPoint } from '@/features/tracking/utils/trackContinuity';
import { useDogTrackColor } from '@/features/tracking/hooks/useDogTrackColor';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Animated, Pressable, ScrollView, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, usePreventRemove, useRouter } from 'expo-router';
import { useKeepAwake } from 'expo-keep-awake';
import { FT } from '@/constants/colors';
import { useT, type TranslationKey } from '@/i18n';
import { HelpButton } from '@/components/help/HelpButton';
import { FirstTrackGuideCard, useFirstTrackGuide } from '@/components/help/FirstTrackGuide';
import { FIRST_SEARCH_GUIDE } from '@/features/help/helpRegistry';
import { TrackingMap, type MapMarker } from '@/features/tracking/components/TrackingMap';
import { TrackSketch } from '@/features/tracking/components/TrackSketch';
import { fmtClock } from '@/features/tracking/components/LiveChrome';
import { useSearchRecorder, type Level } from '@/features/tracking/hooks/useSearchRecorder';
import { getGpsQuality } from '@/features/tracking/utils/gpsFilter';
import { useTrackVoiceGuidance, say, speechLanguage, type GuidanceAngle } from '@/features/tracking/hooks/useTrackVoiceGuidance';
import { requestVoice, resetVoiceEvents, voiceDiagnostics } from '@/features/tracking/utils/voiceEvents';
import { useTrackVoiceAudioSession } from '@/features/tracking/utils/trackVoiceAudioSession';
import i18n from '@/i18n/config';
import { useFieldVoiceControl } from '@/features/voice/hooks/useFieldVoiceControl';
import { useVoiceControlPreference } from '@/features/voice/hooks/useVoiceControlPreference';
import { searchVoiceStep } from '@/features/voice/services/searchVoiceBridge';
import type { FieldVoiceEffect } from '@/features/voice/services/fieldVoiceController';
import { VoiceControlCard, VoiceEndConfirm } from '@/features/voice/components/FieldVoiceUi';
import { offTrackTransitionFeedback, offTrackBanner } from '@/features/tracking/utils/offTrackFeedback';
import type { OffTrackState } from '@/features/tracking/utils/offTrack';
import { useTrackHapticGuidance, type GuidanceObject } from '@/features/tracking/hooks/useTrackHapticGuidance';
import { useTrackEndGuidance } from '@/features/tracking/hooks/useTrackEndGuidance';
import { advanceEndFixHistory, INITIAL_END_FIX_HISTORY } from '@/features/tracking/utils/endFixConfirmation';
import { buildSearchDiagnostics, saveQaSearchCapture } from '@/features/tracking/utils/qaSearchCapture';
import { toSupportCapture } from '@/features/tracking/utils/supportDiagnostics';
import { isQaDiagnosticsEnabled } from '@/features/tracking/utils/qaDiagnosticsMode';
import { cornerDisplayLine, cornerPointsFromMarkers } from '@/features/tracking/utils/cornerDisplayLine';
import { DEFAULT_HANDLER_DISTANCE_M, HANDLER_DISTANCES_M, isHandlerDistance, haversineM, buildArc, dogRangeLine, laidLineParts, type SearchHandlerDistanceM } from '@/features/tracking/utils/searchGeometry';
import { endRadiusM, trackEndBlocker } from '@/features/tracking/utils/guidanceEngine';
import { boundedPush, TRACKING_UX_QA_LIMITS } from '@/features/tracking/utils/trackingUxDiagnostics';
import type { QaApproachFixDiagnostics, QaEndConfirmationDiagnostics, QaEndEligibilitySample, QaStartApproachDiagnostics } from '@/features/tracking/utils/qaSearchCapture';
import { hapticSuccess, hapticTap, hapticMarker } from '@/features/tracking/utils/haptics';
import { useTrackingStore, type TrackPointSample } from '@/features/tracking/store/trackingStore';
import { dogLeadSetting, nextHandlerDistance } from '@/features/tracking/store/dogLeadSetting';
import { useDogTrackSettings } from '@/features/tracking/hooks/useDogTrackSettings';
import { dogTrackSettingsStore, hapticsEnabled, runIndication, voiceEnabled } from '@/features/tracking/dogTrackSettings';
import { cancelLayReminder } from '@/features/tracking/native/liegezeitReminder';
import { useActiveFaehrten } from '@/features/tracking/store/activeFaehrten';
import { useStartPointApproach } from '@/features/tracking/hooks/useStartPointApproach';
import { useLastKnownApproach } from '@/features/tracking/hooks/useLastKnownApproach';
import { precisionLocationClient } from '@/features/tracking/native/precisionLocationClient';
import {
  DEFAULT_APPROACH_CONFIG, nextStartZonePhase, type StartMode,
} from '@/features/tracking/engine/startApproach';
import { loadPending, type PendingTrack } from '@/features/tracking/store/trackPersist';
import { buildSearchEventArcs, type CanonicalArc } from '@/features/tracking/utils/canonicalArc';
import { nextObjectDistance, searchDistanceReadout } from '@/features/tracking/utils/distanceScale';
import { searchObjectKey, type SearchRunState } from '@/features/tracking/store/searchRunState';

import { decideRecovery, dedupeSearchPoints, pathDistanceM, resolveSearchStartedAt } from '@/features/tracking/store/searchRecovery';
import { flushSearchPoints } from '@/features/tracking/store/searchPersist';
import { getSearchPointsBySession } from '@/features/tracking/repositories/localTrackRepository';
import { discardSearchAttempt } from '@/features/tracking/services/trackRecoveryService';
import { endLiegezeitNotification } from '@/features/tracking/native/liegezeitNotification';
import { metersToSteps } from '@/features/tracking/utils/steps';
import { formatApproxDeviationM } from '@/features/tracking/utils/formatDeviation';
import { useStepLengthSetting } from '@/hooks/useStepLengthSetting';
import { PrecisionDebugPanel } from '@/features/tracking/components/PrecisionDebugPanel';
import type { GpsStats } from '@/features/tracking/engine/types';
import {
  searchSegmentAnnouncements,
  segmentDisplayLabel,
  type SearchSegmentAnnouncementState,
} from '@/features/tracking/utils/trackSegments';

import { getTrackSessionDogName } from '@/features/tracking/services/trackService';
import { finalizeLocalTrackRun } from '@/features/training/repositories/localTrainingRepository';
import { enqueueSyncOperation } from '@/features/sync/repositories/syncQueueRepository';
import { syncNow } from '@/features/sync/services/syncEngine';
import { buildRunResultPayload } from '@/features/tracking/utils/localTrackRun';
import {
  type AnalyticsCornerInput, type AnalyticsObjectInput, type AnalyticsAngleKind,
} from '@/features/tracking/engine/trackAnalytics';
import { computeTrackAnalyticsV3 } from '@/features/tracking/engine/trackAnalyticsV3';
import * as Crypto from 'expo-crypto';
import { PocketLockOverlay } from '@/features/tracking/components/PocketLockOverlay';
import { HoldToStopButton } from '@/features/tracking/components/HoldToStopButton';
import { GlassDetentSheet } from '@/components/ui/GlassDetentSheet';
import type { SheetDetent } from '@/components/ui/sheetDetents';
import { GlassFill, GlassPill, LIVE_TOP_BAR_H, LiveTile, LiveTopScrim } from '@/features/tracking/live/LiveGlass';
import { useTrackLiveT } from '@/features/tracking/live/i18n';
import { useSearchLiveActivity } from '@/features/tracking/live/useSearchLiveActivity';
import { HINT_STACK_TOP, LiveHint, LiveHintStack, LiveNotice, ViewToggleButton } from '@/features/tracking/live/LiveHints';
import { isBlindSearch } from '@/features/training-groups/blindSearch';

// GPS-Debug-Overlay nur im Dev-Build (nur lesend, beeinflusst die Absuche nicht).
const SHOW_GPS_DEBUG = __DEV__;

// Blinkender LIVE-Punkt.
function RecDot() {
  // eslint-disable-next-line react-hooks/refs -- vorbestehend seit Production b6ef690f; Logik bewusst unverändert (Fährtenbasis)
  const op = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(op, { toValue: 0.25, duration: 600, useNativeDriver: true }),
      Animated.timing(op, { toValue: 1, duration: 600, useNativeDriver: true }),
    ]));
    loop.start();
    return () => loop.stop();
  }, [op]);
  return <Animated.View className="w-2 h-2 rounded-full bg-ft-bad" style={{ opacity: op }} />;
}

// Stabiler Leer-Snapshot auf MODUL-Ebene (nicht pro Render neu): wird als
// Fallback verwendet, solange der echte Snapshot noch nicht geladen ist.
// Neue Array-Identitäten pro Render würden useSearchRecorder in eine
// Endlosschleife aus Abmelden/Neu-Abonnieren der Positionsquelle treiben
// (Root-Cause Feldtest B — Details im Watch-Effect von useSearchRecorder.ts).
const EMPTY_SNAP_CONST = {
  laidLatLng: [] as { lat: number; lng: number }[],
  laidPoints: [] as { latitude: number; longitude: number }[],
  laidAccuracies: [] as (number | null)[],
  laidObjects: [] as { at: { latitude: number; longitude: number }; index: number; material: string }[],
  laidMarkers: [] as ReturnType<typeof useTrackingStore.getState>['markers'],
  eventArcs: {} as Record<string, CanonicalArc>,
  segments: [] as ReturnType<typeof useTrackingStore.getState>['segments'],
  referenceCanonicalLengthM: null as number | null,
  level: 'training' as Level,
  recovery: null as SearchRunState | null,
};

// AUSARBEITEN — der Hund läuft die gelegte Fährte ab. Snapshot (laidPoints,
// laidObjects, level) wird beim Betreten aus dem Lege-Store übernommen; der
// useSearchRecorder startet genau einmal und liefert Spur, Abrisse, Abweichung,
// Metriken und Live-Score. Stop → Auswertung via s.stop().
export default function TrackRunScreen() {
  const { id, dogId } = useLocalSearchParams<{ id: string; dogId?: string }>();
  const router = useRouter();
  const distractionTracks = useDistractionOverlays(typeof id === 'string' ? id : undefined);
  const { session: transferAuth } = useSession();
  const transferScope = useTransferRunScope(transferAuth?.user.id ?? null);
  const transferToken = transferScope.token();
  const { t } = useT();
  useKeepAwake();   // Display während der Absuche anlassen (Bildschirm nicht sperren)
  // Registry aufräumen: eine abgeschlossene/abgebrochene Fährte gehört dem Hund
  // nicht mehr als „offen". Ein no-op ohne dogId (Legacy-Deeplinks).
  const clearRegistry = useCallback(() => { if (dogId) useActiveFaehrten.getState().remove(dogId); }, [dogId]);
  const storedColorDogId = useTrackingStore(st => id && st.currentSessionId === id ? st.dogId : null);
  const { color: layColor } = useDogTrackColor(dogId ?? storedColorDogId);
  const insets = useSafeAreaInsets();   // sichere Abstände (Dynamic Island / Statusbar)
  // Geführte erste Absuche: ein Hinweis beim Weg zum Ansatz; reine Anzeige, kein Start-Gate.

  // Snapshot der gelegten Fährte (aus dem Store — nach Recovery via restoreSearchSession
  // befüllt). Wird nach der Recovery-Entscheidung EINMAL gesetzt und bleibt stabil.
  // `withRecovery`: Search-Recovery-State desselben Runs (nach restoreSearchSession
  // im Store) in den Snapshot übernehmen → seedet Voice/Haptik/Ende/Segmente.
  // Frischer Start und Discard bauen den Snapshot OHNE Recovery (recovery: null).
  const buildSnap = (withRecovery = false) => {
    const st = useTrackingStore.getState();
    const objs = st.markers.filter(m => m.type === 'gegenstand' && m.lat != null && m.lng != null)
      .map((m, recoveryIndex) => ({ ...m, recoveryIndex })).filter(isScoredObject);
    // `t` (Fix-Zeitstempel je Linienpunkt) bleibt erhalten: canonicalArc wählt
    // bei selbst-benachbarten Schenkeln den Durchgang über die gemeinsame
    // Zeitachse Marker ↔ Linie (P0 „Self-Crossing", qa-0ec8c4ca). Für den
    // Recorder (LL) ist das Feld unsichtbar.
    const laidPoints = st.trackPoints.map(p => ({ latitude: p.lat, longitude: p.lng, t: p.t, ...(p.breakBefore ? { breakBefore: true } : {}) }));
    // Kanonische Eventposition (P0-Fix „Canonical Reference Progress"): JEDER
    // Marker bekommt seine Bogenlänge auf GENAU dieser laidPoints-Linie —
    // per Projektion seiner Koordinate (canonicalArc.ts). `distance_from_start`
    // ist ab hier keine Search-Authority mehr (Auto-Winkel trugen dort den
    // Detektor-Maßstab, Lauf 9: 4,8 m gespeichert ↔ 7,8 m auf der Linie).
    const eventArcs = buildSearchEventArcs(st.markers, laidPoints);
    if (__DEV__) {
      // Reine Diagnose (kein Gate, keine Schwelle): Maßstabsabweichung + seitlicher Abstand je Marker.
      for (const m of st.markers) {
        const a = eventArcs[m.id];
        console.log('[canonicalArc]', {
          id: m.id, type: m.type, angleKind: m.angleKind, source: a?.source, selection: a?.selection, segmentIndex: a?.segmentIndex,
          storedM: m.distance_from_start, canonicalM: a?.arcM != null ? Math.round(a.arcM * 100) / 100 : null,
          deltaM: a?.arcM != null ? Math.round((a.arcM - m.distance_from_start) * 100) / 100 : null,
          offLineM: a?.offLineM != null ? Math.round(a.offLineM * 100) / 100 : null,
        });
      }
    }
    return {
      laidLatLng: st.trackPoints.map(p => ({ lat: p.lat, lng: p.lng, ...(p.breakBefore ? { breakBefore: true } : {}) })),
      laidPoints,
      laidAccuracies: st.trackPoints.map(p => p.accuracy ?? null),
      laidObjects: objs.map((m, i) => ({ at: { latitude: m.lat as number, longitude: m.lng as number },
        accuracyM: m.accuracy ?? null,   // T-196: Nähe-Toleranz der Auto-Erkennung
        index: i, recoveryIndex: m.recoveryIndex, material: m.material ?? '', id: m.id, atM: eventArcs[m.id]?.arcM ?? null })),
      laidMarkers: projectAngleMarkers(st.markers),
      eventArcs,
      segments: st.segments,
      referenceCanonicalLengthM: st.distanceMeters,
      level: 'training' as Level,
      recovery: withRecovery ? st.searchRunState : null,
    };
  };
  type Snap = ReturnType<typeof buildSnap>;
  // Modul-stabiler Leer-Snapshot (siehe snapData unten) — bewusst EIN Objekt
  // für die gesamte Lebensdauer, nicht pro Render neu.
  const EMPTY_SNAP = EMPTY_SNAP_CONST as Snap;

  const [phase, setPhase] = useState<'checking' | 'ready'>('checking');
  const [effectiveId, setEffectiveId] = useState<string | null>(id ?? null);
  const assertTransfer = useCallback((value: TransferRunIdentity | null | undefined) =>
    transferScope.assert(transferToken, value, id ?? effectiveId, dogId), [transferScope, transferToken, id, effectiveId, dogId]);
  const allowedTransfer = useCallback((value: TransferRunIdentity | null | undefined) => {
    try { assertTransfer(value); return true; } catch { return false; }
  }, [assertTransfer]);
  const currentTransfer = useCallback(() => {
    const st = useTrackingStore.getState();
    return { transferReceipt: st.transferReceipt, sessionId: st.currentSessionId, dogId: st.dogId, runId: st.searchRunId };
  }, []);
  // eslint-disable-next-line react-hooks/use-memo -- vorbestehend seit Production b6ef690f; Logik bewusst unverändert (Fährtenbasis)
  const renderTransferIdentity = useMemo(currentTransfer, [currentTransfer, transferToken, effectiveId, dogId, phase]);
  const [snap, setSnap] = useState<Snap | null>(null);
  const [recovery, setRecovery] = useState<PendingTrack | null>(null);   // gesetzt ⇒ Recovery-Dialog offen
  const finishRequestedRef = useRef(false);   // synchroner Once-only-Guard für Confirm-Callbacks
  // WICHTIG (Root-Cause-Fix Feldtest B): der Fallback muss eine STABILE
  // Identität haben. Als Inline-Objektliteral erzeugte er bei jedem Render
  // neue leere Arrays → useSearchRecorder baute seine Positionsquelle in einer
  // Endlosschleife neu auf und verarbeitete nie einen Fix (Details siehe
  // Kommentar am Watch-Effect in useSearchRecorder.ts).
  const snapData: Snap = snap ?? EMPTY_SNAP;

  // Gewählter Abstand Hundeführer↔Hund (5/10 m) — vor Absuchestart gesetzt,
  // persistiert (Store/PendingTrack) und bei Recovery wiederhergestellt (Default 5).
  const [searchHandlerDistanceM, setSearchHandlerDistanceM] = useState<SearchHandlerDistanceM>(DEFAULT_HANDLER_DISTANCE_M);
  // T-216: Eine ausdrückliche Wahl gilt sofort (Store → PendingTrack) und wird je Hund gemerkt.
  // Der Ref verhindert, dass der später geladene Merkwert eine frische Wahl überschreibt.
  const handlerDistanceChosenRef = useRef(false);
  const rememberHandlerDistance = useCallback((d: SearchHandlerDistanceM) => {
    handlerDistanceChosenRef.current = true;
    useTrackingStore.getState().setSearchHandlerDistanceM(d);
    void dogLeadSetting.save(dogId, d);
  }, [dogId]);
  const { stepLengthM } = useStepLengthSetting({ freezeWhileMounted: true });   // optionale persönliche Schrittlänge (Default 0,75 m)
  // Fährten-Einstellungen des Hundes (Hundeprofil): Startwerte für Abstand, Sprachansagen und Vibration
  // sowie die Anzeige am Gegenstand fürs Ergebnis. Fehlen sie, gilt das bisherige Verhalten.
  const { settings: dogTrackSettings } = useDogTrackSettings(dogId);
  useEffect(() => { void cancelLayReminder(dogId); }, [dogId]);   // Absuche erreicht: Liegezeit-Erinnerung entfällt

  const laidAngleArcM = useMemo(() => snapData.laidMarkers.filter(m => m.type === 'winkel')
    .flatMap(m => { const at = snapData.eventArcs[m.id]?.arcM; return at == null ? [] : [at]; }), [snapData]);
  const s = useSearchRecorder({ laidPoints: snapData.laidPoints, laidObjects: snapData.laidObjects,
    level: snapData.level, sessionId: effectiveId, handlerDistanceM: searchHandlerDistanceM,
    angleArcM: laidAngleArcM });

  // T-217: Bereich des Hundes (Hundeführer:in → virtuelle Hundeposition) als Stück der gelegten Linie.
  // Nur Anzeige, erst nach dem Start. Die Blindsuche blendet es an der Karte aus (Linie bliebe sonst erkennbar).
  const laidArc = useMemo(() => buildArc(snapData.laidPoints), [snapData.laidPoints]);
  // Nur Anzeige: Band, abgesuchtes und nächstes Stück folgen derselben Eckenführung wie die gelegte
  // Linie auf der Karte (cornerDisplayLine), sonst läge an Winkeln eine Abkürzung über der scharfen Ecke.
  // Die Bogenlängen bleiben die der gespeicherten Linie, der Fortschritt wird unverändert gemessen.
  const laidDisplay = useMemo(() => {
    const line = cornerDisplayLine(snapData.laidPoints, cornerPointsFromMarkers(snapData.laidMarkers), laidArc.cum);
    return { points: line.points, cum: line.cum ?? laidArc.cum };
  }, [snapData.laidPoints, snapData.laidMarkers, laidArc]);
  const dogRange = useMemo(() => (s.recording && s.estimatedDogPosition
    ? dogRangeLine(laidDisplay.points, laidDisplay.cum, s.progressM, s.dogProgressM) : []),
  [s.recording, s.estimatedDogPosition, s.progressM, s.dogProgressM, laidDisplay]);

  const [view, setView] = useState<'map' | 'sketch'>('map');
  const [follow, setFollow] = useState(true);   // Karte folgt der Live-Position; aus → frei zoombar
  // Startwert aus dem Hundeprofil (ohne Einstellung: an), bis die Sprachansage hier selbst umgeschaltet wird.
  const [voiceOverride, setVoiceOverride] = useState<boolean | null>(null);
  const voiceOn = voiceOverride ?? voiceEnabled(dogTrackSettings);
  // T-204: Ansage hörbar trotz Stummschalter und bei gesperrtem Bildschirm (Aufruf weiter unten,
  // weil auch die Sprachsteuerung ihre Bestätigungen hörbar braucht).
  const autoDwellVoiceKey = s.autoDwellObjectIds.join('|');
  // T-206: «Gegenstand erkannt» je Fund genau einmal pro Absuche — auch nach einem App-Neustart.
  // resumeSearch seedet die schon gefundenen Gegenstände; die Merkliste der Sprachausgabe selbst
  // lebt nur im Speicher und wäre nach dem Neustart leer.
  const announcedDwellRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (!voiceOn || !s.recording) return;
    autoDwellVoiceKey.split('|').filter(Boolean).forEach(id => {
      if (announcedDwellRef.current.has(id)) return;
      announcedDwellRef.current.add(id);
      requestVoice({ eventType: 'object',
        text: t('track.voiceObjectDetected'), language: speechLanguage(i18n.language as never),
        priority: 6, onceKey: `auto_dwell:${id}`, phase: 'search' });
    });
  }, [voiceOn, s.recording, autoDwellVoiceKey, t]);
  const [dogName, setDogName] = useState('Hund');
  const [finishing, setFinishing] = useState(false);
  const [pendingExit, setPendingExit] = useState<string | null>(null);
  const [pocketLock, setPocketLock] = useState(false);
  // Werte stehen jetzt im Glas-Panel, nicht mehr als Leiste auf der Karte.
  const mapMetricsHeight = 0;
  const mapOverlayLayout = mapBottomOverlayLayout(mapMetricsHeight, 0, false);
  const [arming, setArming] = useState(false);   // true = Navigation zum Fährtenansatz (Suchzeit läuft NICHT)
  // Neue Live-Ansicht: Karte im Vollbild, Werte + Knöpfe im Glas-Panel (nur Anzeige).
  // Overlays liegen in einem Rahmen zwischen Glas-Kopfzeile und Panel.
  const lt = useTrackLiveT();
  const [sheetDetent, setSheetDetent] = useState<SheetDetent>('medium');
  const [sheetHeight, setSheetHeight] = useState(210);
  const chromeTop = insets.top + LIVE_TOP_BAR_H;
  // Breiter Bildschirm im Querformat (Falthandy offen, Tablet): Werte-Spalte rechts,
  // Karte links daneben (wie Fährte legen). Nur Anordnung — Absuche unverändert.
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const sidePanel = liveSidePanel(windowWidth, windowHeight);
  const frameBottom = arming || sidePanel ? 0 : sheetHeight + 8;
  const frameRight = !arming && sidePanel ? windowWidth - sidePanel.left : 0;
  // Geführte erste Absuche: ein Hinweis beim Weg zum Ansatz; reine Anzeige, kein Start-Gate.
  const searchGuide = useFirstTrackGuide({ guideId: 'guide_first_search', legacyTopicId: 'track_search',
    steps: FIRST_SEARCH_GUIDE, reached: arming });
  // Persistierter Startanker (Fallback, wenn der Runtime-Store nach App-Neustart leer ist).
  const [anchorFallback, setAnchorFallback] = useState<{ lat: number; lng: number } | null>(null);
  const [anchorFallbackAccuracyM, setAnchorFallbackAccuracyM] = useState<number | null>(null);
  const [noStartHandled, setNoStartHandled] = useState(false);   // kontrolliertes „kein Startpunkt" nur einmal
  const startModeRef = useRef<StartMode>('manual-at-start');   // wie der Start bestätigt wurde (Runtime-Info)
  const startedRef = useRef(false);
  const runIdRef = useRef<string | null>(null);
  const searchStartMsRef = useRef<number | null>(null);   // Suchzeit-Start (für lokale Run-Finalisierung)
  const endEventRef = useRef<{ tSec: number; progressM: number; searchDistanceM: number; voice: boolean } | null>(null);
  const endEventObservationRef = useRef<'complete' | 'partial' | 'unknown'>('unknown');
  const segmentAnnouncementRef = useRef<Record<string, SearchSegmentAnnouncementState>>({});
  // Off-Track-Übergänge (Feedback nur auf echten State-Wechseln); wird bei Resume aus
  // dem Search-Recovery-State geseedet (siehe resumeSearch), bei Discard zurückgesetzt.
  const prevOffTrackRef = useRef<OffTrackState>('on_track');

  // Ursprünglicher Startpunkt (Fährtenansatz):
  //   1) gültiger Runtime-Startpunkt (erster gelegter Punkt = StartAnchor),
  //   2) persistierter startAnchor als Fallback (nach App-Neustart),
  //   3) sonst null → kontrollierte Recovery (kein stiller Sofortstart).
  const startPoint = (snap && snap.laidLatLng.length > 0 ? snap.laidLatLng[0] : null) ?? anchorFallback;
  // Genauigkeit desselben Startpunkts: fliesst in den «erreicht»-Kreis ein (Feldmeldung 14.12.).
  const startPointAccuracyM = snap && snap.laidLatLng.length > 0 ? snap.laidAccuracies[0] ?? null : anchorFallbackAccuracyM;
  const approachOriginRef = useRef<number | null>(null);
  const approachQaRef = useRef<QaStartApproachDiagnostics | null>(null);
  const approachFixQaRef = useRef<QaApproachFixDiagnostics>({ samples: [], truncated: false });
  const endQaRef = useRef<QaEndEligibilitySample[]>([]);
  const endQaTruncatedRef = useRef(false);
  const endConfirmationRef = useRef<QaEndConfirmationDiagnostics | null>(null);
  const finalObjectGraceQaRef = useRef({ startedAtMs: null as number | null, endedAtMs: null as number | null, reason: null as string | null });
  const recordApproachFix = useCallback((event: import('@/features/tracking/hooks/useStartPointApproach').ApproachFixEvent) => {
    if (!isQaDiagnosticsEnabled()) return;
    approachOriginRef.current ??= event.tMs;
    const recorded = boundedPush(approachFixQaRef.current.samples, {
      tSec: Math.max(0, (event.tMs - approachOriginRef.current) / 1000),
      distanceToStartM: event.distanceToStartM, accuracyM: event.accuracyM,
      stable: event.stable, stableCount: event.stableCount, zone: event.zone,
      transition: event.transition, ageMs: event.ageMs, reachedRadiusM: event.reachedRadiusM,
    }, 100);
    if (!recorded) approachFixQaRef.current.truncated = true;
  }, []);
  const approach = useStartPointApproach({ active: arming, start: startPoint, liveFix: s.liveFix,
    onDiagnostic: recordApproachFix, startAccuracyM: startPointAccuracyM });
  // Nur Anzeige bis zum ersten echten Fix (Feldfehler 26.11.): letzter bekannter Standort,
  // als «ungefähr» markiert. Läuft nie in Ansatz-Erkennung, Start oder Aufzeichnung.
  const lastKnown = useLastKnownApproach(arming && s.ready, startPoint);
  const approxApproach = approach.accuracy == null && approach.position == null ? lastKnown : null;
  useEffect(() => {
    if (arming) {
      approachOriginRef.current ??= Date.now(); approachQaRef.current = null;
      endQaRef.current = []; endQaTruncatedRef.current = false;
      endConfirmationRef.current = null;
      finalObjectGraceQaRef.current = { startedAtMs: null, endedAtMs: null, reason: null };
      resetVoiceEvents(approachOriginRef.current);
    }
  }, [arming]);
  const approachPhaseRef = useRef(approach.phase);
  // eslint-disable-next-line react-hooks/refs -- vorbestehend seit Production b6ef690f; Logik bewusst unverändert (Fährtenbasis)
  approachPhaseRef.current = approach.phase;
  const approachArmedRef = useRef(approach.armed);
  // eslint-disable-next-line react-hooks/refs -- vorbestehend seit Production b6ef690f; Logik bewusst unverändert (Fährtenbasis)
  approachArmedRef.current = approach.armed;
  const approachDistanceRef = useRef(approach.distanceM);
  // eslint-disable-next-line react-hooks/refs -- vorbestehend seit Production b6ef690f; Logik bewusst unverändert (Fährtenbasis)
  approachDistanceRef.current = approach.distanceM;
  // eslint-disable-next-line react-hooks/refs -- vorbestehend seit Production b6ef690f; Logik bewusst unverändert (Fährtenbasis)
  if (arming && isQaDiagnosticsEnabled() && approachOriginRef.current != null) {
    const rel = (ms: number | null) => ms == null ? null : Math.max(0, (ms - approachOriginRef.current!) / 1000);
    // eslint-disable-next-line react-hooks/refs -- vorbestehend seit Production b6ef690f; Logik bewusst unverändert (Fährtenbasis)
    approachQaRef.current = {
      // eslint-disable-next-line react-hooks/refs -- vorbestehend seit Production b6ef690f; Logik bewusst unverändert (Fährtenbasis)
      startDistanceM: approachQaRef.current?.startDistanceM ?? approach.distanceM,
      // eslint-disable-next-line react-hooks/refs -- vorbestehend seit Production b6ef690f; Logik bewusst unverändert (Fährtenbasis)
      firstStableFixTSec: rel(approach.firstStableFixAtMs), armedTSec: rel(approach.armedAtMs),
      // eslint-disable-next-line react-hooks/refs -- vorbestehend seit Production b6ef690f; Logik bewusst unverändert (Fährtenbasis)
      startZoneEnteredTSec: rel(approach.startZoneEnteredAtMs),
      // eslint-disable-next-line react-hooks/refs -- vorbestehend seit Production b6ef690f; Logik bewusst unverändert (Fährtenbasis)
      voiceTriggerTSec: rel(approach.startReachedAtMs), voiceQueuedTSec: null, voiceSpokenTSec: null,
      // eslint-disable-next-line react-hooks/refs -- vorbestehend seit Production b6ef690f; Logik bewusst unverändert (Fährtenbasis)
      startReachedTSec: rel(approach.startReachedAtMs),
      // eslint-disable-next-line react-hooks/refs -- vorbestehend seit Production b6ef690f; Logik bewusst unverändert (Fährtenbasis)
      departedStartTSec: rel(approach.departedStartAtMs), searchStartedTSec: null,
      reason: approach.reason,
    };
  }
  useEffect(() => {
    if (!arming || !voiceOn || approach.startReachedAtMs == null) return;
    requestVoice({ eventType: 'approach', text: t('track.voiceApproachReached'),
      language: speechLanguage(i18n.language as never), priority: 3,
      onceKey: 'approach-reached', phase: 'approach', distanceM: approachDistanceRef.current,
      valid: () => approachPhaseRef.current === 'at_start' && approachArmedRef.current,
    });
  }, [arming, voiceOn, approach.startReachedAtMs, t]);

  // Bisher im Approach: präzise Ortung nur während der Annäherung anfragen.
  // Die Berechtigung kommt vom Recorder; kein zweiter Location-Start/Stop.
  useEffect(() => {
    if (!arming || !s.ready) return;
    try { void precisionLocationClient.requestTemporaryFullAccuracy('TrackingDogSportPrecision').catch(() => {}); } catch { /* best-effort */ }
  }, [arming, s.ready]);

  // P4: Beim Betreten der Absuche ist die Liegezeit vorbei → System-Anzeige entfernen.
  // Nur die Live Activity GENAU dieser Fährte (dogId + sessionId) — andere Hunde behalten ihre.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { void endLiegezeitNotification({ dogId: dogId ?? '', sessionId: id ?? null }); }, []);

  // 1) Beim Betreten entscheiden: frische Absuche oder unterbrochene fortsetzen (P2).
  useEffect(() => {
    let alive = true;
    (async () => {
      const pending = await loadPending(dogId);
      if (!alive || !allowedTransfer(pending) || !allowedTransfer(currentTransfer())) return;
      // Persistierten Startanker als Fallback merken (RC-4): überlebt App-Neustart.
      if (pending?.startAnchor) {
        setAnchorFallback({ lat: pending.startAnchor.lat, lng: pending.startAnchor.lng });
        setAnchorFallbackAccuracyM(pending.startAnchor.accuracy ?? null);
      }
      // Recovery: gewählten 1/5/10-m-Abstand wiederherstellen (nicht erneut fragen).
      if (isHandlerDistance(pending?.searchHandlerDistanceM)) {
        setSearchHandlerDistanceM(pending.searchHandlerDistanceM);
      }
      const decision = decideRecovery(pending);
      if (decision.kind === 'recovery') {
        useTrackingStore.getState().restoreSearchSession(decision.pending);   // laid + Metadaten + Run-State in den (evtl. leeren) Store
        setEffectiveId(decision.pending.sessionId ?? id ?? null);
        runIdRef.current = decision.pending.runId ?? null;
        setSnap(buildSnap(true));        // inkl. Search-Recovery-State (Dedupe-Seeds)
        setRecovery(decision.pending);   // → Dialog
      } else {
        // Root-Cause-Fix (Feldtest B): `buildSnap()` liest AUSSCHLIESSLICH den
        // Laufzeit-Store. Nach App-Neustart/-Kill in der Liegezeit (im Feld
        // ~1:49 h) ist der Store leer — ohne Recovery-Fall wurde die gelegte
        // Fährte hier bislang NIE nachgeladen: keine Geometrie auf der Karte,
        // kein Startpunkt („Der gespeicherte Fährtenansatz ist nicht
        // verfügbar"), keine Abweichung. Der Puffer (loadPending) enthält
        // trackPoints/markers/segments/startAnchor bereits vollständig — er
        // wird jetzt zurückgespielt, bevor der Snapshot gebaut wird.
        // restorePending setzt KEINE neue Session und startet nichts; es füllt
        // nur den leeren Store (dieselbe Funktion, die liegen.tsx nutzt).
        const st = useTrackingStore.getState();
        if (st.trackPoints.length === 0 && pending && pending.trackPoints.length > 0) {
          st.restorePending(pending);
        }
        setEffectiveId(id ?? null);
        setSnap(buildSnap());
        // T-216: Frische Absuche → zuletzt für DIESEN Hund gewählten Abstand vorwählen.
        // Eine unterbrochene Absuche (Zweig oben) behält ihren eigenen Wert.
        void dogLeadSetting.load(dogId).then(remembered => {
          if (alive && remembered != null && !handlerDistanceChosenRef.current) setSearchHandlerDistanceM(remembered);
          // Ohne gemerkten Abstand auf diesem Gerät: Abstand aus dem Hundeprofil — nur, solange nichts gewählt
          // und die Absuche noch nicht gestartet ist (das Laden aus dem Konto kann dauern).
          if (alive && remembered == null) {
            void dogTrackSettingsStore.load(transferAuth?.user.id, dogId).then(({ settings }) => {
              if (alive && settings.handlerDistanceM && !handlerDistanceChosenRef.current && useTrackingStore.getState().sessionStatus !== 'searching') {
                setSearchHandlerDistanceM(settings.handlerDistanceM);
              }
            }).catch(() => {});
          }
        });
      }
      setPhase('ready');
    })();
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, transferToken, transferAuth?.user.id]);

  // Absuche WIRKLICH starten: Recorder + Timer + Status 'searching'. Wird erst am
  // Fährtenansatz (Arming) bzw. beim Fortsetzen aufgerufen — NICHT beim Betreten.
  const beginSearchNow = useCallback((mode: StartMode = 'manual-at-start') => {
    if (startedRef.current) return;
    let boundRunId: string | null;
    try { assertTransfer(renderTransferIdentity); boundRunId = assertTransfer(currentTransfer()); }
    catch { Alert.alert('Fährte nicht verfügbar', 'Bitte öffne die übergebene Fährte erneut in deinem Konto.'); return; }
    startedRef.current = true;
    announcedDwellRef.current = new Set();   // T-206: frische Absuche
    approachPhaseRef.current = nextStartZonePhase(approachPhaseRef.current, false, false, true);
    if (approachQaRef.current && approachOriginRef.current != null)
      approachQaRef.current.searchStartedTSec = (Date.now() - approachOriginRef.current) / 1000;
    if (approachQaRef.current) approachQaRef.current.searchStartReason = mode;
    if (isQaDiagnosticsEnabled() && approachOriginRef.current != null) {
      const last = approachFixQaRef.current.samples.at(-1);
      const recorded = boundedPush(approachFixQaRef.current.samples, {
        tSec: (Date.now() - approachOriginRef.current) / 1000,
        distanceToStartM: approachDistanceRef.current ?? last?.distanceToStartM ?? 0,
        accuracyM: last?.accuracyM ?? null, stable: approachArmedRef.current,
        stableCount: last?.stableCount ?? 0, zone: last?.zone ?? 'outside',
        transition: 'search_started',
      }, 100);
      if (!recorded) approachFixQaRef.current.truncated = true;
    }
    startModeRef.current = mode;   // Runtime-Info (manual-at-start | manual-override)
    setArming(false);
    hapticSuccess();   // haptisches Feedback beim Erreichen des Ansatzes
    if (voiceOn) requestVoice({ eventType: 'search_start', text: t('track.voiceSearchStarted'),
      language: speechLanguage(i18n.language as never), priority: 2,
      onceKey: 'search-started', phase: 'search' });
    const startMs = Date.now();
    endEventRef.current = null;
    endEventObservationRef.current = 'complete';
    searchStartMsRef.current = startMs;
    // Stabile client-Run-UUID SOFORT (führende Run-ID, kein Warten auf Supabase).
    // Wird via setSearchRunId in den PendingTrack persistiert → überlebt App-Kill/Recovery.
    const runUuid = boundRunId ?? Crypto.randomUUID();
    runIdRef.current = runUuid;
    useTrackingStore.getState().setSearchRunId(runUuid);
    // Gewählten Abstand in den Store spiegeln → landet im PendingTrack-Snapshot (Recovery).
    useTrackingStore.getState().setSearchHandlerDistanceM(searchHandlerDistanceM);
    // Root-Cause-Fix (Golden-Reference-Audit, Punkt 2): ein ausdrücklicher
    // manueller Override ("Trotzdem starten") darf keinen stillen, ungültigen
    // Zustand erzeugen (LIVE + Timer läuft, aber SearchStartAcquisition nie
    // START_LOCKED) — er gibt die Aufnahme jetzt auch WIRKLICH frei
    // (forceLocked), statt zusätzlich noch die interne Akquisition zu
    // verlangen. 'manual-at-start' (Ansatz bereits per approach.armed
    // bestätigt) durchläuft weiterhin die normale Akquisition unverändert.
    s.start(undefined, { forceLocked: mode === 'manual-override', diagnosticAttemptKey: runUuid });
    // Status 'searching' + Suchzeit-Start + FRISCHER Run-State. runUuid wird hier
    // mitgegeben (vorher `null` → überschrieb die Zeile davor und der Puffer verlor
    // die runId; Resume erzeugte dadurch eine NEUE Run-ID statt derselben).
    useTrackingStore.getState().startSearchSession(runUuid, startMs);
    if (dogId) useActiveFaehrten.getState().upsert(dogId, { status: 'searching', searchStartedAt: startMs });
    // Kein direkter Remote-Start mehr (RUN-SAVE2): track_runs wird beim Stop über die
    // Sync-Queue idempotent per runUuid upserted. runUuid ist bereits lokal geführt.
  }, [s, voiceOn, dogId, searchHandlerDistanceM, t, assertTransfer, currentTransfer, renderTransferIdentity]);

  // Nach bestätigtem Ansatz und echter Abbewegung beginnt die Absuche ohne
  // weitere Zeit-Sperre. Der manuelle Override bleibt für GPS-Probleme erhalten.
  useEffect(() => {
    if (arming && approach.phase === 'departed_start' && approach.startReachedAtMs != null)
      // eslint-disable-next-line react-hooks/set-state-in-effect -- vorbestehend seit Production b6ef690f; Logik bewusst unverändert (Fährtenbasis)
      beginSearchNow('automatic-departure');
  }, [arming, approach.phase, approach.startReachedAtMs, beginSearchNow]);

  // Manueller „Jetzt starten": EINE einzige Definition von "Ansatz erreicht" —
  // exakt dasselbe `approach.armed`, das auch das Banner oben zeigt (Root-
  // Cause-Fix, siehe startApproach.ts). Banner und Button können dadurch nie
  // mehr widersprüchlich sein. Der Override tut NICHT so, als sei der
  // GPS-Startpunkt bestätigt (startMode = 'manual-override').
  const handleManualStart = useCallback(() => {
    if (startedRef.current) return;
    hapticTap();
    if (approach.armed) { beginSearchNow('manual-at-start'); return; }
    const distTxt = approach.distanceM != null ? `ca. ${Math.round(approach.distanceM)} m` : 'unbekannt weit';
    Alert.alert(
      'Noch nicht am Startpunkt',
      `Du bist noch ${distTxt} vom Fährtenansatz entfernt. Trotzdem jetzt starten?`,
      [
        { text: 'Zurück', style: 'cancel' },
        { text: 'Trotzdem starten', style: 'destructive', onPress: () => beginSearchNow('manual-override') },
      ],
    );
  }, [approach.armed, approach.distanceM, beginSearchNow]);

  // 2) Beim Betreten NICHT direkt starten: erst zum Fährtenansatz navigieren
  //    (Arming, Suchzeit läuft noch nicht). Ohne bekannten Startpunkt → Fallback:
  //    kontrollierter Bestätigungsdialog. Kein Start bei ausstehendem Recovery-Dialog.
  useEffect(() => {
    if (phase !== 'ready' || startedRef.current || arming || recovery || !snap) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- vorbestehend seit Production b6ef690f; Logik bewusst unverändert (Fährtenbasis)
    if (startPoint) { setArming(true); return; }
    // RC-4: Kein Startpunkt (Runtime leer UND kein persistierter Anker) → NICHT
    // stillschweigend direkt starten. Kontrollierte Recovery-Auswahl anbieten.
    if (noStartHandled) return;
    setNoStartHandled(true);
    Alert.alert(
      'Startpunkt nicht gefunden',
      'Der gespeicherte Fährtenansatz ist nicht verfügbar (z. B. nach App-Neustart). Du kannst zurückgehen oder die Absuche ohne Startpunkt-Prüfung beginnen.',
      [
        { text: 'Zurück', style: 'cancel', onPress: () => router.replace((dogId ? `/track/liegen?dogId=${dogId}` : '/track') as never) },
        { text: 'Trotzdem starten', style: 'destructive', onPress: () => beginSearchNow('manual-override') },
      ],
      { cancelable: false },
    );
  }, [phase, recovery, snap, arming, startPoint, beginSearchNow, noStartHandled, dogId, router]);

  useEffect(() => { if (effectiveId) getTrackSessionDogName(effectiveId).then(r => { if (r.data) setDogName(r.data); }); }, [effectiveId]);

  // GPS-Genauigkeit gedrosselt (4 s) in die Registry spiegeln, damit die Karten
  // „Suche läuft" mit GPS-Qualität zeigen. Nur vorhandene Daten.
  //
  // Root-Cause-Fix (Feldtest B — „Liegezeit zeigt plötzlich 0 m / 8 Winkel /
  // 7 Gegenstände"): hier wurde zusätzlich `distanceMeters: s.distanceM`
  // geschrieben — also die ABSUCHE-Distanz (startet bei 0) in ein Feld, das
  // laut activeFaehrtenModel.ts ausdrücklich die Kennzahl der GELEGTEN Fährte
  // ist und von liegen.tsx als Fallback-Zusammenfassung gelesen wird
  // (`regEntry.distanceMeters`). Sobald die Absuche betreten wurde, überschrieb
  // dieser Intervall die gelegten 252 m mit 0 — Winkel/Gegenstände blieben
  // unberührt, weil sie hier nicht mitgeschrieben werden. Exakt das beobachtete
  // Muster. Die Absuche-Distanz gehört nicht in dieses Feld und wird hier nicht
  // mehr geschrieben.
  useEffect(() => {
    if (!dogId || phase !== 'ready') return;
    const iv = setInterval(() => {
      useActiveFaehrten.getState().upsert(dogId, {
        gpsAccuracy: s.accuracy ?? null,
      });
    }, 4000);
    return () => clearInterval(iv);
  }, [dogId, phase, s.accuracy, s.distanceM]);

  // Bereits gespeicherte Suchpunkte laden (SQLite autoritativ, sonst Puffer-Fallback).
  const loadSavedSearchPoints = async (pending: PendingTrack): Promise<TrackPointSample[]> => {
    const sessId = pending.sessionId ?? effectiveId;
    let saved: TrackPointSample[] = [];
    if (sessId) {
      const rows = await getSearchPointsBySession(sessId).catch(() => [] as any[]);
      saved = rows.map(r => ({
        lat: r.latitude, lng: r.longitude, accuracy: r.accuracy ?? null, altitude: r.altitude ?? null,
        speed: r.speed ?? null, heading: null, t: Date.parse(r.timestamp), ...readContinuityPoint(r.payload_json),
      }));
    }
    // SQLite can contain the flushed prefix while the pending snapshot has the tail.
    return dedupeSearchPoints([...saved, ...(pending.searchPoints ?? [])]
      .filter(p => Number.isFinite(p.lat) && Number.isFinite(p.lng) && Number.isFinite(p.t))
      .sort((a, b) => a.t - b.t));
  };

  // 3) Recovery-Dialog: „Laufende Absuche fortsetzen?" (Fortsetzen/Beenden/Verwerfen).
  const showRecoveryDialog = (pending: PendingTrack) => {
    if (!allowedTransfer(pending)) return;
    Alert.alert('Laufende Absuche fortsetzen?', 'Es wurde eine unterbrochene Absuche gefunden.', [
      // eslint-disable-next-line react-hooks/immutability -- vorbestehend seit Production b6ef690f; Logik bewusst unverändert (Fährtenbasis)
      { text: 'Fortsetzen', onPress: () => void resumeSearch(pending) },
      // eslint-disable-next-line react-hooks/immutability -- vorbestehend seit Production b6ef690f; Logik bewusst unverändert (Fährtenbasis)
      { text: 'Beenden',    onPress: () => confirmRecoveryEnd(pending) },
      // eslint-disable-next-line react-hooks/immutability -- vorbestehend seit Production b6ef690f; Logik bewusst unverändert (Fährtenbasis)
      { text: 'Verwerfen', style: 'destructive', onPress: () => discardSearch(pending) },
    ], { cancelable: false });
  };
  useEffect(() => { if (recovery) showRecoveryDialog(recovery); /* eslint-disable-next-line */ }, [recovery]);

  // Fortsetzen: bestehenden Datensatz weiterverwenden (KEINE neue runId, keine Duplikate,
  // Recorder genau einmal — resume seedet Punkte/Distanz/Timer).
  const resumeSearch = async (pending: PendingTrack) => {
    let transferredRun: string | null;
    try {
      transferredRun = assertTransfer(pending);
      if (transferredRun && pending.runId && transferredRun !== pending.runId) throw new Error('TRANSFER_RUN_MISMATCH');
    } catch { Alert.alert('Fährte nicht verfügbar', 'Bitte öffne die übergebene Fährte erneut in deinem Konto.'); return; }
    const saved = await loadSavedSearchPoints(pending);
    if (!allowedTransfer(pending)) return;
    useTrackingStore.getState().setSearchPoints(saved);
    useTrackingStore.getState().setSessionStatus('searching');
    // DIESELBE runUuid weiterverwenden (keine neue Run-ID, keine Duplikate). Fehlt sie
    // in einem Legacy-Puffer, deterministisch einmal erzeugen + persistieren.
    const rid = transferredRun ?? pending.runId ?? Crypto.randomUUID();
    runIdRef.current = rid;
    useTrackingStore.getState().setSearchRunId(rid);
    endEventRef.current = null;
    // Auch eine Recovery ohne gespeicherte Punkte ist nur teilweise beobachtet.
    endEventObservationRef.current = 'partial';
    // Suchdauer läuft ab dem gespeicherten Start weiter (nicht 00:00). Fehlt die
    // Startzeit im Puffer (Altformat), aus Registry/Suchpunkten ableiten und sichern.
    const reg = dogId ? useActiveFaehrten.getState().get(dogId) : null;
    const startedAtMs = resolveSearchStartedAt({
      pendingStartedAt: pending.searchStartedAt,
      registryStartedAt: reg && reg.status === 'searching' && reg.sessionId === (pending.sessionId ?? null) ? reg.searchStartedAt : null,
      pointTimesMs: saved.map(p => p.t),
      now: Date.now(),
    });
    if (useTrackingStore.getState().searchStartedAt !== startedAtMs) useTrackingStore.getState().setSearchStartedAt(startedAtMs);
    if (dogId && reg && reg.sessionId === (pending.sessionId ?? null) && reg.searchStartedAt == null) {
      useActiveFaehrten.getState().upsert(dogId, { searchStartedAt: startedAtMs });
    }
    searchStartMsRef.current = startedAtMs;
    startedRef.current = true;   // verhindert den frischen Start-Effect
    setRecovery(null);
    hapticSuccess();
    // Search-Recovery-State DESSELBEN Runs (restoreSearchSession → Store, legacy-
    // sicher saniert): Fortschritt/Funde/Abrisse/Abweichung/Off-Track seeden.
    // Off-Track- und Segment-Dedupe werden VOR dem Start gesetzt, damit der erste
    // Snapshot keinen falschen Übergang (on_track→…) meldet und Segmente nicht
    // erneut angesagt werden.
    const runState = useTrackingStore.getState().searchRunState;
    prevOffTrackRef.current = runState.offTrackState;
    segmentAnnouncementRef.current = { ...runState.segmentAnnouncements };
    announcedDwellRef.current = new Set(runState.autoDwellObjectIds);   // T-206: schon angesagte Funde
    s.start({ points: saved.map(p => ({ latitude: p.lat, longitude: p.lng, ...(p.breakBefore ? { breakBefore: true } : {}) })),
      pointsTimeSec: saved.map(p => Math.max(0, (p.t - startedAtMs) / 1000)), startedAtMs, runState },
    { diagnosticAttemptKey: runIdRef.current ?? undefined });
  };

  // Beenden: vorhandene Suchpunkte speichern + Session sauber abschliessen.
  const endSearch = async (pending: PendingTrack) => {
    if (!allowedTransfer(pending)) return;
    if (!(await flushSearchPoints(pending.sessionId ?? effectiveId ?? undefined).catch(() => false))) {
      Alert.alert(t('common.error'), t('track.recoverySaveFailed'));
      return;
    }
    if (!allowedTransfer(pending)) return;
    const saved = await loadSavedSearchPoints(pending);
    if (!allowedTransfer(pending)) return;
    const sessId = pending.sessionId ?? effectiveId;
    if (!sessId) { Alert.alert(t('common.error'), t('track.recoverySaveFailed')); return; }
    const runId = assertTransfer(pending) ?? pending.runId ?? runIdRef.current ?? Crypto.randomUUID();
    const durationS = pending.searchStartedAt ? Math.max(0, Math.floor((Date.now() - pending.searchStartedAt) / 1000)) : 0;
    // Recovery has no complete per-fix analytics history. Preserve known facts;
    // an unavailable score is null, never a fabricated zero-point performance.
    const runState = useTrackingStore.getState().searchRunState;
    try {
      await finalizeLocalTrackRun(sessId, buildRunResultPayload({
        runId, sessionId: sessId,
        startedAtMs: pending.searchStartedAt ?? Date.now(), endedAtMs: Date.now(),
        result: {
          durationS, score: null,
          deviationAvgM: runState.devCount > 0 ? runState.devSumM / runState.devCount : null,
          foundObjects: snapData.laidObjects.filter(o => !isTrainingJoker(o.material) && runState.foundObjectIds.includes(searchObjectKey(o, o.index))).length,
          totalObjects: snapData.laidObjects.filter(o => !isTrainingJoker(o.material)).length,
          distanceM: pathDistanceM(saved), breaks: runState.breaks,
          points: saved.map(p => ({ latitude: p.lat, longitude: p.lng, ...(p.breakBefore ? { breakBefore: true } : {}) })),
        },
        pointsTimeSec: pending.searchStartedAt != null ? saved.map(p => Math.max(0, (p.t - pending.searchStartedAt!) / 1000)) : undefined,
        searchHandlerDistanceM: pending.searchHandlerDistanceM,
        referenceHasGaps: snapData.laidPoints.some(p => p.breakBefore),
        // analytics bewusst NICHT gesetzt — siehe Kommentar oben.
      }), pending.transferReceipt ? () => assertTransfer(pending) : undefined);
    } catch {
      Alert.alert(t('common.error'), t('track.recoverySaveFailed'));
      return; // keep the recoverable session until the local result is durable
    }
    if (!allowedTransfer(pending)) return;
    // Remote-Transport über die Sync-Queue (RUN-SAVE2), nicht mehr direkt.
    if (sessId) {
      try { await enqueueSyncOperation({ entityType: 'training_session', entityLocalId: sessId, operation: 'create', priority: 1 }); }
      catch (e) { console.warn('[trackRun] enqueue', e); }
      void syncNow().catch(() => {});
    }
    if (!allowedTransfer(pending)) return;
    startedRef.current = true;
    setRecovery(null);
    s.stop();
    useTrackingStore.getState().setSessionStatus('completed');
    useTrackingStore.getState().reset();
    clearRegistry();
    setPendingExit(sessId ? `/track/${sessId}` : '/track');
  };

  // Verwerfen: NUR den Suchlauf löschen (gelegte Fährte bleibt), mit Bestätigung.
  const discardSearch = (pending: PendingTrack) => {
    if (!allowedTransfer(pending)) return;
    Alert.alert('Absuche verwerfen?', 'Nur der Suchlauf wird gelöscht — die gelegte Fährte bleibt erhalten.', [
      { text: 'Abbrechen', style: 'cancel', onPress: () => showRecoveryDialog(pending) },
      { text: 'Verwerfen', style: 'destructive', onPress: async () => {
        if (!allowedTransfer(pending)) return;
        const sessId = pending.sessionId ?? effectiveId;
        // NUR den Suchversuch verwerfen (wie der Dialog sagt): Suchpunkte dieser Session
        // löschen, Fährte wieder 'resting' (Puffer + Registry), Lay-Daten/Session/Hund
        // bleiben. Kein 'cancelled', kein dauerhafter Abbruch-Marker — das ist allein
        // „Fährte abbrechen" vorbehalten. Danach zurück in die Liegezeit.
        const released = await discardSearchAttempt(sessId, dogId ?? pending.dogId ?? null, pending.transferReceipt
          ? { userId: pending.transferReceipt.recipientUserId, assertScope: () => assertTransfer(pending) } : undefined);
        if (!allowedTransfer(pending)) return;
        if (!released.ok) { Alert.alert(t('common.error'), t('track.recoverySaveFailed')); return; }
        useTrackingStore.getState().resetSearchPoints();   // leert auch den Run-State
        startedRef.current = false;   // erlaubt einen frischen Start (neue Absuche, neue runId)
        // Kein State des verworfenen Runs darf in den neuen Search überlaufen.
        segmentAnnouncementRef.current = {};
        prevOffTrackRef.current = 'on_track';
        setSnap(buildSnap(false));
        setRecovery(null);
        if (released.ok) setPendingExit(released.target);
      } },
    ]);
  };

  // Hundespur / Abriss / Position → Karten-Koordinaten ({lat,lng}).
  const runPoints = useMemo(() => s.points.map(p => ({ lat: p.latitude, lng: p.longitude, ...(p.breakBefore ? { breakBefore: true } : {}) })), [s.points]);
  const breakPts  = useMemo(() => s.breaks.map(b => ({ lat: b.at.latitude, lng: b.at.longitude })), [s.breaks]);
  const curPos = s.position ? { lat: s.position.latitude, lng: s.position.longitude } : null;

  // `arcM` = kanonische Bogenlänge (Snapshot) — nur für die Kartenansicht der
  // Absuche (Kürzel-Platzierung, Laufrichtung, Zoom). Reine Anzeige.
  const mapMarkers: MapMarker[] = useMemo(() => snapData.laidMarkers.map(m => ({
    ...m, arcM: snapData.eventArcs[m.id]?.arcM ?? null,
  })), [snapData.laidMarkers, snapData.eventArcs]);
  // Ereignisse für den Hinweis «Nächstes Ereignis»: dieselben Kürzel wie auf der
  // Karte (Winkel: 90 R/90 L/SR/SL/GW …, Gegenstände: G1, G2 …), nur geführte
  // (bewertete) Gegenstände — wie Sprach- und Haptikführung.
  const searchEvents = useMemo<SearchEvent[]>(() => {
    const list = mapMarkers.filter(m => m.lat != null && m.lng != null);
    const numbers = objectNumbers(list);
    const events: SearchEvent[] = [];
    list.forEach((m, index) => {
      if (m.arcM == null) return;
      const id = m.id ?? `mk-${index}`;
      if (m.type === 'winkel') {
        const undirectedAbriss = m.angleKind === 'abriss' && m.geometryDirection !== 'links' && m.geometryDirection !== 'rechts';
        events.push({ id, arcM: m.arcM, label: undirectedAbriss ? ANGLE_LABEL.abriss : specialAngleBadge(m) ?? ((m.angleKind && ANGLE_SHORT[m.angleKind]) || '∠') });
      } else if (isScoredObject(m)) {
        events.push({ id, arcM: m.arcM, label: `G${m.objectIndex ?? numbers.get(index) ?? ''}` });
      }
    });
    return events;
  }, [mapMarkers]);

  // Absuche-Linie «dynamisch» (nur Anzeige): der abgesuchte Teil wird blass, das Stück von der
  // Hundeführerin bis zum nächsten Ereignis (sonst bis zum Fährtenende) dünn betont.
  const laidDone = useMemo(() => (s.recording && s.estimatedDogPosition
    ? laidLineParts(laidDisplay.points, laidDisplay.cum, 0, s.progressM) : []),
  [s.recording, s.estimatedDogPosition, s.progressM, laidDisplay]);
  const laidNext = useMemo(() => {
    if (!s.recording || !s.estimatedDogPosition) return [];
    const toM = nextEventArcM(searchEvents, s.progressM, s.dogProgressM, laidArc.total);
    return laidLineParts(laidDisplay.points, laidDisplay.cum, s.progressM, toM);
  }, [s.recording, s.estimatedDogPosition, s.progressM, s.dogProgressM, searchEvents, laidDisplay, laidArc]);
  // Absuche: die nächste Ecke vor dem Hund leuchtet auf (statt Kreis und Kürzel). Nur Anzeige.
  const cornerGlow = useMemo(() => {
    if (!s.recording || !s.estimatedDogPosition) return [];
    const corners = mapMarkers.filter(m => m.type === 'winkel' && m.arcM != null).map(m => m.arcM as number);
    const range = cornerGlowRange(corners, s.dogProgressM, laidArc.total);
    return range ? laidLineParts(laidDisplay.points, laidDisplay.cum, range.fromM, range.toM) : [];
  }, [s.recording, s.estimatedDogPosition, s.dogProgressM, mapMarkers, laidDisplay, laidArc]);
  const winkel = countLaidCorners(snapData.laidMarkers);

  // Hundebezogene Ansagen: Distanz relativ zur VIRTUELLEN HUNDEPOSITION (dogProgressM,
  // Bogenlänge). Ereignis-Bogenlänge = KANONISCHE arcM aus dem Snapshot
  // (Projektion der Markerkoordinate auf laidPoints, canonicalArc.ts) — derselbe
  // Maßstab wie dogProgressM. NICHT mehr marker.distance_from_start (dort lag bei
  // Auto-Winkeln der Detektor-Maßstab). Ein Marker ohne bestimmbare Position
  // ('unavailable') kann nicht angesagt werden und bleibt aussen vor.
  const guidanceAngles = useMemo<GuidanceAngle[]>(
    () => snapData.laidMarkers
      .filter(m => m.type === 'winkel')
      .flatMap(m => { const arcM = snapData.eventArcs[m.id]?.arcM; return arcM == null ? [] : [{ id: m.id, arcM, angleKind: m.angleKind, lat: m.lat, lng: m.lng,
        direction: m.geometryDirection === 'links' || m.geometryDirection === 'rechts' ? m.geometryDirection : null,
        sharp: m.geometrySharpness === 'sharp' }]; }),
    [snapData.laidMarkers, snapData.eventArcs],
  );
  // Nur reguläre Gegenstände führen die Absuche; optionale Joker bleiben Kartenmarker.
  const guidanceObjects = useMemo<GuidanceObject[]>(
    () => snapData.laidMarkers
      .filter(isScoredObject)
      .flatMap(m => { const arcM = snapData.eventArcs[m.id]?.arcM; return arcM == null ? [] : [{ id: m.id, arcM, material: m.material, lat: m.lat, lng: m.lng }]; }),
    [snapData.laidMarkers, snapData.eventArcs],
  );
  // ── Search-Guidance Activation Guard ─────────────────────────────────────
  // EIN zentraler Zustand für ACTIVE SEARCH GUIDANCE (Winkel/Gegenstand/
  // GW-OW-BW-Abriss-Voice, deren Haptik, Segment-Ansagen, Off-Track-Feedback,
  // Ende). Zwei bestehende Recorder-Authorities, beide nötig:
  //   • `s.recording` — true erst ab s.start() (beginSearchNow/resumeSearch),
  //     false nach stop()/Discard.
  //   • `s.searchStartState === 'START_LOCKED'` — der Fährtenansatz ist
  //     tatsächlich erkannt (Search-Start-Acquisition). Während SEEKING_START/
  //     START_CANDIDATE läuft recording bereits, dogProgressM ist ≥ 0 → ohne
  //     diese Bedingung sprächen Events nahe dem Start schon in der
  //     Acquisition. Resume/Freilauf/Override/BUILD40 starten direkt LOCKED.
  // Vorher (Arming, Recovery-Dialog, leerer Snapshot, Acquisition) konnten
  // Events vorzeitig sprechen/vibrieren und dabei „verbraucht" werden.
  // `arming` ist keine Zusatzbedingung nötig (immer false, bevor recording
  // true wird). Bewusst NICHT gegated (Pre-Search-/Übergangs-Feedback):
  // „Suche läuft", Start-Haptik, „Fährtenansatz erkannt" (Lock-Übergang),
  // Toasts/Banner.
  const searchGuidanceActive = s.recording && s.searchStartState === 'START_LOCKED';
  // Gruppentraining «Blind absuchen» (Stufe 2b): reine Anzeigeregel. Aufzeichnung, Abweichungs-
  // berechnung und Auswertung laufen unverändert; ausgeblendet werden nur Verlauf, Marker,
  // Teilstrecken, Führung (Sprache/Haptik) und Abweichungswarnungen bis zum Ende der Absuche.
  const [blindSearch, setBlindSearch] = useState(false);
  useEffect(() => {
    let current = true;
    if (typeof id === 'string') void isBlindSearch(id).then(value => { if (current) setBlindSearch(value); }).catch(() => {});
    return () => { current = false; };
  }, [id]);
  const guidanceVisible = searchGuidanceActive && !blindSearch;
  // Blind absuchen und Anlauf: weder Hundebereich noch Betonung der gelegten Linie.
  const hideLaidOverlays = blindSearch || arming;

  // Search-Recovery-State: Seeds (bereits angesagt/ausgelöst in DIESEM Run) aus dem
  // Snapshot; jede neue Ansage/Auslösung wird sofort in den Run-State gespiegelt.
  // Voice und Haptik führen getrennte Mengen (unterschiedliche Triggerdistanzen).
  const voiceRecovery = useMemo(() => ({
    initialAnnouncedIds: snapData.recovery?.voiceFiredIds,
    onAnnounced: (id: string) => useTrackingStore.getState().noteSearchVoiceFired(id),
    enabled: searchGuidanceActive,
  }), [snapData.recovery, searchGuidanceActive]);
  const hapticRecovery = useMemo(() => ({
    initialFiredIds: snapData.recovery?.hapticFiredIds,
    onFired: (id: string) => useTrackingStore.getState().noteSearchHapticFired(id),
  }), [snapData.recovery]);
  useTrackVoiceGuidance(s.dogProgressM, guidanceAngles, voiceOn && !blindSearch, stepLengthM, guidanceObjects, voiceRecovery,
    { handlerPosition: s.position, configuredDogLeadM: searchHandlerDistanceM, activeObjectWait: s.activeObjectWait });

  // Haptische Führung: 1× bei Gegenstand voraus, 2× bei Winkel voraus — dieselbe
  // Bogenlängendistanz (dogProgressM) wie die Sprachführung.
  useTrackHapticGuidance(s.dogProgressM, guidanceAngles, guidanceObjects, guidanceVisible && hapticsEnabled(dogTrackSettings), hapticRecovery);

  // Fährtenende-Erkennung + Voice („Ende der Fährte erreicht."), Once-only, auf Basis
  // akzeptierter Handler-Fixes und des gespeicherten Endpunkts (letzter Punkt
  // der gelegten Fährte). DogLead bleibt nur eine Projektion. Beendet die
  // Absuche NICHT — nur Anzeige/Voice/Haptik; der Nutzer beendet weiterhin selbst.
  const endPoint = snapData.laidPoints.length ? snapData.laidPoints[snapData.laidPoints.length - 1] : null;
  // T-207: Genauigkeit des gelegten Endpunkts für den Ende-Radius.
  const endPointAccuracyM = snapData.laidAccuracies.length ? snapData.laidAccuracies[snapData.laidAccuracies.length - 1] ?? null : null;
  const finalObjectIndex = snapData.laidObjects.length - 1;
  const finalObject = finalObjectIndex >= 0 ? snapData.laidObjects[finalObjectIndex] : null;
  const finalObjectPendingNearEnd = !!(finalObject && endPoint && s.objectStatuses[finalObjectIndex] === 'pending'
    && haversineM(finalObject.at, endPoint) <= 3);
  const acceptedHandlerDistanceToEndM = s.endHandlerFix && endPoint ? haversineM(s.endHandlerFix.position, endPoint) : null;
  const lastSegmentReached = s.trackLengthM > 0 && s.progressM / s.trackLengthM >= 0.75
    && acceptedHandlerDistanceToEndM != null && acceptedHandlerDistanceToEndM <= 5;
  // Support und QA (rein beobachtend): das tatsächliche Ende-Ereignis festhalten. Die
  // Ende-Logik selbst (useTrackEndGuidance/stepTrackEnd) bleibt unverändert; Haptik
  // und Voice feuern im selben Tick wie `onFired` (siehe useTrackEndGuidance).
  const sLatestRef = useRef(s);
  // eslint-disable-next-line react-hooks/refs -- vorbestehend seit Production b6ef690f; Logik bewusst unverändert (Fährtenbasis)
  sLatestRef.current = s;
  const voiceOnRef = useRef(voiceOn);
  // eslint-disable-next-line react-hooks/refs -- vorbestehend seit Production b6ef690f; Logik bewusst unverändert (Fährtenbasis)
  voiceOnRef.current = voiceOn;
  const noteEndFired = useCallback(() => {
    useTrackingStore.getState().noteSearchEndFired();
    sLatestRef.current.confirmEnd();
    if (!endEventRef.current) {
      const st = sLatestRef.current;
      endEventRef.current = {
        tSec: (Date.now() - (searchStartMsRef.current ?? Date.now())) / 1000,
        progressM: st.dogProgressM, searchDistanceM: st.distanceM, voice: voiceOnRef.current,
      };
      if (endConfirmationRef.current) endConfirmationRef.current.confirmationTSec = endEventRef.current.tSec;
    }
  }, []);
  const openMandatoryObjects = Math.max(0, s.totalObjects - s.foundObjects);
  const noteFinalObjectGrace = useCallback((grace: { startedAtMs: number | null; endedAtMs: number | null; reason: string | null }) => {
    finalObjectGraceQaRef.current = grace;
    if (!endConfirmationRef.current || searchStartMsRef.current == null) return;
    endConfirmationRef.current.finalObjectGraceStartedTSec = grace.startedAtMs == null ? null
      : Math.max(0, (grace.startedAtMs - searchStartMsRef.current) / 1000);
    endConfirmationRef.current.finalObjectGraceEndedTSec = grace.endedAtMs == null ? null
      : Math.max(0, (grace.endedAtMs - searchStartMsRef.current) / 1000);
    endConfirmationRef.current.finalObjectGraceReason = grace.reason;
  }, []);
  // eslint-disable-next-line react-hooks/refs -- vorbestehend seit Production b6ef690f; Logik bewusst unverändert (Fährtenbasis)
  const trackEndState = useTrackEndGuidance({
    recording: searchGuidanceActive,
    paused: s.paused,
    continuityEpoch: s.continuityEpoch,
    sessionId: effectiveId,
    // eslint-disable-next-line react-hooks/refs -- vorbestehend seit Production b6ef690f; Logik bewusst unverändert (Fährtenbasis)
    runId: runIdRef.current,
    dogProgressM: s.dogProgressM,
    handlerProgressM: s.progressM,
    handlerPosition: s.position,
    endHandlerFix: s.endHandlerFix,
    lastSegmentReached,
    trackLengthM: s.trackLengthM,
    estimatedDogPosition: s.estimatedDogPosition,
    endPoint,
    endPointAccuracyM,
    openMandatoryObjects,
    activeObjectWait: s.activeObjectWait,
    finalObjectPendingNearEnd,
    onFinalObjectGraceChange: noteFinalObjectGrace,
    voiceOn,
    initialFired: snapData.recovery?.endFired ?? false,
    onFired: noteEndFired,
  });
  const trackEndReached = trackEndState === 'reached' || trackEndState === 'completed';
  const endQaHistoryRef = useRef(INITIAL_END_FIX_HISTORY);
  useEffect(() => {
    if (!isQaDiagnosticsEnabled() || !searchGuidanceActive || !endPoint) return;
    const handlerDistanceToEndM = acceptedHandlerDistanceToEndM;
    const dogDistanceToEndM = s.estimatedDogPosition ? haversineM(s.estimatedDogPosition, endPoint) : null;
    if (s.endHandlerFix && handlerDistanceToEndM != null)
      endQaHistoryRef.current = advanceEndFixHistory(endQaHistoryRef.current, {
        tMs: s.endHandlerFix.tMs, distanceToEndM: handlerDistanceToEndM,
        accuracyM: s.endHandlerFix.accuracyM, lastSegmentReached,
        handlerProgressRatio: s.trackLengthM > 0 ? s.progressM / s.trackLengthM : 0, endPointAccuracyM,
      });
    const history = endQaHistoryRef.current;
    const blockerReason = trackEndBlocker({ dogProgressM: s.dogProgressM, handlerProgressM: s.progressM,
      handlerDistanceToEndM, geomDistanceM: dogDistanceToEndM, trackLengthM: s.trackLengthM,
      openMandatoryObjects, activeObjectWait: s.activeObjectWait, searchActive: searchGuidanceActive,
      accuracyM: s.endHandlerFix?.accuracyM ?? null, endPointAccuracyM, lastSegmentReached,
      finalObjectGraceActive: finalObjectGraceQaRef.current.startedAtMs != null
        && finalObjectGraceQaRef.current.endedAtMs == null
        && finalObjectGraceQaRef.current.reason !== 'active_dwell',
      approachSeen: history.approachSeen, stableEndFixCount: history.insideCount,
      stableEndFixSpanMs: history.firstInsideMs == null || s.endHandlerFix == null ? 0
        : s.endHandlerFix.tMs - history.firstInsideMs });
    endConfirmationRef.current = {
      candidateStartedTSec: history.firstInsideMs == null || searchStartMsRef.current == null ? null
        : Math.max(0, (history.firstInsideMs - searchStartMsRef.current) / 1000),
      stableFixCount: history.insideCount, requiredStableFixCount: 2,
      handlerDistanceM: handlerDistanceToEndM,
      effectiveEndRadiusM: endRadiusM(s.endHandlerFix?.accuracyM ?? null, endPointAccuracyM),
      lastSegmentReached, activeObjectWait: s.activeObjectWait,
      approachHistorySampleCount: history.approachSampleCount,
      approachHistoryStartDistanceM: history.approachStartDistanceM,
      approachHistoryEndDistanceM: history.approachEndDistanceM,
      approachHistoryNetDeltaM: history.approachStartDistanceM == null || handlerDistanceToEndM == null
        ? null : Math.round((history.approachStartDistanceM - handlerDistanceToEndM) * 100) / 100,
      finalObjectGraceStartedTSec: finalObjectGraceQaRef.current.startedAtMs == null || searchStartMsRef.current == null ? null
        : Math.max(0, (finalObjectGraceQaRef.current.startedAtMs - searchStartMsRef.current) / 1000),
      finalObjectGraceEndedTSec: finalObjectGraceQaRef.current.endedAtMs == null || searchStartMsRef.current == null ? null
        : Math.max(0, (finalObjectGraceQaRef.current.endedAtMs - searchStartMsRef.current) / 1000),
      finalObjectGraceReason: finalObjectGraceQaRef.current.reason,
      confirmationTSec: endConfirmationRef.current?.confirmationTSec ?? endEventRef.current?.tSec ?? null,
      rejectionReason: blockerReason,
    };
    const recorded = boundedPush(endQaRef.current, { tSec: (Date.now() - (searchStartMsRef.current ?? Date.now())) / 1000,
      handlerProgressM: s.progressM, dogProjectedProgressM: s.dogProgressM,
      configuredDogLeadM: searchHandlerDistanceM, handlerDistanceToEndM, dogDistanceToEndM,
      activeObjectWait: s.activeObjectWait, endEligible: blockerReason == null, blockerReason,
      eventFiredTSec: endEventRef.current?.tSec ?? null }, TRACKING_UX_QA_LIMITS.end);
    if (!recorded) endQaTruncatedRef.current = true;
  }, [searchGuidanceActive, s.progressM, s.dogProgressM, s.endHandlerFix, s.estimatedDogPosition,
    s.trackLengthM, endPoint, openMandatoryObjects, s.activeObjectWait, searchHandlerDistanceM,
    acceptedHandlerDistanceToEndM, lastSegmentReached]);

  // Karten-/Skizzen-Marker (Koordinaten) — getrennt von den Bogenlängen-basierten
  // Guidance-Listen (die tragen arcM statt lat/lng).
  const sketchAngleMarkers = useMemo(
    () => snapData.laidMarkers.filter(m => m.type === 'winkel' && m.lat != null && m.lng != null).map(m => ({ lat: m.lat as number, lng: m.lng as number })),
    [snapData.laidMarkers],
  );
  const sketchObjectMarkers = useMemo(
    () => snapData.laidMarkers.filter(m => m.type === 'gegenstand' && m.lat != null && m.lng != null).map(m => ({ lat: m.lat as number, lng: m.lng as number })),
    [snapData.laidMarkers],
  );

  useEffect(() => {
    if (!voiceOn || !guidanceVisible || snapData.segments.length === 0) return;
    const result = searchSegmentAnnouncements({
      segments: snapData.segments,
      currentStep: metersToSteps(s.dogProgressM, stepLengthM),   // hundebezogen (5/10-m-Versatz entlang der Fährte)
      state: segmentAnnouncementRef.current,
    });
    segmentAnnouncementRef.current = result.state;
    if (result.messages.length) useTrackingStore.getState().setSearchSegmentAnnouncements(result.state);   // Recovery-State
    result.messages.forEach(message => {
      requestVoice({ eventType: 'segment', text: message, language: speechLanguage(i18n.language as never),
        priority: 2, onceKey: `segment:${message}`, phase: 'search' });
    });
  }, [guidanceVisible, s.dogProgressM, snapData.segments, voiceOn, stepLengthM]);

  // Off-Track-Feedback (Phase 2): Voice + Haptik NUR auf echten State-Übergängen.
  // Die State-Machine ist bereits debounced → offTrackState ändert sich nur bei einer
  // bestätigten Transition (kein eigener Debounce nötig). KEIN Progress-/Recorder-
  // Freeze, keine Auto-Pause — ausschliesslich Feedback.
  // Transientes Recovery-Banner „Wieder auf der Fährte" — kurz einblenden, nicht
  // dauerhaft stehen lassen (Warn-/Off-Track-Banner leiten sich dagegen aus dem State ab).
  const [recoveryVisible, setRecoveryVisible] = useState(false);
  const recoveryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    // Guard ZUERST: solange keine aktive Suche läuft, wird weder Feedback gegeben
    // noch prevOffTrackRef fortgeschrieben (ein Übergang wird nicht „verbraucht";
    // der Recovery-Seed aus resumeSearch bleibt bis zum ersten aktiven Tick stehen).
    if (!guidanceVisible) return;
    const fb = offTrackTransitionFeedback(prevOffTrackRef.current, s.offTrackState);
    prevOffTrackRef.current = s.offTrackState;
    if (!fb) return;
    if (fb.haptic === 'light') hapticTap();
    else if (fb.haptic === 'strong') hapticMarker();
    else hapticSuccess();
    if (voiceOn) say(t(fb.voiceKey));
    // Recovery-Transition (→ on_track): kurzes positives Banner. Neue Warnung/Off-Track
    // blendet ein evtl. laufendes Recovery-Banner sofort wieder aus.
    if (recoveryTimerRef.current) { clearTimeout(recoveryTimerRef.current); recoveryTimerRef.current = null; }
    if (s.offTrackState === 'on_track') {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- vorbestehend seit Production b6ef690f; Logik bewusst unverändert (Fährtenbasis)
      setRecoveryVisible(true);
      recoveryTimerRef.current = setTimeout(() => { setRecoveryVisible(false); recoveryTimerRef.current = null; }, 2600);
    } else {
      setRecoveryVisible(false);
    }
  }, [s.offTrackState, guidanceVisible, voiceOn, t]);
  // Timer beim Verlassen aufräumen (kein setState nach Unmount).
  useEffect(() => () => { if (recoveryTimerRef.current) clearTimeout(recoveryTimerRef.current); }, []);

  // Permanentes Off-Track-Banner leitet sich vom aktuellen State ab (nur während der
  // aktiven Absuche; im Arming-Overlay unsichtbar).
  const offBanner = !arming && s.recording && !blindSearch ? offTrackBanner(s.offTrackState) : null;
  // Search Start Acquisition (Track-Assoziation am Beginn der Absuche): kurzes,
  // unaufdringliches Banner zwischen "Jetzt starten" (Arming-Overlay schliesst)
  // und dem eindeutigen Start-Lock. SEEKING_START zeigt bewusst nichts (der
  // Ansatz-Hinweis kam bereits im Arming-Overlay) — nur START_CANDIDATE bekommt
  // einen Hinweistext, START_LOCKED eine kurze, transiente Bestätigung
  // (derselbe Debounce-/Timer-Aufbau wie das Off-Track-Recovery-Banner oben).
  // Kein Freeze, keine Blockade — die Absuche läuft im Hintergrund normal weiter.
  const [startLockedBannerVisible, setStartLockedBannerVisible] = useState(false);
  const startLockedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const prevSearchStartRef = useRef(s.searchStartState);
  useEffect(() => {
    const prev = prevSearchStartRef.current;
    prevSearchStartRef.current = s.searchStartState;
    if (!s.recording || arming) return;
    if (prev !== 'START_LOCKED' && s.searchStartState === 'START_LOCKED') {
      hapticSuccess();
      setStartLockedBannerVisible(true);
      if (startLockedTimerRef.current) clearTimeout(startLockedTimerRef.current);
      startLockedTimerRef.current = setTimeout(() => { setStartLockedBannerVisible(false); startLockedTimerRef.current = null; }, 1800);
    }
  }, [s.searchStartState, s.recording, arming, voiceOn, t]);
  useEffect(() => () => { if (startLockedTimerRef.current) clearTimeout(startLockedTimerRef.current); }, []);
  const searchStartBanner = !arming && s.recording
    ? (s.searchStartState === 'START_CANDIDATE' ? t('track.searchStartCandidate')
      : startLockedBannerVisible ? t('track.searchStartLocked')
      : null)
    : null;

  const currentRunSegment = useMemo(() => {
    const step = metersToSteps(s.dogProgressM, stepLengthM);
    return snapData.segments.find(seg => seg.status === 'completed' && step >= seg.startStep && step < seg.endStep) ?? null;
  }, [s.dogProgressM, snapData.segments, stepLengthM]);

  const hasLaid = snapData.laidPoints.length > 1;
  const devShown = hasLaid && !blindSearch && Number.isFinite(s.deviationM) ? s.deviationM : null;
  const devOff = !blindSearch && s.offTrackState !== 'on_track';

  const handleCancel = () => {
    Alert.alert('Fährte läuft noch', 'Die Absuche bleibt aktiv. Zum Beenden bitte den Stop-Button antippen.', [{ text: 'Zur Aufnahme', style: 'cancel' }]);
  };

  const confirmRecoveryEnd = (pending: PendingTrack) => {
    if (!allowedTransfer(pending)) return;
    Alert.alert('Absuche wirklich beenden?', 'Die gespeicherten Suchpunkte bleiben erhalten.', [
      { text: 'Weiter', style: 'cancel' },
      { text: 'Absuche beenden', style: 'destructive', onPress: () => void endSearch(pending) },
    ]);
  };

  const handleFinish = async () => {
    const transferIdentity = renderTransferIdentity.transferReceipt ? renderTransferIdentity : currentTransfer();
    if (!allowedTransfer(transferIdentity)) return;
    if (finishing || finishRequestedRef.current) return;   // Doppelt-Tippen → keine doppelte Finalisierung
    finishRequestedRef.current = true;
    hapticSuccess();
    setFinishing(true);
    const res = s.stop();   // ← Search-Recorder beenden (flusht letzten Puffer)
    // Das separate Roharchiv schließt im Hintergrund. Sein Status darf die
    // primäre Ergebnissicherung nicht blockieren (stop liefert einen Snapshot).
    // runUuid ist seit dem Start deterministisch vorhanden (kein Null-Race mehr);
    // defensiver Fallback, falls doch nicht gesetzt.
    const runId = runIdRef.current ?? Crypto.randomUUID();
    const sessId = effectiveId;
    // Stop schedules the write; successful finalization must await its real result.
    if (!(await flushSearchPoints(sessId ?? undefined).catch(() => false))) {
      finishRequestedRef.current = false;
      setFinishing(false);
      Alert.alert(t('common.error'), t('track.recoverySaveFailed'));
      return;
    }

    if (!allowedTransfer(transferIdentity)) return;
    // Punkt 10/13: Track Analytics Engine — REIN aus In-Session-Daten (keine
    // gespeicherten Rohpunkte, keine Migration). Ecken/Gegenstände kommen aus
    // denselben gefilterten Markern, aus denen auch snapData.laidObjects
    // gebaut wurde (buildSnap) — dieselbe Filterreihenfolge, daher deckt sich
    // der Index mit res.foundObjectIndices. atM = kanonische arcM (Snapshot).
    const cornerInputs: AnalyticsCornerInput[] = snapData.laidMarkers
      .filter((m): m is typeof m & { angleKind: AnalyticsAngleKind } =>
        m.type === 'winkel' && m.angleKind != null && m.angleKind !== 'absatz' && m.angleKind !== 'abriss')
      .flatMap(m => { const atM = snapData.eventArcs[m.id]?.arcM; return atM == null ? [] : [{ atM, angleKind: m.angleKind, geometryDirection: m.geometryDirection, geometrySharpness: m.geometrySharpness }]; });
    const objectMarkers = snapData.laidMarkers.filter(m => isScoredObject(m) && m.lat != null && m.lng != null);
    const objectInputs: AnalyticsObjectInput[] = objectMarkers.map((m, i) => ({
      objectId: m.id,
      objectIndex: i + 1,
      atM: snapData.eventArcs[m.id]?.arcM ?? m.distance_from_start,
      material: m.material,
      found: res.foundObjectIndices.includes(i),
      positionAccuracyM: m.accuracy,
      legIndex: 1 + cornerInputs.filter(corner => corner.atM <= (snapData.eventArcs[m.id]?.arcM ?? m.distance_from_start)).length,
    }));
    // Support-/QA-Search-Diagnose (rein beobachtend, best-effort): Ströme,
    // Cursor-Samples, Gegenstände, Ende, Replay-Parität → eigener QA-Speicher.
    // Verändert weder `res` noch Analytics/Score/Distanz.
    if (res.qa && sessId && snapData.laidPoints.length) {
      try {
        const stopSec = (Date.now() - (searchStartMsRef.current ?? res.qa.startedAtMs)) / 1000;
        // Support-Level (normale Kunden): Minimal-Capture — keine Voice-/Approach-/Ende-Sample-Diagnosen.
        const isSupportLevel = res.qa.captureLevel === 'support';
        const diag = buildSearchDiagnostics({
          ux: isSupportLevel ? undefined : (() => {
            const voice = voiceDiagnostics();
            const approachQa = approachQaRef.current ? { ...approachQaRef.current } : undefined;
            const approachVoice = voice.events.find(e => e.eventType === 'approach');
            if (approachQa && approachVoice) {
              approachQa.voiceTriggerTSec = approachVoice.triggerTSec;
              approachQa.voiceQueuedTSec = approachVoice.queuedTSec;
              approachQa.voiceSpokenTSec = approachVoice.spokenTSec;
            }
            return { voiceDiagnostics: voice, startApproachDiagnostics: approachQa,
              approachFixDiagnostics: { samples: approachFixQaRef.current.samples.slice(),
                truncated: approachFixQaRef.current.truncated },
              endEligibilityDiagnostics: { samples: endQaRef.current.slice(), truncated: endQaTruncatedRef.current },
              endConfirmationDiagnostics: endConfirmationRef.current ?? undefined };
          })(),
          origin: snapData.laidPoints[0],
          telemetry: res.qa,
          run: { points: res.points, pointsTimeSec: res.pointsTimeSec },
          replay: res.replayPoints && res.replayPointsTimeSec ? { points: res.replayPoints, timeSec: res.replayPointsTimeSec } : null,
          analyticsSampleCount: res.analyticsSamples.length,
          resumed: res.qa.resumed,
          laid: { total: s.trackLengthM, end: snapData.laidPoints[snapData.laidPoints.length - 1] },
          referenceCanonicalLengthM: snapData.referenceCanonicalLengthM,
          objects: objectInputs.map((o, i) => ({
            index: i, at: { latitude: objectMarkers[i].lat as number, longitude: objectMarkers[i].lng as number },
            atM: o.atM ?? null, found: o.found ?? null, status: res.objectStatuses[i], legIndex: o.legIndex ?? null,
          })),
          cornerAtM: cornerInputs.map(c => c.atM),
          end: { eventObservation: endEventObservationRef.current, fired: endEventRef.current, hapticFired: endEventRef.current ? true : null, voiceFired: endEventRef.current ? endEventRef.current.voice : null },
          manualStopTSec: stopSec,
        });
        // Interner QA-Speicher nur im QA-Modus (unverändert); die privacy-reduced Support-Diagnose
        // wird für jede Absuche lokal abgelegt (eigener Namespace, gleiche Retention). Beides
        // best-effort und NICHT awaited: ein Diagnosefehler blockiert das Speichern der Fährte nie.
        if (!isSupportLevel) void saveQaSearchCapture(sessId, diag);
        void saveQaSearchCapture(sessId, toSupportCapture(diag), 'support');
      } catch (e) { console.warn('[trackRun] QA search capture', e); }
    }
    const analytics = res.analyticsSamples.length ? computeTrackAnalyticsV3({
      samples: res.analyticsSamples,
      corners: cornerInputs,
      objects: objectInputs,
      breaks: res.breaks.map(b => ({
        startedAtSec: b.startedAtSec,
        recoveredAtSec: b.recoveredAtSec ?? null,
        durationSec: b.durationSec ?? null,
      })),
      trackLengthM: s.trackLengthM,
      durationS: res.durationS,
      handlerDistanceHintM: searchHandlerDistanceM,
      // Referenz-Qualität der gelegten Fährte (Accuracy + scharfe Knicke ohne Winkel-Marker).
      referenceLine: snapData.laidPoints.map((p, i) => ({ latitude: p.latitude, longitude: p.longitude, breakBefore: p.breakBefore, accuracy: snapData.laidAccuracies[i] ?? null })),
      shortcuts: res.shortcuts,   // T-222: nur gemeldet, ohne Wirkung auf Score/Abweichung
    }) : undefined;

    // 1) LOKAL zuerst = Erfolgsschwelle. Run-Ergebnis dauerhaft in payload_json.run.
    //    Schlägt das fehl → KEIN Reset/Navigation (Recovery bleibt möglich, kein Verlust).
    if (sessId) {
      try {
        await finalizeLocalTrackRun(sessId, buildRunResultPayload({
          runId, sessionId: sessId,
          startedAtMs: searchStartMsRef.current ?? (Date.now() - res.durationS * 1000), endedAtMs: Date.now(),
          result: {
            durationS: res.durationS, score: res.score, deviationAvgM: res.deviationAvgM,
            foundObjects: res.foundObjects, totalObjects: res.totalObjects, distanceM: res.distanceM,
            breaks: res.breaks, points: res.points,
          },
          searchHandlerDistanceM,
          // Anzeige am Gegenstand aus dem Hundeprofil. Nicht bei übernommenen Fährten: deren Kopie
          // lesen ältere App-Versionen mit fester Feldliste (ownCopy.ts) und würden sie sonst ablehnen.
          indication: transferIdentity.transferReceipt ? undefined : runIndication(dogTrackSettings),
          referenceHasGaps: snapData.laidPoints.some(p => p.breakBefore),
          autoDwellObjectIds: res.autoDwellObjectIds,
          objectSnapshotInput: { objects: snapData.laidObjects, statuses: res.objectStatuses,
            scoreBasis: res.objectScoreBasis },
          analytics,
          pointsTimeSec: res.pointsTimeSec,
          replayPoints: res.replayPoints,
          replayPointsTimeSec: res.replayPointsTimeSec,
        }), transferIdentity.transferReceipt ? () => assertTransfer(transferIdentity) : undefined);
      } catch (e) {
        console.warn('[trackRun] local finalize', e);
        finishRequestedRef.current = false;
        setFinishing(false);
        Alert.alert('Speichern fehlgeschlagen', 'Die Absuche konnte nicht lokal gespeichert werden. Bitte erneut versuchen.');
        return;   // kein Reset, keine Navigation → Ergebnis bleibt erhalten
      }
    }

    if (!allowedTransfer(transferIdentity)) return;
    // Lokal sicher → Session abschliessen (Recovery bietet sie nicht mehr als laufend an).
    useTrackingStore.getState().setSessionStatus('completed');
    useTrackingStore.getState().reset();
    clearRegistry();

    // 2) Remote-Transport ausschliesslich über die persistente Sync-Queue (RUN-SAVE2):
    //    dieselbe training_session erneut enqueuen → syncNow lädt Lay + Run (track_runs
    //    per runUuid) idempotent hoch. Navigation wartet NICHT (lokal bereits durabel).
    if (sessId) {
      try {
        await enqueueSyncOperation({ entityType: 'training_session', entityLocalId: sessId, operation: 'create', priority: 1 });
      } catch (e) { console.warn('[trackRun] enqueue', e); }
      void syncNow().catch(() => { /* Queue bleibt pending → Retry später */ });
    }
    setFinishing(false);
    router.replace((sessId ? `/track/${sessId}` : '/track') as never);
    // Bewertungsabfrage erst, wenn die Auswertung zu sehen ist (verzögert, wirft nie).
    if (sessId) void onTrainingSaved(transferAuth?.user.id, runId);
  };

  // ── Sprachsteuerung bei der Absuche (Spec 03, PR C) ────────────────────────
  // Jeder Befehl ruft GENAU die Funktion der Taste auf («Gegenstand» → s.markObject,
  // «Auswerten» → handleFinish) – gleiche Auswertung, gleiche Daten. Erkannter Text
  // wird nicht gespeichert. Kein Zurücknehmen eines Fundes; Anzeigeart nur Bestätigung.
  const finishRef = useRef<() => void>(() => undefined);
  useEffect(() => { finishRef.current = () => { void handleFinish(); }; });
  const voiceGateRef = useRef({ recording: false, arming: false, finishing: false, canMark: false });
  useEffect(() => {
    voiceGateRef.current = { recording: s.recording, arming, finishing, canMark: s.foundObjects < s.totalObjects };
  });
  const voiceSeqRef = useRef(0);
  const speakVoiceControl = useCallback((key: string) => {
    requestVoice({ eventType: 'status', text: t(key as TranslationKey), language: speechLanguage(i18n.language as never),
      priority: 4, onceKey: `search-voice-control:${Date.now()}:${++voiceSeqRef.current}`, phase: 'search' });
  }, [t]);
  const markObject = s.markObject;
  // Rückfrage nach «Ende» sichtbar: «Ja» sagen oder normal antippen (12.12.2026).
  const [voiceAskingEnd, setVoiceAskingEnd] = useState(false);
  const onVoiceEffect = useCallback((effect: FieldVoiceEffect) => {
    const gate = voiceGateRef.current;
    if (!gate.recording || gate.finishing) return;
    if (effect.kind === 'ask_end') setVoiceAskingEnd(!gate.arming);
    else if (effect.kind === 'end_cancelled' || effect.kind === 'end_confirmed') setVoiceAskingEnd(false);
    const step = searchVoiceStep(effect);
    if (step.run === 'found') {
      // Gleiche Sperre wie die Taste: nicht während der Anfahrt, nicht wenn alle gefunden.
      if (gate.arming || !gate.canMark) { speakVoiceControl('voiceField.notNow'); return; }
      hapticSuccess();
      markObject();
    } else if (step.run === 'finish') {
      if (gate.arming) { speakVoiceControl('voiceField.notNow'); return; }
      finishRef.current();
      return;
    }
    if (step.speakKey) speakVoiceControl(step.speakKey);
  }, [markObject, speakVoiceControl]);
  const voiceControl = useFieldVoiceControl('search', onVoiceEffect);
  // Taschen-Sperre: «Ende» per Sprache öffnet keine Rückfrage, nichts beendet per Tipp.
  const { setEndBlocked: setVoiceEndBlocked } = voiceControl;
  useEffect(() => { setVoiceEndBlocked(pocketLock); }, [pocketLock, setVoiceEndBlocked]);
  // Offene Rückfrage beim Sperren verwerfen (taucht nach dem Entsperren nicht wieder auf).
  if (pocketLock && voiceAskingEnd) setVoiceAskingEnd(false);
  const voicePref = useVoiceControlPreference('search');
  const voiceListening = voiceControl.status === 'listening' || voiceControl.status === 'starting';
  useTrackVoiceAudioSession(voiceOn || voiceListening);
  const { enable: enableVoice, disable: disableVoice } = voiceControl;
  // Hinweis, wenn die Sprachsteuerung aufgibt (zu viele Fehler) oder Rechte fehlen – als Ansage,
  // weil das Handy bei der Absuche oft in der Tasche ist.
  useEffect(() => {
    if (!voicePref.wanted) return;
    if (voiceControl.status === 'error') speakVoiceControl('voiceField.failed');
    else if (voiceControl.status === 'denied') speakVoiceControl('voiceField.denied');
  }, [voiceControl.status, voicePref.wanted, speakVoiceControl]);
  // Gemerkt «an»: während der Absuche wieder einschalten; danach aus.
  useEffect(() => {
    if (!s.recording || finishing) { disableVoice(); return; }
    if (voicePref.wanted && voiceControl.status === 'off') void enableVoice();
  }, [s.recording, finishing, voicePref.wanted, voiceControl.status, enableVoice, disableVoice]);
  const toggleVoiceControl = useCallback(() => {
    hapticTap();
    if (voiceListening) { disableVoice(); voicePref.save(false); speakVoiceControl('voiceField.stopped'); return; }
    voicePref.save(true);
    void enableVoice();
  }, [voiceListening, disableVoice, enableVoice, voicePref, speakVoiceControl]);

  const guardedBack = useCallback(() => {
    if (pocketLock) return;
    handleCancel();
  }, [pocketLock]);

  usePreventRemove(!arming && s.recording, useCallback(() => {
    if (!pocketLock) handleCancel();
  }, [pocketLock]));

  useEffect(() => {
    if (!pendingExit || s.recording) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- vorbestehend seit Production b6ef690f; Logik bewusst unverändert (Fährtenbasis)
    setPendingExit(null);
    router.replace(pendingExit as never);
  }, [pendingExit, router, s.recording]);

  const unlockPocket = useCallback(() => {
    hapticTap();
    setPocketLock(false);
  }, []);

  // Root-Cause-Fix (echtes iPhone Build 43 — Abschnitt 7 des Audits): die
  // bisherige 5×5-Punktlösung neben dem "GPS"-Label war auf realem Gerät
  // praktisch unsichtbar (UX-Fehler, kein Diagnose-Ersatz). Jetzt ein
  // sichtbares Text-Label ("GPS · Gut" statt nur "GPS"), Accuracy UND
  // Qualitätsbewertung bewusst getrennt (Accuracy bleibt der reine Meterwert,
  // Qualität kommt separat aus dem bestehenden Confidence-System) — dieselben
  // i18n-Keys/Label wie bereits in SegmentDetailSheet.tsx/[id].tsx
  // (track.replay.legend.confidence*, alle 5 ANYVO-Sprachen bereits vorhanden,
  // keine neuen Keys nötig).
  const gpsQualityLabelKey: Record<'excellent' | 'good' | 'limited' | 'unreliable', string> = {
    excellent: 'track.replay.legend.confidenceExcellent',
    good:      'track.replay.legend.confidenceGood',
    limited:   'track.replay.legend.confidenceLimited',
    unreliable:'track.replay.legend.confidenceUnreliable',
  };
  const gpsQualityColor = s.gpsQuality
    ? (s.gpsQuality.band === 'excellent' || s.gpsQuality.band === 'good') ? FT.acc
      : s.gpsQuality.band === 'limited' ? FT.warn
      : FT.bad
    : null;
  const gpsLabel = s.gpsQuality ? `GPS · ${t(gpsQualityLabelKey[s.gpsQuality.band] as any)}` : 'GPS';

  // Golden-Reference-Audit Punkt 6: dieselbe konsistente Anzeige auch in der
  // ANSATZ-Phase (vorher nur ein roher ±X m-Text, kein Qualitäts-Band) —
  // reine Zusatz-Anzeige, KEIN neues Accuracy-Gate (approach.armed/
  // maxAccuracyM bleiben exakt wie zuvor die einzigen Bedingungen).
  // getGpsQuality()/die vier existierenden i18n-Keys sind dieselben wie in
  // legen.tsx (track.gpsVeryGood/gpsGood/gpsMedium/gpsPoor).
  const approachQualityBand = approach.accuracy != null ? getGpsQuality(approach.accuracy) : null;
  const approachQualityKey: Record<'sehr-gut' | 'gut' | 'mittel' | 'schwach', string> = {
    'sehr-gut': 'track.gpsVeryGood', 'gut': 'track.gpsGood', 'mittel': 'track.gpsMedium', 'schwach': 'track.gpsPoor',
  };
  const approachQualityColor = approachQualityBand === 'sehr-gut' || approachQualityBand === 'gut' ? FT.acc
    : approachQualityBand === 'mittel' ? FT.warn
    : approachQualityBand === 'schwach' ? FT.warn : FT.muted;
  const approachGpsLabel = approachQualityBand ? `GPS · ${t(approachQualityKey[approachQualityBand] as any)}` : 'GPS';

  // Fährten-Maßstab (reine Anzeige): Fortschritt des (virtuellen) Hundes entlang
  // der Referenz — derselbe dogProgressM wie Hundemarker, Sprachführung und
  // Haptik — gegen die Referenzlänge; nächster offener Gegenstand über seine
  // kanonische Bogenlänge (atM). Keine Luftlinie, keine Rohspur.
  const scaleReadout = !arming && s.recording && !blindSearch ? searchDistanceReadout(s.dogProgressM, s.trackLengthM) : null;
  const nextObject = scaleReadout
    ? nextObjectDistance(snapData.laidObjects.map((o, i) => ({ atM: o.atM, status: s.objectStatuses[i] })), s.dogProgressM)
    : null;

  // Sperrbildschirm/Dynamic Island während der Absuche (iOS, nur Anzeige, gedrosselt).
  useSearchLiveActivity(!arming && s.recording, {
    dogName, currentM: scaleReadout?.currentM ?? null, totalM: scaleReadout?.totalM ?? null,
    distanceM: s.distanceM, found: s.foundObjects, objects: s.totalObjects, elapsedS: s.elapsedS,
  });

  // Hinweis «Nächstes Ereignis» (reine Anzeige): Distanz relativ zur virtuellen
  // Hundeposition (dogProgressM) — derselbe Maßstab wie die Sprachansagen.
  // Off-Track-/Start-/Ende-Banner haben Vorrang.
  const nextEvent = guidanceVisible && !offBanner && !recoveryVisible && !searchStartBanner && !trackEndReached
    ? nextSearchEvents(searchEvents, s.dogProgressM)
    : null;
  const nextEventText = nextEvent
    ? t('track.nextEvent.in', { label: nextEvent.next.label, meters: String(Math.max(1, Math.round(nextEvent.next.distanceM))) })
      + (nextEvent.then ? ` · ${t('track.nextEvent.then', { label: nextEvent.then.label, meters: String(Math.max(1, Math.round(nextEvent.then.gapM))) })}` : '')
    : null;

  const metrics: { value: string; label: string; warn?: boolean }[] = [
    { value: `${Math.round(s.distanceM)} m`, label: `≈ ${metersToSteps(s.distanceM, stepLengthM)} ${t('track.stepsShort')}` },
    { value: `${s.foundObjects}/${s.totalObjects}`, label: t('track.objectsShort') },
    { value: devShown != null ? `${devOff ? '+' : ''}${formatApproxDeviationM(devShown)}` : '—', label: t('track.deviationShort'), warn: devOff },
    { value: s.accuracy != null ? `±${Math.round(s.accuracy)} m` : '—', label: gpsLabel },
  ];

  // GPS-Debug (nur Dev): schlankes gpsDebug → GpsStats fürs PrecisionDebugPanel (nur lesend).
  const dbg = s.gpsDebug;
  const rej = dbg?.rejectedCount ?? 0;
  const gpsDebugStats: GpsStats = {
    rawCount:      s.points.length + rej,
    filteredCount: s.points.length,
    rejectedCount: rej,
    rejectionRate: (s.points.length + rej) > 0 ? rej / (s.points.length + rej) : 0,
    lastAccuracy:  s.accuracy ?? null,
    bestAccuracy:  null,
  };


  return (
    <View className="flex-1 bg-ft-bg">
      <View className="flex-1">
        {/* Karte im Vollbild (neue Live-Ansicht). Inhalt der Karte unverändert.
            Mit Werte-Spalte rechts (breiter Bildschirm) endet die Karte links davon. */}
        <View className="absolute inset-0 bg-[#08100e]" style={frameRight ? { right: frameRight } : undefined}>
          {(view === 'map' || blindSearch) && (
            <TrackingMap
              distractionTracks={distractionTracks}
                  layColor={layColor}
              layPoints={blindSearch ? [] : snapData.laidLatLng} dimLay
              {...(blindSearch ? { startAnchor: snapData.laidLatLng[0] ?? null } : {})}
              runPoints={runPoints} markers={blindSearch ? [] : mapMarkers} segments={blindSearch ? [] : snapData.segments} breaks={breakPts}
              currentPosition={arming ? approach.position : curPos}
              // Feldfehler 26.11.: ungefährer Standort nur blass anzeigen; Karte zeigt Ansatz + Punkt.
              approximatePosition={arming && approxApproach ? { ...approxApproach.position, accuracy: approxApproach.accuracy } : null}
              centerOnTrackWithoutFix
              smartFollow={!arming}
              dogRange={hideLaidOverlays ? null : dogRange}
              laidDone={hideLaidOverlays ? null : laidDone}
              laidNext={hideLaidOverlays ? null : laidNext}
              cornerGlow={hideLaidOverlays ? null : cornerGlow}
              // Pfote als Punkt nur noch in der Blindsuche (dort gibt es weder Linie noch Band).
              // Sonst zeigt das Band den Hundebereich; bei 1 m, am Gegenstand und am Ziel steht nichts davor.
              dogPosition={!arming && blindSearch && s.estimatedDogPosition ? { lat: s.estimatedDogPosition.latitude, lng: s.estimatedDogPosition.longitude } : null}
              follow={follow}
              onToggleFollow={() => setFollow(f => !f)}
              onUserPan={() => setFollow(false)}
              controlsTop={chromeTop + 124}
              searchView={arming ? null : {
                handlerProgressM: s.progressM,
                dogProgressM: s.dogProgressM,
                offTrack: !blindSearch && s.offTrackState === 'off_track',
                topInsetPt: chromeTop + 132,
                bottomInsetPt: frameBottom + mapOverlayLayout.contentBottom + 44,
              }}
            />
          )}
        </View>
        <LiveTopScrim height={chromeTop + 34} />

        {/* Glas-Kopfzeile — unter Dynamic Island/Statusbar. */}
        <View pointerEvents="box-none" className="absolute left-0 right-0 flex-row items-center gap-1.5 px-2.5"
          style={{ top: insets.top + 4, height: LIVE_TOP_BAR_H - 8, zIndex: 40 }}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('common.back')}
            className="w-9 h-9 rounded-full overflow-hidden items-center justify-center"
            onPress={arming
              ? () => router.replace((effectiveId ? `/track/liegen?id=${effectiveId}${dogId ? `&dogId=${dogId}` : ''}` : dogId ? `/track/liegen?dogId=${dogId}` : '/track') as never)
              : guardedBack}
            hitSlop={8}
          >
            <GlassFill radius={18} />
            <Ionicons name="chevron-back" size={18} color={FT.text} />
          </Pressable>
          {arming ? (
            <GlassPill tint="rgba(0,255,204,0.25)" style={{ paddingHorizontal: 10 }}>
              <Ionicons name="locate" size={12} color={FT.acc} />
              <Text className="text-[11px] font-extrabold tracking-[1.4px] text-ft-acc">ANSATZ</Text>
            </GlassPill>
          ) : (
            <GlassPill tint="rgba(255,93,108,0.28)" style={{ paddingHorizontal: 10 }}>
              <RecDot />
              <Text className="text-[11px] font-extrabold tracking-[1.4px] text-[#ffb3ba]">LIVE</Text>
            </GlassPill>
          )}
          <View className="flex-1" />
          <View className="w-9 h-9 rounded-full overflow-hidden items-center justify-center">
            <GlassFill radius={18} />
            <HelpButton topicId="track_search" autoShow={searchGuide.decided && !searchGuide.active} tint={FT.text} size={18} />
          </View>
          {/* T-216: Abstand zum Hund während der Absuche umschalten (1 → 5 → 10 m). */}
          {!arming && s.recording && !blindSearch && (
            <Pressable
              onPress={() => { hapticTap(); const next = nextHandlerDistance(searchHandlerDistanceM); setSearchHandlerDistanceM(next); rememberHandlerDistance(next); }}
              hitSlop={8} accessibilityRole="button"
              accessibilityLabel={t('track.searchHandlerDistanceChange', { meters: String(searchHandlerDistanceM) })}
              className="h-9 px-2.5 rounded-full overflow-hidden flex-row items-center gap-1">
              <GlassFill radius={18} />
              <Ionicons name="paw" size={13} color={FT.acc} />
              <Text className="text-[12px] font-extrabold text-ft-text" style={{ fontVariant: ['tabular-nums'] }}>{searchHandlerDistanceM} m</Text>
            </Pressable>
          )}
          {/* Sprachausgabe an/aus */}
          <Pressable onPress={() => setVoiceOverride(!voiceOn)} hitSlop={8}
            accessibilityRole="switch" accessibilityState={{ checked: voiceOn }}
            accessibilityLabel={t(voiceOn ? 'track.announceOff' : 'track.announceOn')}
            className="w-9 h-9 rounded-full overflow-hidden items-center justify-center">
            <GlassFill radius={18} tint={voiceOn ? 'rgba(0,255,204,0.3)' : undefined} />
            <Ionicons name={voiceOn ? 'volume-high' : 'volume-mute'} size={17} color={voiceOn ? FT.acc : FT.muted} />
          </Pressable>
          {/* Live-Score */}
          <GlassPill style={{ paddingHorizontal: 9, gap: 5 }}>
            <Ionicons name="trophy" size={12} color={FT.acc} />
            <Text className="text-[12px] font-extrabold text-ft-acc" style={{ fontVariant: ['tabular-nums'] }}>{s.score}</Text>
          </GlassPill>
          {/* Karte/Skizze als ein runder Knopf (Tippen wechselt) — passt auch auf kleine Handys. */}
          <ViewToggleButton
            view={view}
            onToggle={() => { hapticTap(); setView(view === 'map' ? 'sketch' : 'map'); }}
            mapLabel={t('track.viewMap')}
            sketchLabel={t('track.viewSketch')}
          />
        </View>

        <View pointerEvents="box-none" style={{ position: 'absolute', left: 0, right: 0, top: chromeTop, zIndex: 38 }}>
          {(runPoints.some(p => p.breakBefore) || snapData.laidPoints.some(p => p.breakBefore)) && (
            <View className="mx-[14px] mb-2 px-3 py-2 rounded-xl bg-black/80" accessibilityLiveRegion="polite">
              <Text className="text-ft-muted text-[12px]">{t('track.continuityNotice')}</Text>
            </View>
          )}
          {s.recording && !!dbg?.rawArchiveError && (
            <View className="mx-[14px] mb-2 px-3 py-2 rounded-xl bg-black/80" accessibilityLiveRegion="polite">
              <Text className="text-ft-warn text-[12px]">{t('track.rawArchiveIncomplete')}</Text>
            </View>
          )}
        </View>

        {/* Rahmen zwischen Kopfzeile und Glas-Panel: Overlays wie bisher in der Kartenkachel. */}
        <View pointerEvents="box-none" style={{ position: 'absolute', left: 0, right: frameRight, top: chromeTop, bottom: frameBottom }}>
          {!arming && s.recording && (
            <Pressable
              accessibilityLabel={pocketLock ? 'Absuche entsperren' : 'Absuche sperren'}
              accessibilityHint={pocketLock ? 'Zum Entsperren gedrückt halten' : 'Sperrt gefährliche Touch-Aktionen'}
              onPress={() => { if (!pocketLock) { hapticTap(); setPocketLock(true); } }}
              className="absolute top-[64px] right-[14px] z-30 w-9 h-9 rounded-full overflow-hidden items-center justify-center"
              style={{ elevation: 30 }}
            >
              <GlassFill radius={18} active={pocketLock} />
              <Ionicons name={pocketLock ? 'lock-closed' : 'lock-open-outline'} size={17} color={pocketLock ? FT.accText : FT.text} />
            </Pressable>
          )}
          {!arming && s.recording && !pocketLock && voiceControl.available && (
            <Pressable
              testID="voice-control-toggle"
              accessibilityRole="switch"
              accessibilityState={{ checked: voiceListening }}
              accessibilityLabel={t(voiceListening ? 'voiceField.toggleOff' : 'voiceField.toggleOn')}
              onPress={toggleVoiceControl}
              className="absolute top-[64px] right-[58px] z-30 w-9 h-9 rounded-full overflow-hidden items-center justify-center"
              style={{ elevation: 30 }}
            >
              <GlassFill radius={18} active={voiceListening} />
              <Ionicons name={voiceListening ? 'mic' : 'mic-outline'} size={17} color={voiceListening ? FT.accText : FT.text} />
            </Pressable>
          )}
          {!(view === 'map' || blindSearch) && (
            <View className="absolute inset-0 bg-[#08100e]"><TrackSketch accent={layColor} points={snapData.laidLatLng} angleMarkers={sketchAngleMarkers} objectMarkers={sketchObjectMarkers} legs={winkel} objects={s.totalObjects} w={360} h={520} progress={1} /></View>
          )}

          {/* Timer (oben links) */}
          <View className="absolute top-[14px] left-[14px] rounded-[20px] overflow-hidden px-4 py-[9px]">
            <GlassFill radius={20} />
            <Text className="text-[28px] text-ft-text font-black" style={{ fontVariant: ['tabular-nums'] }}>{fmtClock(s.elapsedS)}</Text>
            <Text className="text-[8.5px] text-ft-muted font-bold tracking-[1px] uppercase mt-px">{t('track.searchDuration')}</Text>
          </View>

          {/* Hinweise UNTER der Knopfreihe (Sperre/Mikrofon), gestapelt statt übereinander.
              Off-Track: warning dezent (Amber), off_track deutlich (Rot, Symbol pulsiert),
              Recovery kurz positiv (Mint). Reines Feedback — kein Freeze, keine Auto-Pause.
              Fährtenende: persistent, KEIN Auto-Beenden. Nächstes Ereignis: am Platz der
              Banner, unter 6 m mint hervorgehoben. */}
          <LiveHintStack top={HINT_STACK_TOP} testID="search-hint-stack">
            {s.recording && voiceListening && (
              <LiveHint key="voice" align="flex-end" testID="voice-control-status">
                <View accessibilityLiveRegion="polite" className="px-2.5 py-1 rounded-full bg-black/90 border border-ft-line-strong">
                  <Text className="text-ft-text text-[12px]">{`${t('voiceField.listening')}${voiceControl.offline === true ? ' · offline' : ''}`}</Text>
                </View>
              </LiveHint>
            )}
            {offBanner === 'off_track' ? (
              <LiveHint key="off">
                <LiveNotice tone="bad" icon="alert" text={t('track.offTrack')} pulse testID="track-off-banner" />
              </LiveHint>
            ) : offBanner === 'warning' ? (
              <LiveHint key="warn">
                <LiveNotice tone="warn" icon="warning" text={t('track.offTrackWarning')} testID="track-warn-banner" />
              </LiveHint>
            ) : recoveryVisible ? (
              <LiveHint key="back">
                <LiveNotice tone="good" icon="checkmark" text={t('track.backOnTrack')} testID="track-back-banner" />
              </LiveHint>
            ) : null}
            {/* Search Start Acquisition: kurzes Banner zwischen "Jetzt starten" und dem
                eindeutigen Start-Lock (SEEKING_START zeigt hier bewusst nichts). */}
            {searchStartBanner && (
              <LiveHint key="start">
                <LiveNotice tone="info" icon="locate" text={searchStartBanner} />
              </LiveHint>
            )}
            {nextEvent && nextEventText && (
              <LiveHint key="next" align="flex-start" testID="track-next-event">
                <View
                  className={`flex-row items-center gap-2 rounded-[18px] overflow-hidden px-4 py-2.5 ${nextEvent.highlight ? 'border' : ''}`}
                  style={nextEvent.highlight ? { backgroundColor: 'rgba(3,26,22,0.92)', borderColor: FT.acc } : { backgroundColor: 'rgba(12,16,18,0.86)' }}
                >
                  <Ionicons name="arrow-up" size={15} color={FT.acc} />
                  <Text
                    className={`shrink text-[13.5px] font-black ${nextEvent.highlight ? 'text-ft-acc' : 'text-ft-text'}`}
                    style={{ fontVariant: ['tabular-nums'] }}
                    numberOfLines={1}
                  >
                    {nextEventText}
                  </Text>
                </View>
              </LiveHint>
            )}
            {/* Fährtenende erreicht — persistentes Mint-Banner. KEIN Auto-Beenden; der
                Nutzer beendet die Absuche weiterhin bewusst selbst. */}
            {!arming && s.recording && trackEndReached && (
              <LiveHint key="end">
                <LiveNotice tone="good" icon="flag" text={t('track.trackEndReached')} />
              </LiveHint>
            )}
          </LiveHintStack>

          {/* Teilstrecke + Fährten-Maßstab gestapelt über der Metrik-Leiste. */}
          <View style={{ bottom: mapOverlayLayout.contentBottom }} className="absolute left-[14px] right-[14px] gap-2" pointerEvents="none">
          {!arming && currentRunSegment && (
            <View className="rounded-[16px] px-4 py-3 bg-ft-glass border border-ft-glass-line">
              <Text className="text-[10px] text-ft-faint font-bold tracking-[1.2px] uppercase">Teilstrecke</Text>
              <Text className="text-[14px] text-ft-text font-black mt-0.5">{segmentDisplayLabel(currentRunSegment)}</Text>
              <Text className="text-[11px] text-ft-muted font-semibold mt-1">
                Noch ca. {Math.max(0, currentRunSegment.endStep - metersToSteps(s.dogProgressM, stepLengthM))} Schritte
              </Text>
            </View>
          )}
          {/* Fortschritt (Massstab) steht jetzt im Glas-Panel. */}
          </View>

          {/* Hunde-Pill (oben rechts) */}
          <View className="absolute top-[14px] right-[14px] flex-row items-center gap-2 rounded-full overflow-hidden py-1.5 pl-1.5 pr-3">
            <GlassFill radius={999} />
            <View className="w-[26px] h-[26px] rounded-full bg-ft-acc items-center justify-center">
              <Text className="text-[12px] font-extrabold text-ft-acc-text">{(dogName?.[0] ?? '?').toUpperCase()}</Text>
            </View>
            <Text className="text-[12.5px] font-bold text-ft-text">{dogName}</Text>
          </View>

          {/* Werte stehen jetzt im Glas-Panel unten (siehe GlassDetentSheet). */}

          {/* Arming-Overlay: Navigation zum Fährtenansatz. Suchzeit läuft NICHT
              (Recorder ungestartet, Timer 00:00). Start erst per Bestätigung. */}
          {arming && (
            <View className="absolute inset-0 bg-black/55" style={{ top: -chromeTop, paddingTop: chromeTop }}>
              <ScrollView
                showsVerticalScrollIndicator={false}
                contentContainerStyle={{ flexGrow: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 32, paddingVertical: 24 }}
              >
              <FirstTrackGuideCard guide={searchGuide} steps={FIRST_SEARCH_GUIDE} counterKey="help.firstSearchCounter"
                style={{ alignSelf: 'stretch', marginBottom: 16 }} />
              <View style={{ alignSelf: 'stretch', marginBottom: 16 }}>
                <VoiceControlCard mode="search" value={voicePref.wanted === true} onChange={voicePref.save} offline={voiceControl.offline}
                  available={voiceControl.available} testID="search-voice-card" />
              </View>
              <View className="items-center gap-2">
                <View className="w-[62px] h-[62px] rounded-full items-center justify-center border-2 border-[rgba(0,255,204,0.4)] bg-ft-acc-dim mb-1">
                  <Ionicons name="locate" size={26} color={FT.acc} />
                </View>
                <Text className="text-[13px] font-bold text-ft-text text-center leading-[19px] max-w-[280px]">{t('track.searchApproachHint')}</Text>
                <Text className="text-[48px] font-black text-ft-text mt-1" style={{ fontVariant: ['tabular-nums'] }}>
                  {approach.distanceM != null ? `${approach.distanceM.toFixed(1)} m`
                    : approxApproach ? `≈ ${Math.round(approxApproach.distanceM)} m` : '– m'}
                </Text>
                <Text className="text-[9px] text-ft-muted font-bold tracking-[1.4px] uppercase">Distanz zum Ansatz</Text>
                {/* Status: Distanz + gemeldete GPS-Genauigkeit (keine falsche cm-Präzision). */}
                <View className="flex-row items-center gap-2 mt-3 px-3 py-1.5 rounded-full bg-white/5 border border-ft-line">
                  {approach.armed ? (
                    <>
                      <Ionicons name="checkmark-circle" size={13} color={FT.acc} />
                      <Text className="text-[12px] font-bold text-ft-acc">{t('track.searchApproachReached')}</Text>
                    </>
                  ) : approach.withinRadius ? (
                    <>
                      <Ionicons name="ellipse-outline" size={13} color={FT.acc} />
                      <Text className="text-[12px] font-bold text-ft-acc">
                        {approach.accuracy != null ? `${t('track.gpsStabilizing')} … ±${Math.round(approach.accuracy)} m` : t('track.gpsStabilizing')}
                      </Text>
                    </>
                  ) : approach.accuracy == null ? (
                    <>
                      <Ionicons name="navigate" size={13} color={FT.muted} />
                      <Text className="text-[12px] font-bold text-ft-muted">
                        {approxApproach ? t('track.searchApproachApproximate') : 'GPS wird gesucht…'}
                      </Text>
                    </>
                  ) : approach.accuracy > DEFAULT_APPROACH_CONFIG.maxAccuracyM ? (
                    <>
                      <Ionicons name="warning-outline" size={13} color={FT.warn} />
                      <Text className="text-[12px] font-bold text-ft-warn">
                        GPS wird stabilisiert … ±{Math.round(approach.accuracy)} m
                      </Text>
                    </>
                  ) : (
                    <>
                      <Ionicons name="navigate" size={13} color={FT.muted} />
                      <Text className="text-[12px] font-bold text-ft-muted">
                        {approach.distanceM != null ? `Startpunkt ${Math.round(approach.distanceM)} m entfernt · ` : ''}GPS ±{Math.round(approach.accuracy)} m
                      </Text>
                    </>
                  )}
                </View>
                {/* Konsistentes GPS-Qualitäts-Band (Punkt 6 des Audits) — unabhängig
                    vom obigen Status-Text immer sichtbar, solange eine Genauigkeit
                    gemeldet ist. Reine Anzeige, kein zusätzliches Gate. */}
                {approach.accuracy != null && (
                  <Text className="text-[10.5px] font-bold mt-1.5" style={{ color: approachQualityColor }}>
                    {approachGpsLabel}
                  </Text>
                )}
                {/* Abstand Hundeführer ↔ Hund: bestimmt die virtuelle Hundeposition
                    (1/5/10 m entlang der Fährte) für hundebezogene Ansagen. Default 5 m. */}
                <Text className="text-[9px] text-ft-muted font-bold tracking-[1.4px] uppercase mt-4">{t('track.searchHandlerDistanceLabel')}</Text>
                <View className="flex-row gap-2 mt-1.5">
                  {HANDLER_DISTANCES_M.map(d => {
                    const on = searchHandlerDistanceM === d;
                    return (
                      <Pressable
                        key={d}
                        accessibilityLabel={t('track.searchHandlerDistanceOption', { meters: String(d) })}
                        onPress={() => { setSearchHandlerDistanceM(d); rememberHandlerDistance(d); }}
                        className={`px-6 py-2.5 rounded-[14px] border ${on ? 'bg-ft-acc-dim border-[rgba(0,255,204,0.55)]' : 'bg-white/5 border-ft-line'}`}
                      >
                        <Text className={`text-[14px] font-black ${on ? 'text-ft-acc' : 'text-ft-text'}`}>{d} m</Text>
                      </Pressable>
                    );
                  })}
                </View>
                {/* Manueller Start (RC-2): immer verfügbar, wenn noch nicht gestartet. */}
                <Pressable
                  accessibilityLabel={t('track.searchStartNow')}
                  accessibilityHint={t('track.searchStartHint')}
                  onPress={handleManualStart}
                  className="flex-row items-center justify-center gap-2 mt-4 px-6 py-3 rounded-[16px] bg-ft-acc"
                >
                  <Ionicons name="play" size={16} color={FT.accText} />
                  <Text className="text-[14px] font-black text-ft-acc-text">{t('track.searchStartNow')}</Text>
                </Pressable>
              </View>
              </ScrollView>
            </View>
          )}
        </View>

        {/* Glas-Panel (nicht beim Weg zum Ansatz): Werte + Steuerung. Klein = Kurzwerte,
            mittel/gross = Suchdauer, Fortschritt, Werte. Die Knöpfe sind in jeder Höhe da
            und rufen dieselben Funktionen auf wie bisher. */}
        {!arming && (
        <GlassDetentSheet
          testID="search-live-sheet"
          detent={sheetDetent === 'large' ? 'medium' : sheetDetent}
          onDetent={d => setSheetDetent(d === 'large' ? 'medium' : d)}
          moreLabel={lt('sheetMore')}
          lessLabel={lt('sheetLess')}
          bottomInset={insets.bottom}
          onHeight={setSheetHeight}
          style={[{ paddingHorizontal: 12 }, sidePanel && { left: sidePanel.left, right: 8 }]}
        >
          {sheetDetent === 'small' ? (
            <View className="flex-row items-baseline justify-between px-1.5 mb-2.5">
              <Text className="text-[20px] font-black text-ft-text" style={{ fontVariant: ['tabular-nums'] }}>
                {scaleReadout ? `${scaleReadout.currentM} / ${scaleReadout.totalM} m` : metrics[0].value}
              </Text>
              <Text className={`text-[13px] font-extrabold ${metrics[2].warn ? 'text-ft-warn' : 'text-ft-muted'}`} style={{ fontVariant: ['tabular-nums'] }}>
                {`${metrics[1].value} ${metrics[1].label} · ${metrics[2].value}`}
              </Text>
            </View>
          ) : (
            <>
              <View className="flex-row items-end justify-between px-1.5">
                <View>
                  <Text className="text-[9.5px] font-extrabold tracking-[1.1px] uppercase text-ft-muted">{t('track.searchDuration')}</Text>
                  <Text className="text-[40px] leading-[44px] font-black text-ft-text" style={{ fontVariant: ['tabular-nums'] }}>{fmtClock(s.elapsedS)}</Text>
                </View>
                {scaleReadout && (
                  <View testID="distance-scale-readout" className="items-end pb-1.5">
                    <Text className="text-[18px] font-black text-ft-text" style={{ fontVariant: ['tabular-nums'] }}>
                      {t('track.scale.progress', { current: String(scaleReadout.currentM), total: String(scaleReadout.totalM) })}
                    </Text>
                    <Text className="text-[11px] font-bold text-ft-muted" style={{ fontVariant: ['tabular-nums'] }} numberOfLines={1}>
                      {nextObject ? t('track.scale.nextObject', { meters: String(Math.max(1, Math.round(nextObject.distanceM))) }) : lt('progress')}
                    </Text>
                  </View>
                )}
              </View>
              {scaleReadout && scaleReadout.totalM > 0 && (
                <View className="h-1.5 rounded-full bg-white/10 mx-1.5 mt-2 overflow-hidden">
                  <View className="h-1.5 rounded-full bg-ft-acc" style={{ width: `${Math.min(100, Math.max(0, (scaleReadout.currentM / scaleReadout.totalM) * 100))}%` }} />
                </View>
              )}
              <View className="flex-row gap-1.5 mt-2.5 mb-2.5">
                {metrics.map((mm, i) => (
                  <LiveTile key={i} label={mm.label} value={mm.value} warn={mm.warn}
                    labelColor={mm.label.startsWith('GPS') && gpsQualityColor ? gpsQualityColor : undefined} />
                ))}
              </View>
            </>
          )}
        <View className="flex-row gap-2">
          <Pressable
            className="flex-1 h-[60px] rounded-[20px] items-center justify-center gap-[3px] bg-white/10 border border-ft-line-strong"
            style={(arming || s.foundObjects >= s.totalObjects) ? { opacity: 0.45 } : undefined}
            onPress={() => { hapticSuccess(); s.markObject(); }} disabled={arming || s.foundObjects >= s.totalObjects}
          >
            <Ionicons name="flag" size={20} color={FT.text} />
            <Text className="text-[10.5px] font-extrabold text-ft-text">{t('track.object')}</Text>
          </Pressable>
          {/* T-213: Fährtenverlust des Hundes melden / wieder auf der Fährte (das Handy sieht den Hund nicht). */}
          <Pressable
            className="flex-1 h-[60px] rounded-[20px] items-center justify-center gap-[3px] bg-white/10 border border-ft-line-strong"
            style={arming ? { opacity: 0.45 } : s.manualLossActive ? { borderColor: FT.warn, backgroundColor: 'rgba(255,181,71,0.16)' } : undefined}
            onPress={() => { hapticTap(); s.toggleManualLoss(); }} disabled={arming}
            accessibilityRole="button" accessibilityState={{ selected: s.manualLossActive }}
            accessibilityLabel={t(s.manualLossActive ? 'track.lossEndA11y' : 'track.lossStartA11y')}
          >
            <Ionicons name={s.manualLossActive ? 'checkmark-circle' : 'help-buoy'} size={20} color={s.manualLossActive ? FT.warn : FT.text} />
            <Text className="text-[10.5px] font-extrabold text-ft-text" numberOfLines={1} adjustsFontSizeToFit>{t(s.manualLossActive ? 'track.lossEnd' : 'track.lossStart')}</Text>
          </Pressable>
          {/* T-222: Abkürzung des Hundes melden — im GPS nicht sicher erkennbar, nur der Mensch sieht sie. */}
          <Pressable
            className="flex-1 h-[60px] rounded-[20px] items-center justify-center gap-[3px] bg-white/10 border border-ft-line-strong"
            style={arming ? { opacity: 0.45 } : undefined}
            onPress={() => { hapticTap(); s.markShortcut(); }} disabled={arming}
            accessibilityRole="button"
            accessibilityLabel={t('track.shortcutA11y')}
            accessibilityValue={s.shortcutCount > 0 ? { text: t('track.shortcutCount', { count: s.shortcutCount }) } : undefined}
          >
            <Ionicons name="git-merge-outline" size={20} color={FT.text} />
            <Text className="text-[10.5px] font-extrabold text-ft-text" numberOfLines={1} adjustsFontSizeToFit>
              {s.shortcutCount > 0 ? `${t('track.shortcut')} · ${s.shortcutCount}` : t('track.shortcut')}
            </Text>
          </Pressable>
          <HoldToStopButton
            onStop={handleFinish}
            disabled={finishing || arming}
            busy={finishing}
            label={t('track.evaluate')}
            containerClassName="h-[60px] rounded-[20px]"
            containerStyle={{ flex: 1.3 }}
          />
        </View>
        </GlassDetentSheet>
        )}
      </View>

      <VoiceEndConfirm visible={voiceAskingEnd && s.recording && !finishing && !pocketLock} title={t('voiceEnd.title.search')}
        onConfirm={() => { setVoiceAskingEnd(false); voiceControl.cancelPendingEnd(); finishRef.current(); }}
        onCancel={() => { setVoiceAskingEnd(false); voiceControl.cancelPendingEnd(); }} />
      <PocketLockOverlay
        visible={pocketLock && !arming && s.recording}
        duration={fmtClock(s.elapsedS)}
        distanceM={`${Math.round(s.distanceM)} m`}
        onUnlock={unlockPocket}
        onStop={handleFinish}
        label={t('track.evaluate')}
      />

      {SHOW_GPS_DEBUG && (
        <PrecisionDebugPanel
          engineLabel={dbg?.source === 'native' ? 'native' : 'expo'}
          stats={gpsDebugStats}
          status={null}
          phase="recording"
          isNativePrecision={dbg?.source === 'native'}
          provider={dbg?.provider ?? null}
          nativeAvailable={dbg?.isNativeAvailable ?? null}
          rawGnssAvailable={dbg?.rawGnssSupported ?? null}
          rawPointCount={s.points.length}
          devMode
        />
      )}
    </View>
  );
}
