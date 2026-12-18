import { trackUsage } from '@/lib/usageStats';
import { isScoredObject } from '@/features/tracking/utils/objectMarkers';
import { alertZughundBusy, isZughundRunActive } from '@/features/zughund/recordingLock';
import { alertGassiBusy, isGassiWalkActive } from '@/features/gassi/lock';
import { countLaidCorners } from '@/features/tracking/utils/specialAngleGeometry';
import { DistractionEntry } from '@/features/tracking-distractions/DistractionEntry';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, AppState, Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, usePreventRemove, useRouter } from 'expo-router';
import { LIEGEZEIT_KEEP_AWAKE_MS, useKeepAwakeBriefly } from '@/features/tracking/hooks/useKeepAwakeBriefly';
import { FT } from '@/constants/colors';
import { useT } from '@/i18n';
import { useTrackingStore, type MarkerMaterial } from '@/features/tracking/store/trackingStore';
import { useActiveFaehrten } from '@/features/tracking/store/activeFaehrten';
import { loadPending } from '@/features/tracking/store/trackPersist';
import { restingElapsedSeconds, isRestingRecovery } from '@/features/tracking/store/restingTime';
import { startLiegezeitNotification, updateLiegezeitNotification, endLiegezeitNotification } from '@/features/tracking/native/liegezeitNotification';
import { cancelLayReminder, scheduleLayReminder } from '@/features/tracking/native/liegezeitReminder';
import { loadDogTrackSettingsForCurrentUser } from '@/features/tracking/dogTrackSettings/currentUser';
import { setTrackLyingTime, getTrackSessionDogName } from '@/features/tracking/services/trackService';
import { recordTrackCancelled } from '@/features/tracking/services/trackRecoveryService';
import { resolveRestingCancelTarget } from '@/features/tracking/store/trackRecovery';
import { RestingLeaveDialog } from '@/features/tracking/components/RestingLeaveDialog';
import { matchesRestingIdentity, resolveRestingIdentity, type RestingIdentity } from '@/features/tracking/store/restingIdentity';
import { getLocalTrainingSessionById } from '@/features/training/repositories/localTrainingRepository';
import { resolveDogDisplayName } from '@/features/tracking/services/dogDisplayName';
import {
  TRACK_SEGMENT_COLORS,
  actualSegmentSteps,
  segmentDisplayLabel,
  type TrackSegment,
} from '@/features/tracking/utils/trackSegments';
import { STACK_SCREEN_EDGES } from '@/lib/safeAreaEdges';

