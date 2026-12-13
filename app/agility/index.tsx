import { HelpButton } from '@/components/help/HelpButton';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import * as Crypto from 'expo-crypto';
import { C } from '@/constants/colors';
import { useT } from '@/i18n';
import { formatDate } from '@/i18n/format';
import { useSession } from '@/hooks/useSession';
import { useDogs } from '@/hooks/useDogs';
import { tapHaptic, haptic } from '@/lib/haptics';
import { useAgilityT } from '@/features/agility/i18n';
import {
  AGILITY_CATEGORY, AGILITY_DISCIPLINE_KEY, RUN_MODES, bestRun, formatRunTime, isClean, runsSince,
  sessionDurationS, statsFor, summaryLines, type RunMode,
} from '@/features/agility/model';
import {
  beginAgility, clearActiveAgility, setActiveMode, useActiveAgility,
} from '@/features/agility/activeSession';
import { listAgilitySessions, saveAgilitySession, type AgilitySession } from '@/features/agility/repository';
import { ModeChips, RunsCard, agilityStyles, useHotspotLabel } from '@/features/agility/ui';
import { DogSwitchCard, NextFocusCard, SparteHero, prefilledDocumentRoute, useNextFocus } from '@/features/sparte-page/components';

// Agility-Seite: Erst sehen, was ansteht (Hund, «Fürs nächste Mal», Bestzeit,
// häufigster Fehler), dann bewusst «Lauf starten». Läuft ein Training, zeigt die
// Seite die gespeicherten Läufe und führt zum nächsten Lauf oder zum Abschluss.
export default function AgilityScreen() {
  const t = useAgilityT();
  const { t: tc, locale } = useT();
  const router = useRouter();
  const params = useLocalSearchParams<{ dogId?: string; mode?: string }>();
  const { session } = useSession();
  const uid = session?.user?.id ?? null;
  const { dogs, loading: dogsLoading } = useDogs();
  const { active, loaded, error: activeError, retry } = useActiveAgility(uid);

  const [chosenDog, setChosenDog] = useState<string | null>(params.dogId ?? null);
  const [modeChoice, setMode] = useState<RunMode | null>(RUN_MODES.includes(params.mode as RunMode) ? params.mode as RunMode : null);
  const [sessions, setSessions] = useState<AgilitySession[] | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const busy = useRef(false);
  const [finishing, setFinishing] = useState(false);

  const dogId = active?.dogId ?? chosenDog ?? (dogs.length === 1 ? dogs[0].id : dogs[0]?.id ?? null);
  const dog = dogs.find(d => d.id === dogId) ?? null;
  const mode: RunMode = modeChoice ?? active?.mode ?? 'course';

  useEffect(() => {
    if (!active) return;
    const id = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(id);
  }, [active]);

  useFocusEffect(useCallback(() => {
    if (!uid || !dogId) return;
    let alive = true;
    setNow(Date.now());
    void listAgilitySessions(uid, dogId).then(list => { if (alive) setSessions(list); }).catch(() => { if (alive) setSessions([]); });
    return () => { alive = false; };
  }, [uid, dogId]));

  const hotspotLabel = useHotspotLabel();
  const focus = useNextFocus(uid, dogId, AGILITY_DISCIPLINE_KEY);
  const allRuns = useMemo(() => (sessions ?? []).flatMap(s => s.data.runs), [sessions]);
  const stats30 = useMemo(() => statsFor(runsSince(allRuns, 30, now)), [allRuns, now]);
  const bestEver = useMemo(() => bestRun(allRuns, 'course') ?? bestRun(allRuns), [allRuns]);

  const startRun = async () => {
    if (!uid || !dogId || busy.current) return;
    busy.current = true;
    try {
      tapHaptic();
      const started = active ?? await beginAgility(uid, { dogId, mode, sessionId: Crypto.randomUUID() });
      if (!started) { Alert.alert(tc('common.error'), t('loadError')); return; }
      if (active && active.mode !== mode) await setActiveMode(uid, mode);
      router.push({ pathname: '/agility/run', params: { mode } } as never);
    } finally { busy.current = false; }
  };

  const finish = async () => {
    if (!uid || !active || busy.current) return;
    busy.current = true; setFinishing(true);
    try {
      const endedAt = new Date().toISOString();
      const data = { ...active, endedAt };
      if (active.runs.length > 0) await saveAgilitySession({ id: active.sessionId, userId: uid, data });
      const note = summaryLines(active.runs, t, locale);
      const duration = sessionDurationS(data);
      await clearActiveAgility(uid);
      haptic.success();
      router.replace(prefilledDocumentRoute({ dogId: active.dogId, discipline: AGILITY_CATEGORY, durationSec: duration, note }) as never);
    } catch {
      haptic.error();
      Alert.alert(tc('common.error'), t('saveError'));
    } finally { busy.current = false; setFinishing(false); }
  };

  const discard = () => {
    if (!uid || !active) return;
    if (active.runs.length === 0) { void clearActiveAgility(uid); return; }
    Alert.alert(t('discardTitle'), t('discardBody'), [
      { text: t('keep'), style: 'cancel' },
      { text: t('discard'), style: 'destructive', onPress: () => { void clearActiveAgility(uid); } },
    ]);
  };

  const back = () => (router.canGoBack() ? router.back() : router.replace('/(tabs)/training' as never));

  if (!uid || !loaded || dogsLoading) {
    return <SafeAreaView style={s.safe}><ActivityIndicator style={{ marginTop: 80 }} color={C.accent} accessibilityLabel={tc('common.loading')} /></SafeAreaView>;
  }
  if (activeError) {
    return (
      <SafeAreaView style={s.safe}>
        <Header title={t('title')} onBack={back} backLabel={tc('common.back')} />
        <View style={s.content}>
          <Text style={s.body}>{t('loadError')}</Text>
          <TouchableOpacity accessibilityRole="button" style={[s.secondary, { marginTop: 16 }]} onPress={retry}><Text style={s.secondaryTxt}>{t('retry')}</Text></TouchableOpacity>
        </View>
      </SafeAreaView>
    );
  }

  // ── B: Training läuft ─────────────────────────────────────────────────────
  if (active) {
    const minutes = Math.max(0, Math.floor(sessionDurationS(active, now) / 60));
    const last = active.runs[active.runs.length - 1];
    const lastAgo = last ? Math.max(0, Math.floor((now - Date.parse(last.startedAt) - last.timeMs) / 60000)) : null;
    const old = now - Date.parse(active.startedAt) > 12 * 3600 * 1000;
    return (
      <SafeAreaView style={s.safe} edges={['top', 'bottom']}>
        <Header title={t('title')} onBack={back} backLabel={tc('common.back')} />
        <ScrollView contentContainerStyle={s.content}>
          <Text style={s.eyebrow}>{t('activeEyebrow', { dog: dog?.name ?? '—', min: minutes })}</Text>
          <Text style={s.h1} accessibilityRole="header">{active.runs.length ? t('runsSaved', { count: active.runs.length }) : t('noRunsActive')}</Text>
          {old && <View style={[agilityStyles.card, { borderColor: C.warning }]}><Text style={s.body}>{t('oldTraining', { date: formatDate(new Date(active.startedAt), undefined, locale ?? 'de') })}</Text></View>}
          {active.runs.length > 0 && (
            <RunsCard runs={active.runs} locale={locale ?? 'de'} testID="agility-active-runs"
              onPressRun={(r) => router.push({ pathname: '/agility/run', params: { edit: r.id } } as never)} />
          )}
          {lastAgo != null && (
            <View style={agilityStyles.card}>
              <Text style={agilityStyles.cardTitle}>{t('pauseFor', { dog: dog?.name ?? '—' })}</Text>
              <Text style={[agilityStyles.muted, { marginTop: 4 }]}>{t('lastRunAgo', { min: lastAgo })}</Text>
            </View>
          )}
          <Text style={s.small}>{t('whatToday')}</Text>
          <ModeChips mode={mode} onChange={setMode} />
          <TouchableOpacity accessibilityRole="button" testID="agility-start-run" style={s.primary} onPress={startRun}>
            <Ionicons name="play" size={18} color={C.accentText} />
            <Text style={s.primaryTxt}>{t('startRunN', { n: active.runs.length + 1 })}</Text>
          </TouchableOpacity>
          <TouchableOpacity accessibilityRole="button" testID="agility-finish" style={s.secondary} onPress={finish} disabled={finishing}>
            {finishing ? <ActivityIndicator color={C.white} /> : <Text style={s.secondaryTxt}>{t('finish')}</Text>}
          </TouchableOpacity>
          <Text style={s.hint}>{t('finishHint')}</Text>
          <TouchableOpacity accessibilityRole="button" style={s.linkBtn} onPress={discard}>
            <Text style={[s.link, { color: C.textMuted }]}>{t('discardTraining')}</Text>
          </TouchableOpacity>
        </ScrollView>
      </SafeAreaView>
    );
  }

  // ── A: Agility-Seite beim Öffnen ──────────────────────────────────────────
  const topFault = stats30.hotspots[0];
  return (
    <SafeAreaView style={s.safe} edges={['top', 'bottom']}>
      <Header title="" onBack={back} backLabel={tc('common.back')} help />
      <ScrollView contentContainerStyle={s.content}>
        <SparteHero title={t('title')} subtitle={t('subtitle')} />

        {dogs.length === 0 ? (
          <View style={agilityStyles.card}><Text style={s.body}>{t('noDog')}</Text></View>
        ) : (
          <>
            <DogSwitchCard dogs={dogs} dogId={dogId} changeLabel={t('changeDog')} onChange={id => { setChosenDog(id); setSessions(null); }} />

            <NextFocusCard focus={focus} title={date => t('focusTitle', { date })} />

            <View style={agilityStyles.card} testID="agility-stats">
              {sessions == null ? <ActivityIndicator color={C.accent} /> : allRuns.length === 0 ? (
                <Text style={agilityStyles.muted}>{t('noRunsYet')}</Text>
              ) : (
                <>
                  <StatRow label={t('bestTime')} value={bestEver ? `${formatRunTime(bestEver.timeMs, locale ?? 'de')} ${t('sec')}` : '–'} />
                  <StatRow label={t('cleanPct30')} value={stats30.cleanPct != null ? `${stats30.cleanPct} %` : '–'} accent />
                  <StatRow label={t('topFault')} value={topFault ? hotspotLabel(topFault) : '–'} />
                  <TouchableOpacity accessibilityRole="button" style={s.linkBtn} onPress={() => router.push({ pathname: '/agility/progress', params: { dogId: dogId ?? '' } } as never)}>
                    <Text style={s.link}>{t('progressLink')} ›</Text>
                  </TouchableOpacity>
                </>
              )}
            </View>

            <Text style={s.small}>{t('whatToday')}</Text>
            <ModeChips mode={mode} onChange={setMode} />
            <TouchableOpacity accessibilityRole="button" testID="agility-start-run" style={s.primary} onPress={startRun} disabled={!dogId}>
              <Ionicons name="play" size={18} color={C.accentText} />
              <Text style={s.primaryTxt}>{t('startRun')}</Text>
            </TouchableOpacity>
            <TouchableOpacity accessibilityRole="button" style={s.secondary} onPress={() => router.push({ pathname: '/unit/timer', params: {
              ...(dog ? { dogId: dog.id, dogName: dog.name } : {}), discipline: AGILITY_CATEGORY,
            } } as never)}>
              <Text style={s.secondaryTxt}>{t('onlyTimer')}</Text>
            </TouchableOpacity>
            <TouchableOpacity accessibilityRole="button" style={s.linkBtn} onPress={() => router.push({ pathname: '/unit/document', params: {
              ...(dog ? { dogId: dog.id } : {}), discipline: AGILITY_CATEGORY,
            } } as never)}>
              <Text style={s.link}>{t('addLater')}</Text>
            </TouchableOpacity>

            {(sessions ?? []).length > 0 && (
              <>
                <Text style={[s.small, { marginTop: 24 }]}>{t('history')}</Text>
                {(sessions ?? []).slice(0, 5).map(sess => {
                  const b = bestRun(sess.data.runs);
                  return (
                    <TouchableOpacity key={sess.id} accessibilityRole="button" style={s.histRow} onPress={() => router.push(`/agility/${sess.id}` as never)}>
                      <View style={{ flex: 1 }}>
                        <Text style={s.histTitle}>{formatDate(new Date(sess.data.startedAt), undefined, locale ?? 'de')}</Text>
                        <Text style={agilityStyles.muted}>{t('historyItem', {
                          runs: sess.data.runs.length, clean: sess.data.runs.filter(isClean).length,
                          best: b ? `${formatRunTime(b.timeMs, locale ?? 'de')} ${t('sec')}` : '–',
                        })}</Text>
                      </View>
                      <Ionicons name="chevron-forward" size={18} color={C.muted} />
                    </TouchableOpacity>
                  );
                })}
              </>
            )}
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function Header({ title, onBack, backLabel, help = false }: { title: string; onBack: () => void; backLabel: string; help?: boolean }) {
  return (
    <View style={s.header}>
      <TouchableOpacity accessibilityRole="button" accessibilityLabel={backLabel} onPress={onBack} style={s.iconBtn}>
        <Ionicons name="chevron-back" size={22} color={C.white} />
      </TouchableOpacity>
      <Text style={s.title}>{title}</Text>
      <View style={s.iconBtn}>{help && <HelpButton topicId="agility" autoShow tint={C.white} />}</View>
    </View>
  );
}

function StatRow({ label, value, accent }: { label: string; value: string; accent?: boolean }) {
  return (
    <View style={s.statRow}>
      <Text style={s.statLabel}>{label}</Text>
      <Text style={[s.statValue, accent && { color: C.accent }]}>{value}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: C.bg },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 4 },
  title: { color: C.white, fontSize: 18, fontWeight: '800' },
  iconBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  content: { paddingHorizontal: 20, paddingBottom: 40 },
  eyebrow: { color: C.accent, fontSize: 12, fontWeight: '800', letterSpacing: 1.2, textTransform: 'uppercase' },
  h1: { color: C.white, fontSize: 24, fontWeight: '800', marginTop: 4, marginBottom: 14 },
  body: { color: C.white, fontSize: 15, lineHeight: 21 },
  small: { color: C.textMuted, fontSize: 13, marginTop: 4, marginBottom: 8, marginLeft: 4 },
  hint: { color: C.textMuted, fontSize: 13, textAlign: 'center', marginTop: 12, lineHeight: 18 },
  statRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 6 },
  statLabel: { color: '#c9cdd3', fontSize: 14 },
  statValue: { color: C.white, fontSize: 14, fontWeight: '800' },
  primary: { minHeight: 56, borderRadius: 999, backgroundColor: C.accent, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 8, marginTop: 16 },
  primaryTxt: { color: C.accentText, fontSize: 17, fontWeight: '800' },
  secondary: { minHeight: 50, borderRadius: 999, backgroundColor: C.cardAlt, borderWidth: 1, borderColor: C.borderLight, alignItems: 'center', justifyContent: 'center', marginTop: 8 },
  secondaryTxt: { color: C.white, fontSize: 15, fontWeight: '700' },
  linkBtn: { minHeight: 44, alignItems: 'center', justifyContent: 'center', marginTop: 4 },
  link: { color: C.accent, fontSize: 14, fontWeight: '700' },
  histRow: { flexDirection: 'row', alignItems: 'center', minHeight: 56, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: C.border },
  histTitle: { color: C.white, fontSize: 15, fontWeight: '700' },
});
