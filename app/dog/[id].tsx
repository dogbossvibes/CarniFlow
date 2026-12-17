import { DogTrackingPanel } from '@/features/tracking/components/DogTrackingPanel';
import { DogCoachWeekPanel } from '@/features/ai/components/DogCoachWeekPanel';
import { DogAgilityCard } from '@/features/agility/DogAgilityCard';
import { DogRingCard } from '@/features/ring-sport/DogRingCard';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Linking, Text, TouchableOpacity, View, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { C } from '@/constants/colors';
import { useTrainingFeed } from '@/hooks/useTrainingFeed';
import { usePlan } from '@/hooks/usePlan';
import { getDogById } from '@/services/dogs';
import { getDogHubExtras, getDogDocumentUrl, deleteDogDocument, type DogHubExtras } from '@/services/dogHub';
import { buildDogHubVM } from '@/features/dogs/buildDogHubVM';
import { getHeatCycleDetails, getHeatCycles, deleteHeatCycle, predictHeat, type HeatCycle } from '@/features/dogs/heatCycles';
import { getCommands, toggleFavorite as toggleCommandFavorite, seedDemoCommands, deleteCommand, type DogCommand } from '@/features/dogs/dogCommands';
import { getBackpack, type DogBackpackItem } from '@/features/dogs/backpack';
import { toISODate } from '@/features/dogs/dateInput';
import { currentHeatPhase } from '@/features/dogs/heatCalendar';
import { getCalendarEvents } from '@/services/calendarService';
import { toDogAppointments, type DogAppointment } from '@/features/dogs/dashboard';
import type { CalendarEvent } from '@/types/calendar';
import { useSession } from '@/lib/session-context';
import { useDogHubDynamic } from '@/features/dogs/useDogHubDynamic';
import { DogHubScreen, type DogHubActions } from '@/features/dogs/DogHubScreen';
import { DogCareHubCard, type DogCareHubState } from '@/components/dogs/DogCareHubCard';
import { currentCare, loadMyShares } from '@/services/myShares';
import { CARE_TEXT_FIELDS, loadDogCareProfile } from '@/services/dogCareService';
import { countActiveMedications } from '@/services/healthService';
import { useDogActiveFaehrte } from '@/features/tracking/hooks/useActiveFaehrte';
import { reopenTarget } from '@/features/tracking/store/activeFaehrtenModel';
import { useT } from '@/i18n';
import { useToast } from '@/components/ui/Toast';
import type { DogDocument, DogTrainingItem } from '@/components/dogs/types';
import type { Dog } from '@/types';
import { useExamBook } from '@/features/exam-book/useExamBook';
import { examProgress } from '@/features/exam-book/model';
import { STACK_SCREEN_EDGES } from '@/lib/safeAreaEdges';