// Liegezeit als h:mm:ss (ab 1 h) bzw. mm:ss — die Fährte kann Stunden reifen.
function fmtAge(sec: number) {
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  const mm = String(m).padStart(2, '0'), ss = String(s).padStart(2, '0');
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

// WARTEPHASE zwischen Legen und Absuche: die gelegte Fährte „reift". Ein Timer
// zählt die Liegezeit ab `layFinishedAt` hoch; der Nutzer startet die Absuche
// per Knopf. Die gemessene Liegezeit (Minuten) wird auf der Session gespeichert.
// Der Lege-Store bleibt unangetastet, damit die Absuche ihn snapshotten kann.
function materialLabel(material: MarkerMaterial | null | undefined): string {
  switch (material) {
    case 'holz':     return 'Holz';
    case 'duebel':   return 'Dübel · Joker';
    case 'ball':     return 'Ball · Joker';
    case 'gummi':    return 'Gummi';
    case 'stoff':    return 'Stoff';
    case 'filz':     return 'Filz';
    case 'leder':    return 'Leder';
    case 'plastik':  return 'Plastik';
    case 'metall':   return 'Metall';
    case 'teppich':  return 'Teppich';
    case 'diverses': return 'Divers';
    default:         return 'Ohne Material';
  }
}

// Kennzahlen der gelegten Fährte für die Zusammenfassung.
function summarize(st: { distanceMeters: number; markers: { type: string; material?: MarkerMaterial | null }[]; segments?: TrackSegment[] }) {
  const objects = st.markers.filter(isScoredObject);
  const completedSegments = (st.segments ?? []).filter(s => s.status === 'completed').sort((a, b) => a.startStep - b.startStep);
  return {
    distanceM: Math.round(st.distanceMeters),
    winkel:    countLaidCorners(st.markers),
    objekte:   objects.length,
    materials: objects.map((m, i) => ({ index: i + 1, label: materialLabel(m.material) })),
    segments:  completedSegments,
  };
}

// Identität ZUERST eindeutig auflösen (Benachrichtigung/Live Activity liefern nur die sessionId):
// nie den „jüngsten" Puffer irgendeines Hundes. Unklar → verständlicher Hinweis statt falscher Fährte.
export default function TrackLiegenScreen() {
  const { id, dogId } = useLocalSearchParams<{ id?: string; dogId?: string }>();
  const [identity, setIdentity] = useState<RestingIdentity | null>(() =>
    id ? null : resolveRestingIdentity({ routeSessionId: id, routeDogId: dogId, sessionDogId: undefined }));
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- vorbestehend seit Production 2f7a1e7f; Logik bewusst unverändert
    if (!id) { setIdentity(resolveRestingIdentity({ routeSessionId: id, routeDogId: dogId, sessionDogId: undefined })); return; }
    let alive = true;
    setIdentity(null);
    getLocalTrainingSessionById(id)
      .then(row => { if (alive) setIdentity(resolveRestingIdentity({ routeSessionId: id, routeDogId: dogId, sessionDogId: row?.dog_id ?? null })); })
      .catch(() => { if (alive) setIdentity(resolveRestingIdentity({ routeSessionId: id, routeDogId: dogId, sessionDogId: null })); });
    return () => { alive = false; };
  }, [id, dogId]);
  if (!identity) {
    return (
      <View className="flex-1 bg-ft-bg items-center justify-center" testID="resting-identity-loading">
        <ActivityIndicator color={FT.acc} />
      </View>
    );
  }
  if (!identity.ok) return <RestingIdentityMissing />;
  return <TrackLiegenContent id={identity.sessionId ?? undefined} dogId={identity.dogId} />;
}

function RestingIdentityMissing() {
  const router = useRouter();
  const { t } = useT();
  return (
    <View className="flex-1 bg-ft-bg items-center justify-center px-8 gap-4" testID="resting-identity-missing">
      <Ionicons name="help-circle-outline" size={40} color={FT.muted} />
      <Text className="text-[18px] text-ft-text font-extrabold text-center">{t('track.continuation.identityTitle')}</Text>
      <Text className="text-[14px] text-ft-muted text-center">{t('track.continuation.identityText')}</Text>
      <Pressable
        accessibilityRole="button"
        onPress={() => router.replace('/track' as never)}
        className="mt-2 px-5 py-3 rounded-[14px] bg-ft-acc"
        testID="resting-identity-overview"
      >
        <Text className="text-[15px] font-extrabold text-ft-acc-text">{t('track.continuation.toOverview')}</Text>
      </Pressable>
    </View>
  );
}

function TrackLiegenContent({ id, dogId }: { id?: string; dogId: string }) {
  const router = useRouter();
  const { t } = useT();
  // Bildschirm nur die ersten 2 Minuten wach halten (Akku). Die Liegezeit zählt über Zeitstempel
  // weiter, auch gesperrt; Sperrbildschirm-Anzeige und Liegezeit-Erinnerung bleiben (Entscheid 18.12.).
  useKeepAwakeBriefly('liegezeit', LIEGEZEIT_KEEP_AWAKE_MS);

  // Offener Verlassen-Dialog mit der von Expo Router gelieferten repeat-Funktion
  // (null = zu). repeat() hebt die Sperre auf und wiederholt die blockierte Navigation.
  const [leave, setLeave] = useState<{ repeat: () => void } | null>(null);
  const [allowLeave, setAllowLeave] = useState(false);   // true ⇒ beabsichtigte Navigation (Absuche / bestätigt)

  // Store hat die gelegte Fährte noch → sofort die zeitstempelbasierte Liegezeit-
  // Basis (layStartedAt, Fallback layFinishedAt) nutzen. Sonst (App wurde in der
  // Liegezeit gekillt) unten aus dem Offline-Puffer wiederherstellen.
  // Registry-Eintrag dieses Hundes (falls die Fährte gezielt wiederöffnet wird):
  // liefert die korrekte Liegezeit-Basis auch dann, wenn der Aufnahme-Store gerade
  // einen ANDEREN Hund hält (mehrere gleichzeitig liegende Fährten).
  const identity = { sessionId: id ?? null, dogId };
  const regCandidate = useActiveFaehrten.getState().get(dogId);
  const regEntry = matchesRestingIdentity(identity, regCandidate) ? regCandidate : null;
  // Registry-Beleg für Puffer/Store ohne eigene sessionId (frisch gelegte Fährte, siehe belongsToSession).
  const regSessionId = regEntry?.sessionId ?? null;
  // Store nur, wenn er GENAU diese Fährte hält (sonst zeigte die erste Anzeige kurz einen anderen Hund).
  const st0 = useTrackingStore.getState();
  const hasStore = matchesRestingIdentity(identity, { dogId: st0.dogId, sessionId: st0.currentSessionId }, regSessionId)
    && (st0.trackPoints.length > 0 || st0.layStartedAt != null);
  const [unresolved, setUnresolved] = useState(false);   // vorgegebene Session lokal nicht ladbar → keine Ersatzanzeige
  // Expo Router SDK 58: beforeRemove wurde entfernt. usePreventRemove blockiert die
  // Entfernung; repeat() setzt die Sperre zurück und wiederholt exakt die blockierte
  // Aktion. Direktes navigation.dispatch() würde erneut blockiert (Endlosschleife/Absturz).
  const disableLeavePrevention = usePreventRemove(!unresolved && !allowLeave, ({ repeat }) => {
    setLeave({ repeat });
  });
  const [startMs, setStartMs] = useState<number | null>(() =>
    regEntry?.layStartedAt != null ? regEntry.layStartedAt
    : hasStore ? (useTrackingStore.getState().layStartedAt ?? useTrackingStore.getState().layFinishedAt ?? Date.now())
    : null);
  const [now, setNow] = useState(Date.now());
  const [dogName, setDogName] = useState('Hund');
  // Live Activity: Name GENAU dieses Hundes (über dogId). undefined = noch nicht aufgelöst → Activity
  // wartet (kurz), damit sie nicht mit einem Platzhalter startet; null = unbekannt → neutrale Beschriftung.
  const [activityDogName, setActivityDogName] = useState<string | null | undefined>(undefined);
  // Identität der Live Activity DIESER Fährte (Start und Ende nutzen exakt dieselbe dogId + sessionId).
  const activityIdentity = () => ({ dogId, sessionId: id ?? regSessionId ?? useTrackingStore.getState().currentSessionId ?? null });
  const activityLabels = () => ({
    lying: t('track.liveActivity.lying'), since: t('track.liveActivity.since'), fallbackTitle: t('track.liveActivity.fallbackTitle'),
  });
  const [starting, setStarting] = useState(false);
  const saveState = useTrackingStore(s => s.saveState);   // Hintergrund-Speicherung nach „Stoppen"
  const [summary, setSummary] = useState<ReturnType<typeof summarize> | null>(() =>
    hasStore ? summarize(useTrackingStore.getState())
    : regEntry ? { distanceM: regEntry.distanceMeters, winkel: regEntry.winkelCount, objekte: regEntry.objektCount, materials: [], segments: [] }
    : null);

  // Recovery / Wiederöffnen (EINMAL beim Betreten). Zwei Fälle:
  //  a) Vorwärts-Flow: der Aufnahme-Store hält bereits DIESEN Hund → nichts laden.
  //  b) Anderer Hund im Store ODER App-Kill (Store leer): die gelegte Fährte DIESES
  //     Hundes aus seinem eigenen Puffer-Slot (dog_id) zurückspielen — sonst würde
  //     die Absuche die falsche Spur verwenden. Zeit bleibt zeitstempelbasiert.
  useEffect(() => {
    let alive = true;
    const st = useTrackingStore.getState();
    const storeHasThisTrack = matchesRestingIdentity(identity, { dogId: st.dogId, sessionId: st.currentSessionId }, regSessionId);
    if (storeHasThisTrack && (st.trackPoints.length > 0 || st.layStartedAt != null)) return;   // (a)
    // Nur der EIGENE Slot dieses Hundes (dogId ist jetzt immer eindeutig) — nie der jüngste
    // Puffer eines anderen Hundes; bei vorgegebener Session nur genau diese Session.
    loadPending(dogId).then(p => {
      if (!alive) return;
      if (id && !matchesRestingIdentity(identity, p, regSessionId)) { setUnresolved(true); return; }
      if (p && (isRestingRecovery(p) || p.trackPoints.length > 0)) {
        useTrackingStore.getState().restorePending(p);   // KEINE neue sessionId, Status bleibt; setzt dogId
        setStartMs(p.layStartedAt ?? p.layFinishedAt ?? Date.now());
        setSummary(summarize(p));
      } else if (startMs == null) {
        setStartMs(Date.now());   // nichts wiederherstellbar → Timer ab jetzt
        setSummary({ distanceM: 0, winkel: 0, objekte: 0, materials: [], segments: [] });
      }
    });
    return () => { alive = false; };
    // Einmal beim Betreten (dogId ist pro Screen stabil).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dogId]);

  // EIN Interval nur für die Anzeige (keine Zähllogik). Zeit kommt aus Date.now().
  useEffect(() => {
    const iv = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(iv);
  }, []);

  // AppState: bei Rückkehr in den Vordergrund SOFORT aus Date.now() neu berechnen
  // (JS-Timer kann im Hintergrund pausiert haben) und die System-Anzeige auffrischen.
  // Kein zweites Interval.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => {
      if (s !== 'active') return;
      setNow(Date.now());
      if (startMs != null && useTrackingStore.getState().sessionStatus === 'resting') {
        void updateLiegezeitNotification({ ...activityIdentity(), dogName: activityDogName ?? null, startedAt: startMs }, activityLabels());
      }
    });
    return () => sub.remove();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [startMs, activityDogName, id]);

  useEffect(() => {
    let alive = true;
    resolveDogDisplayName(dogId).then(n => { if (!alive) return; setActivityDogName(n); if (n) setDogName(n); });
    return () => { alive = false; };
  }, [dogId]);
  useEffect(() => { if (id) getTrackSessionDogName(id).then(r => { if (r.data) setDogName(r.data); }); }, [id]);

  // P4: systemnahe Liegezeit-Anzeige (Android-Notification / iOS Live Activity) starten,
  // solange status='resting'. Kein GPS/Standort. Beendet wird sie bei Absuche/Abbruch.
  const sessionStatus = useTrackingStore(s => s.sessionStatus);
  // Zeitbasis = startMs (derselbe persistierte Liegezeit-Beginn wie die Anzeige oben), nie „jetzt" beim Start.
  useEffect(() => {
    if (startMs == null || sessionStatus !== 'resting' || activityDogName === undefined) return;
    void startLiegezeitNotification({ ...activityIdentity(), dogName: activityDogName, startedAt: startMs }, activityLabels());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [startMs, sessionStatus, activityDogName, id]);

  // Liegezeit-Erinnerung aus den Fährten-Einstellungen des Hundes (best-effort, eine pro Hund).
  // Einstellungen werden erst hier nachgeladen (der Screen bleibt frei von der Supabase-Initialisierung).
  useEffect(() => {
    if (startMs == null || sessionStatus !== 'resting') return;
    let alive = true;
    void loadDogTrackSettingsForCurrentUser(dogId).then(settings => {
      if (!alive || useTrackingStore.getState().sessionStatus !== 'resting') return;
      const reminderMin = settings.layReminderMin ?? null;
      if (!reminderMin) { void cancelLayReminder(dogId); return; }
      const body = t('track.layReminderBody', { minutes: reminderMin });
      void scheduleLayReminder({ dogId, sessionId: id ?? null, startedAt: startMs, minutes: reminderMin,
        title: t('track.layReminderTitle'), body: activityDogName ? `${activityDogName}: ${body}` : body });
    });
    return () => { alive = false; };
  }, [startMs, sessionStatus, dogId, id, activityDogName, t]);

  const elapsedS = restingElapsedSeconds(startMs, now);

  const startSearch = async () => {
    if (starting || startMs == null) return;   // erst starten, wenn Liegezeit-Start feststeht
    // Sperre: Absuche nicht parallel zu einem Zughund-Lauf aufzeichnen (rein lesend).
    if (await isZughundRunActive()) { alertZughundBusy(router); return; }
    if (await isGassiWalkActive()) { alertGassiBusy(router); return; }
    setStarting(true);
    void trackUsage('feature_used', 'track_search', { oncePerDay: true });   // Nutzungsstatistik, nur mit Einwilligung
    void endLiegezeitNotification(activityIdentity());   // Liegezeit-Anzeige DIESER Fährte entfernen (Übergang → Absuche)
    void cancelLayReminder(dogId);
    const minutes = Math.max(0, Math.round((Date.now() - startMs) / 60000));
    if (id) await setTrackLyingTime(id, minutes).catch(() => {});
    // Bewusst KEIN Statuswechsel auf 'searching' hier: die Suchzeit startet erst am
    // Fährtenansatz (Arming im Run-Screen). Bis dahin bleibt die Fährte 'resting'.
    // SDK 58: beabsichtigte Navigation zuerst freigeben, sonst blockiert usePreventRemove sie.
    setAllowLeave(true);
    disableLeavePrevention();
    router.replace((id ? `/track/run?id=${id}&dogId=${dogId}` : `/track/run?dogId=${dogId}`) as never);
  };

  // ── Abbruchschutz: kein stiller Abbruch bei Back/Swipe/Header-Back ──
  // „Im Hintergrund weiterlaufen" verlässt nur den Screen: Liegezeit, Benachrichtigung/Live Activity,
  // Registry und Puffer bleiben unverändert — die Fährte bleibt offen und über „Fährte fortsetzen" erreichbar.
  const keepRunningInBackground = (repeat: () => void) => {
    setLeave(null);
    setAllowLeave(true);
    repeat();   // hebt die SDK-58-Sperre auf und wiederholt die blockierte Navigation
  };
  // Endgültiger Abbruch: separate, destruktive Aktion mit ehrlicher Folge. Auslösung per Touch nur über
  // 1,5-s-Hold im Dialog (der Hold IST die bewusste Bestätigung). Bedienungshilfen (VoiceOver/TalkBack)
  // können nicht halten → „Aktivieren" öffnet stattdessen diese ausdrückliche Bestätigung.
  const confirmFinalAbort = (repeat: () => void) => {
    setLeave(null);
    Alert.alert(t('track.continuation.finalAbortTitle'), t('track.continuation.finalAbortText'), [
      { text: t('track.continuation.no'), style: 'cancel' },   // Event ist bereits verhindert → auf dem Screen bleiben
      { text: t('track.continuation.finalAbortConfirm'), style: 'destructive', onPress: () => performFinalAbort(repeat) },
    ]);
  };
  // Die bestehende endgültige Abbruchlogik (unverändert) — nur noch nach Hold bzw. Bestätigung erreichbar.
  function performFinalAbort(repeat: () => void) {
    setLeave(null);
    // Nur die Fährte DIESES Screens beenden: der Store wird nur mitgeändert, wenn er zu ihr
    // gehört (Deep-Link ohne dogId kann die Fährte eines anderen Hundes im Store halten).
    const st = useTrackingStore.getState();
    const target = resolveRestingCancelTarget({
      routeSessionId: id, routeDogId: dogId, storeSessionId: st.currentSessionId, storeDogId: st.dogId,
      registrySessionId: useActiveFaehrten.getState().get(dogId)?.sessionId ?? null,
    });
    if (target.cancelStore) st.setSessionStatus('cancelled');   // status='cancelled', sofort persistiert
    // Registry: nur den Eintrag DIESER Fährte entfernen (nie eine andere offene Fährte des Hundes).
    const reg = useActiveFaehrten.getState().get(dogId);
    if (reg && (!target.sessionId || reg.sessionId === target.sessionId)) useActiveFaehrten.getState().remove(dogId);
    // Abbruch dauerhaft lokal vermerken (best-effort, offline, nicht blockierend):
    // die Recovery bietet diese Fährte danach nur noch über „Fährte wieder öffnen" an.
    void recordTrackCancelled(target.sessionId, target.dogId, 'resting_abort');
    // NEWBIE: eine nie abgesuchte Fährte gibt das Monatskontingent zurück (Server prüft:
    // eigene Fährte, keine Absuche). Best-effort; Premium hat keine Buchung.
    // Erst bei Bedarf laden: hält den Liegezeit-Screen frei von der Supabase-Initialisierung.
    if (target.sessionId) {
      try {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const m = require('@/services/quotaService') as typeof import('@/services/quotaService');
        void m.releaseNewbieQuota('track', target.sessionId);
      } catch { /* best-effort: Buchung bleibt wie bisher */ }
    }
    void endLiegezeitNotification({ dogId: target.dogId ?? dogId, sessionId: target.sessionId });   // nur DIESE Activity (cancelled)
    void cancelLayReminder(target.dogId ?? dogId);
    setAllowLeave(true);
    repeat();   // hebt die SDK-58-Sperre auf und wiederholt die blockierte Navigation
  }

  // Vorgegebene Session nicht (mehr) lokal ladbar: keine Ersatzanzeige, Verlassen ohne Abbruch-Dialog
  // (usePreventRemove ist dann bereits über !unresolved deaktiviert).
  if (unresolved) return <RestingIdentityMissing />;

  return (
    <View className="flex-1 bg-ft-bg">
      <SafeAreaView edges={STACK_SCREEN_EDGES} className="flex-1">
        {/* Top-Bar */}
        <View className="flex-row items-center gap-3 px-[18px] pb-[10px]">
          <Pressable className="w-9 h-9 rounded-[11px] border border-ft-line-strong bg-white/5 items-center justify-center" onPress={() => router.replace('/track' as never)} hitSlop={8}>
            <Ionicons name="chevron-back" size={18} color={FT.text} />
          </Pressable>
          <Text className="text-[15px] font-extrabold text-ft-text">{t('track.lyingTime')}</Text>
          {saveState === 'saving' && (
            <View className="flex-row items-center gap-1.5 ml-auto px-2.5 py-1 rounded-full bg-white/5 border border-ft-line">
              <Ionicons name="cloud-upload-outline" size={12} color={FT.muted} />
              <Text className="text-[10px] font-bold text-ft-muted">{t('track.saving')}</Text>
            </View>
          )}
          {saveState === 'error' && (
            <View className="flex-row items-center gap-1.5 ml-auto px-2.5 py-1 rounded-full bg-ft-bad/15 border border-ft-bad/40">
              <Ionicons name="warning-outline" size={12} color={FT.bad} />
              <Text className="text-[10px] font-bold text-ft-bad">{t('track.saveError')}</Text>
            </View>
          )}
        </View>

        {id && <DistractionEntry parentId={id} />}
        {/* Timer in der Mitte */}
        <View className="flex-1 items-center justify-center px-6">
          <View className="w-[150px] h-[150px] rounded-full items-center justify-center mb-7 border-2 border-[rgba(0,255,204,0.35)] bg-ft-acc-dim">
            <Ionicons name="hourglass-outline" size={30} color={FT.acc} />
          </View>
          <Text className="text-[8.5px] text-ft-muted font-bold tracking-[1.4px] uppercase mb-1">{t('track.laidSince')}</Text>
          <Text className="text-[58px] leading-[62px] text-ft-text font-black" style={{ fontVariant: ['tabular-nums'] }}>{fmtAge(elapsedS)}</Text>
          <Text className="text-[13px] text-ft-muted font-semibold text-center mt-3 max-w-[280px]">
            {t('track.matureHint', { dog: dogName })}
          </Text>

          {/* Kennzahlen der gelegten Fährte */}
          <View className="flex-row gap-2 mt-7">
            {[
              { v: `${summary?.distanceM ?? 0} m`, l: t('track.distance') },
              { v: String(summary?.winkel ?? 0),   l: t('track.angle') },
              { v: String(summary?.objekte ?? 0),  l: t('track.objectsShort') },
            ].map((x, i) => (
              <View key={i} className="items-center px-5 py-3 rounded-[16px] bg-white/5 border border-ft-line">
                <Text className="text-[17px] font-black text-ft-text" style={{ fontVariant: ['tabular-nums'] }}>{x.v}</Text>
                <Text className="text-[8.5px] text-ft-muted font-bold tracking-[1px] uppercase mt-px">{x.l}</Text>
              </View>
            ))}
          </View>

          {(summary?.materials.length ?? 0) > 0 && (
            <View className="mt-5 w-full max-w-[340px]">
              <Text className="text-[8.5px] text-ft-muted font-bold tracking-[1.4px] uppercase mb-2 text-center">Materialien</Text>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={{ gap: 8, paddingHorizontal: 2 }}
              >
                {summary!.materials.map(item => (
                  <View key={item.index} className="min-w-[86px] px-3 py-2 rounded-[14px] bg-white/5 border border-ft-line">
                    <Text className="text-[10px] font-black text-ft-acc tracking-[1px] uppercase text-center">{`G${item.index}`}</Text>
                    <Text className="text-[12px] font-extrabold text-ft-text text-center mt-0.5" numberOfLines={1} adjustsFontSizeToFit>
                      {item.label}
                    </Text>
                  </View>
                ))}
              </ScrollView>
            </View>
          )}

          {(summary?.segments.length ?? 0) > 0 && (
            <View className="mt-5 w-full max-w-[360px] rounded-[18px] p-4 bg-white/5 border border-ft-line">
              <Text className="text-[8.5px] text-ft-muted font-bold tracking-[1.4px] uppercase mb-3 text-center">Teilstrecken</Text>
              <View className="gap-3">
                {summary!.segments.map((segment, index) => (
                  <View key={segment.id} className="flex-row items-start gap-3">
                    <View className="w-6 h-6 rounded-full items-center justify-center" style={{ backgroundColor: TRACK_SEGMENT_COLORS[segment.type] }}>
                      <Text className="text-[10px] font-black text-[#04110F]">{index + 1}</Text>
                    </View>
                    <View className="flex-1">
                      <Text className="text-[13px] font-extrabold text-ft-text">{segmentDisplayLabel(segment)}</Text>
                      <Text className="text-[11px] font-semibold text-ft-muted">
                        {actualSegmentSteps(segment)} Schritte · Beginn bei Schritt {segment.startStep}
                      </Text>
                    </View>
                  </View>
                ))}
              </View>
              <View className="flex-row flex-wrap gap-3 mt-4 pt-3 border-t border-ft-line">
                <View className="flex-row items-center gap-1.5">
                  <View className="w-3 h-1 rounded-full bg-ft-acc" />
                  <Text className="text-[10.5px] font-semibold text-ft-muted">normale Fährte</Text>
                </View>
                {Array.from(new Set(summary!.segments.map(s => s.type))).map(type => (
                  <View key={type} className="flex-row items-center gap-1.5">
                    <View className="w-3 h-1 rounded-full" style={{ backgroundColor: TRACK_SEGMENT_COLORS[type] }} />
                    <Text className="text-[10.5px] font-semibold text-ft-muted">{segmentDisplayLabel({ type })}</Text>
                  </View>
                ))}
              </View>
            </View>
          )}
        </View>

        {/* Absuche starten */}
        <View className="px-[18px] pt-[14px] pb-[26px]">
          <Pressable
            className="h-[60px] rounded-[18px] flex-row items-center justify-center gap-2 bg-ft-acc"
            style={starting || startMs == null ? { opacity: 0.5 } : undefined}
            onPress={startSearch} disabled={starting || startMs == null}
            testID="resting-start-search"
          >
            <Ionicons name="play" size={18} color={FT.accText} />
            <Text className="text-[14px] font-extrabold text-ft-acc-text">{t('track.search')}</Text>
          </Pressable>
        </View>
      </SafeAreaView>

      <RestingLeaveDialog
        visible={leave !== null}
        onBackground={() => { if (leave) keepRunningInBackground(leave.repeat); }}
        onHoldAbort={() => { if (leave) performFinalAbort(leave.repeat); }}
        onAccessibleAbort={() => { if (leave) confirmFinalAbort(leave.repeat); }}
        onBack={() => setLeave(null)}   // Dialog schliessen, auf dem Liegezeit-Screen bleiben
      />
    </View>
  );
}