// Dünner Wrapper: lädt Hund + Trainings-Feed, baut das Dog-Hub-VM und rendert den
// DogHubScreen. Route/Params/Deep-Links bleiben unverändert (`/dog/[id]`).
export default function DogHubRoute() {
  const router = useRouter();
  const { t } = useT();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { isPremium } = usePlan();
  const { user } = useSession();
  const userId = user?.id ?? '';
  const { showToast, toast } = useToast();

  const [dog, setDog]     = useState<Dog | null>(null);
  const [loading, setLoad] = useState(true);
  const [error, setError]  = useState<string | null>(null);

  const { feed } = useTrainingFeed(id);
  const dynamic = useDogHubDynamic(id);
  const activeFaehrte = useDogActiveFaehrte(id);   // offene Fährte dieses Hundes (reaktiv)
  const lastFaehrteId = useMemo(() => feed.find(it => it.source === 'track')?.id ?? null, [feed]);   // letzte abgeschlossene Fährte
  const [extras, setExtras] = useState<DogHubExtras | null>(null);
  const [heatCycles, setHeatCycles] = useState<HeatCycle[]>([]);
  const [heatPhaseCounts, setHeatPhaseCounts] = useState<Record<string, number>>({});
  const [heatObsCounts, setHeatObsCounts] = useState<Record<string, number>>({});
  const [heatCurrentPhases, setHeatCurrentPhases] = useState<Record<string, string>>({});
  const [commands, setCommands] = useState<DogCommand[]>([]);
  const [backpackCounts, setBackpackCounts] = useState({ total: 0, active: 0, packed: 0 });
  const [backpackItems, setBackpackItems] = useState<DogBackpackItem[]>([]);
  const [appointments, setAppointments] = useState<DogAppointment[]>([]);
  // Prüfungsbuch: lokal (offline) gelesen; Kachel nur für eigene Hunde.
  const examBook = useExamBook(userId, typeof id === 'string' ? id : '');
  const examSummary = useMemo(() => {
    const best = examProgress(examBook.exams).find(p => p.highestPassed);
    return best?.highestPassed ? t('exam.passedLevel', { level: best.highestPassed.levelLabel }) : null;
  }, [examBook.exams, t]);

  useEffect(() => {
    if (!id) return;
    getDogById(id).then(({ data, error: err }) => {
      setLoad(false);
      if (err || !data) { setError(err?.message ?? 'Hund nicht gefunden'); return; }
      setDog(data as Dog);
    });
  }, [id]);

  // Extras (Ziele/Gesundheit/Dokumente) bei jedem Fokus neu laden — so erscheinen
  // frisch angelegte Einträge nach dem Zurückkommen aus den Editoren sofort.
  useFocusEffect(useCallback(() => {
    if (!id) return;
    getDogHubExtras(id).then(setExtras).catch(() => setExtras(null));
    getHeatCycleDetails(id).then(({ cycles: cs, phases, observations }) => {
      setHeatCycles(cs);
      // Phase and observation rows are loaded in two bundled queries, not once per cycle.
      const pc: Record<string, number> = {};
      const oc: Record<string, number> = {};
      const cp: Record<string, string> = {};
      const today = toISODate(new Date());
      phases.forEach(phase => {
        pc[phase.heatCycleId] = (pc[phase.heatCycleId] ?? 0) + 1;
      });
      cs.forEach(cycle => {
        const current = currentHeatPhase(cycle, phases, today);
        if (current) cp[cycle.id] = current.phaseType;
      });
      observations.forEach(observation => { oc[observation.heatCycleId] = (oc[observation.heatCycleId] ?? 0) + 1; });
      setHeatPhaseCounts(pc);
      setHeatObsCounts(oc);
      setHeatCurrentPhases(cp);
    }).catch(() => setHeatCycles([]));
    getCommands(id).then(setCommands).catch(() => setCommands([]));
    if (userId) {
      getBackpack(userId, id)
        .then(list => {
          setBackpackItems(list);
          setBackpackCounts({
            total: list.length,
            active: list.filter(i => i.isActive).length,
            packed: list.filter(i => i.isActive && i.isPacked).length,
          });
        })
        .catch(() => {
          setBackpackItems([]);
          setBackpackCounts({ total: 0, active: 0, packed: 0 });
        });
      // Termine (hundegefiltert, sortiert) — Dashboard „Nächste Termine" + „Heute".
      getCalendarEvents(userId).then(
        ({ data }) => setAppointments(toDogAppointments((data ?? []) as CalendarEvent[], id)),
        () => setAppointments([]),
      );
    }
  }, [id, userId]));

  // Betreuung (09.12.2026): Status für die Karte im Hundeprofil, nur eigene Hunde.
  const isOwnerDog = !!dog && !!userId && dog.owner_id === userId;
  const [careState, setCareState] = useState<DogCareHubState>({ loading: true, error: false, care: null, emergencyActive: false });
  const careRun = useRef(0);
  useEffect(() => () => { careRun.current += 1; }, []);
  useFocusEffect(useCallback(() => {
    if (!id || !isOwnerDog) return;
    const run = ++careRun.current;
    // Vor der Abgabe (11.12.2026): Steckbrief und Medikamente nur lesen; Fehler = Zeile fällt weg.
    const prep = Promise.all([
      loadDogCareProfile(id).then(r => (r.error ? null : !!r.data && CARE_TEXT_FIELDS.some(f => !!r.data?.[f])), () => null),
      countActiveMedications(id).catch(() => null),
    ]);
    Promise.all([loadMyShares(), prep])
      .then(([list, [sheetFilled, activeMeds]]) => {
        if (run !== careRun.current) return;
        const entry = list.find(d => d.dogId === id);
        setCareState({ loading: false, error: false, care: currentCare(entry), emergencyActive: !!entry?.emergencyCard, prep: { sheetFilled, activeMeds } });
      })
      .catch(() => { if (run === careRun.current) setCareState({ loading: false, error: true, care: null, emergencyActive: false }); });
  }, [id, isOwnerDog]));

  const vm = useMemo(() => (dog ? buildDogHubVM(dog, feed, extras ?? undefined, dynamic) : null), [dog, feed, extras, dynamic]);
  const heatPrediction = useMemo(() => predictHeat(heatCycles), [heatCycles]);

  // Ownership consistency fix (29.09.2026 audit): dog_heat_cycles RLS grants
  // DELETE to owner_id = auth.uid() only. `dog` (this screen's own already-
  // loaded record) and `user` (already destructured above) are enough to
  // gate this locally — no extra fetch needed, unlike app/dog-heat/[id].tsx
  // and app/dog-heat-calendar/[id].tsx, which don't otherwise load the dog
  // record and fetch it purely for this check.
  const isHeatOwner = dog?.owner_id === user?.id;
  const deleteHeat = (c: HeatCycle) => {
    Alert.alert(t('dog.deleteHeatTitle'), t('dog.deleteEntryBody'), [
      { text: t('common.cancel'), style: 'cancel' },
      { text: t('common.delete'), style: 'destructive', onPress: async () => {
        // Error-handling fix (29.09.2026 audit): previously ignored the
        // result and always reloaded, silently pretending to have succeeded
        // even on failure.
        const { error } = await deleteHeatCycle(c.id);
        if (error) { showToast('Läufigkeit konnte nicht gelöscht werden'); return; }
        getHeatCycles(id).then(setHeatCycles).catch(() => {});
      } },
    ]);
  };

  const reloadCommands = () => getCommands(id).then(setCommands).catch(() => {});
  const toggleCmdFav = async (c: DogCommand) => { await toggleCommandFavorite(id, c.id); reloadCommands(); };
  const seedCmds = async () => { await seedDemoCommands(id); reloadCommands(); };
  // ANYVO-wide long-press delete standardization (29.09.2026): same
  // authoritative deleteCommand already used by the command detail screen's
  // own delete button (app/dog-command/detail.tsx) — same confirmation copy
  // (t('cmd.deleteConfirm') + the exact same interpolated body), reused
  // rather than duplicated. deleteCommand is local AsyncStorage (no network
  // error to surface), but the write is still wrapped so a failure never
  // silently pretends to have removed the command from the visible list.
  const deleteCmd = (c: DogCommand) => {
    Alert.alert(t('cmd.deleteConfirm'), `„${c.name}" wird entfernt.`, [
      { text: t('common.cancel'), style: 'cancel' },
      { text: t('common.delete'), style: 'destructive', onPress: async () => {
        try { await deleteCommand(id, c.id); reloadCommands(); }
        catch { showToast('Kommando konnte nicht gelöscht werden'); }
      } },
    ]);
  };

  const openDocument = async (doc: DogDocument) => {
    // Scheitert das Öffnen (kein Netz, Link nicht erzeugt), eine Meldung zeigen statt nichts.
    try {
      if (!doc.fileUrl) throw new Error('missing');
      const url = await getDogDocumentUrl(doc.fileUrl);
      if (!url) throw new Error('missing');
      await Linking.openURL(url);
    } catch { showToast(t('health.uxDocumentOpenFailed')); }
  };

  const deleteDocument = (doc: DogDocument) => {
    Alert.alert(t('dog.deleteDocumentTitle'), t('dog.deleteDocumentBody', { title: doc.title }), [
      { text: t('common.cancel'), style: 'cancel' },
      { text: t('common.delete'), style: 'destructive', onPress: async () => {
        await deleteDogDocument(doc.id, doc.fileUrl);
        getDogHubExtras(id).then(setExtras).catch(() => {});   // Liste sofort aktualisieren
      } },
    ]);
  };

  const openTraining = (it: DogTrainingItem) => {
    if      (it.source === 'unit')  router.push({ pathname: '/unit/detail', params: { id: it.id } });
    else if (it.source === 'track') router.push(`/track/${it.id}` as never);
    else if (it.sessionType === 'zughund') router.push(`/zughund/${it.id}` as never);
    else if (it.sessionType === 'gassi') router.push(`/gassi/${encodeURIComponent(it.id)}` as never);
    else                            router.push(`/training/${it.id}` as never);
  };

  const actions: DogHubActions = {
    onBack:             () => router.back(),
    onSettings:         () => dog && router.push({ pathname: '/edit-dog', params: { id: dog.id } }),
    // KI-Hinweis: direkt in den Trainings-Timer (Hund + vorgeschlagene Sparte
    // bereits bekannt) → danach Dokumentation. NICHT mehr über den alten Sparten-Screen.
    // Ausnahme Fährte: die braucht den GPS-Fährtenflow, nicht den normalen Timer.
    onStartTraining:    (discipline, note) => {
      if (discipline === 'Fährte') { if (dog) router.push(`/track/legen?dogId=${dog.id}` as never); return; }
      router.push({
        pathname: '/unit/timer',
        params: {
          ...(dog ? { dogId: dog.id, dogName: dog.name } : {}),
          ...(discipline ? { discipline } : {}),
          ...(note ? { note } : {}),
          source: 'ai_suggestion',
        },
      });
    },
    onStartFaehrte:     () => dog && router.push(`/track/legen?dogId=${dog.id}` as never),
    // Schnellstart-Kachel: konkreter Hund → Timer mit Sparte (Fährte weiter in den
    // GPS-Flow). Sparten ohne Disziplin (Spiel/Custom) → allgemeines Training.
    onQuickAction:      (k) => {
      if (k === 'faehrte') { if (dog) router.push(`/track/legen?dogId=${dog.id}` as never); return; }
      const label = k === 'unterordnung' ? 'Unterordnung' : k === 'schutzdienst' ? 'Schutzdienst' : null;
      router.push({
        pathname: '/unit/timer',
        params: {
          ...(dog ? { dogId: dog.id, dogName: dog.name } : {}),
          ...(label ? { discipline: label } : {}),
          source: 'dog_quickstart',
        },
      });
    },
    onOpenTraining:     openTraining,
    onAddHealth:        () => dog && router.push(`/dog-health/${dog.id}` as never),
    onOpenHealthRecord: () => dog && router.push(`/dog-health-record/${dog.id}` as never),
    onOpenWeight:       () => dog && router.push(`/dog-weight/${dog.id}` as never),
    onOpenVetVisits:    () => dog && router.push({ pathname: '/dog-health-record/[id]', params: { id: dog.id, filter: 'vet' } } as never),
    onOpenCommands:     () => dog && router.push(`/dog-command/${dog.id}` as never),
    onOpenGoals:        () => dog && router.push(`/dog-goals/${dog.id}` as never),
    onAddDoc:           () => dog && router.push(`/dog-document/${dog.id}` as never),
    onOpenDocument:     openDocument,
    onDeleteDocument:   deleteDocument,
    onEditGoal:         () => dog && router.push(`/dog-goal/${dog.id}` as never),
    onChat:             () => router.push('/chat' as never),
    onUpgrade:          () => router.push('/premium' as never),
    onOpenJournal:      () => router.push({ pathname: '/training-journal', params: { dogId: id } } as never),
  };

  if (loading) {
    return <View style={s.mitte}><ActivityIndicator size="large" color={C.trackPrimary} /></View>;
  }
  if (error || !vm) {
    return (
      <SafeAreaView style={s.safe} edges={STACK_SCREEN_EDGES}>
        <View style={s.mitte}>
          <Text style={s.err}>{error ?? 'Hund nicht gefunden'}</Text>
          <TouchableOpacity onPress={() => router.back()} style={s.back}><Text style={s.backTxt}>Zurück</Text></TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <>
    <DogHubScreen
      vm={vm}
      actions={actions}
      aiUnlocked={isPremium}
      heat={{
        onOpenOverview: () => router.push(`/dog-heat-overview/${id}` as never),
        cycles: heatCycles,
        prediction: heatPrediction,
        onAdd: () => router.push({ pathname: '/dog-heat-new', params: { id } } as never),
        onOpen: (c: HeatCycle) => router.push(`/dog-heat/${c.id}` as never),
        onOpenCalendar: () => router.push(`/dog-heat-calendar/${id}` as never),
        // Ownership consistency fix (29.09.2026 audit): only pass onDelete
        // when isHeatOwner — DogHeatCard already renders its trash icon
        // conditionally on `onDelete` being present (see
        // components/dogs/DogHeatCard.tsx), so this is the smallest
        // possible fix, no change needed in the card component itself.
        onDelete: isHeatOwner ? deleteHeat : undefined,
        phaseCounts: heatPhaseCounts,
        obsCounts: heatObsCounts,
        currentPhases: heatCurrentPhases,
      }}
      commands={{
        commands,
        onAdd: () => router.push({ pathname: '/dog-command/add', params: { dogId: id } } as never),
        onOpen: (c) => router.push({ pathname: '/dog-command/detail', params: { dogId: id, commandId: c.id } } as never),
        onToggleFavorite: toggleCmdFav,
        onSeedDemo: seedCmds,
        onDelete: deleteCmd,
      }}
      exams={dog?.owner_id === userId ? {
        count: examBook.exams.length,
        summary: examSummary,
        onOpen: () => router.push({ pathname: '/dog-exams/[id]', params: { id, name: dog?.name ?? '' } } as never),
      } : undefined}
      backpack={{
        dogName: dog?.name ?? '',
        total: backpackCounts.total,
        active: backpackCounts.active,
        packed: backpackCounts.packed,
        items: backpackItems,
        onOpen: () => router.push({ pathname: '/dog-backpack/[id]', params: { id, name: dog?.name ?? '' } } as never),
        onAdd: () => router.push({ pathname: '/dog-backpack/[id]', params: { id, name: dog?.name ?? '', openAdd: '1' } } as never),
      }}
      appointments={{
        items: appointments,
        onOpenCalendar: () => router.push('/training-hub' as never),
        onOpenAppointment: appointment => router.push({ pathname: '/training-hub', params: { eventId: appointment.id } } as never),
      }}
      carePanel={isOwnerDog ? ({ expanded, onToggle }) => (
        <DogCareHubCard
          state={careState}
          expanded={expanded}
          onToggle={onToggle}
          onStart={() => router.push({ pathname: '/dog-health-sharing/[id]', params: { id, mode: 'care' } } as never)}
          onOpenSheet={() => router.push(`/dog-care/${id}` as never)}
          onOpenEmergency={() => router.push(`/dog-emergency-card/${id}` as never)}
          onOpenShares={() => router.push({ pathname: '/dog-health-sharing/[id]', params: { id } } as never)}
          onOpenHealth={() => router.push(`/dog-health-record/${id}` as never)}
        />
      ) : undefined}
      coachPanel={dog && dog.owner_id === userId ? <DogCoachWeekPanel key={`coach:${userId}:${id}`} dog={dog} isPro={isPremium} onUpgrade={() => router.push('/premium' as never)} /> : undefined}
      agilityPanel={dog && userId && dog.owner_id === userId ? <DogAgilityCard key={`agility:${userId}:${id}`} userId={userId} dogId={id} /> : undefined}
      ringPanel={dog && userId && dog.owner_id === userId ? <DogRingCard key={`ring:${userId}:${id}`} userId={userId} dogId={id} /> : undefined}
      trackingPanel={dog?.owner_id === userId ? ({ expanded, onToggle }) => <DogTrackingPanel key={`${userId}:${id}`} userId={userId} dogId={id} dogName={dog?.name ?? ''} lastTrackId={lastFaehrteId} expanded={expanded} onToggle={onToggle} /> : undefined}
      activeFaehrte={activeFaehrte}
      onOpenFaehrte={activeFaehrte ? () => router.push(reopenTarget(activeFaehrte) as never) : undefined}
      lastFaehrteId={lastFaehrteId}
      onOpenLastFaehrte={lastFaehrteId ? () => router.push(`/track/${lastFaehrteId}` as never) : undefined}
    />
    {toast}
    </>
  );
}

const s = StyleSheet.create({
  safe:   { flex: 1, backgroundColor: C.trackBg },
  mitte:  { flex: 1, backgroundColor: C.trackBg, alignItems: 'center', justifyContent: 'center', padding: 32 },
  err:    { fontSize: 15, color: C.trackTextSec, textAlign: 'center', marginBottom: 16 },
  back:   { paddingVertical: 10, paddingHorizontal: 20 },
  backTxt:{ fontSize: 14, color: C.trackPrimary, fontWeight: '700' },
});
