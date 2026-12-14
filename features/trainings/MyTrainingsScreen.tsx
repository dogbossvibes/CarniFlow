import { useState } from 'react';
import { ActivityIndicator, RefreshControl, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { C } from '@/constants/colors';
import { useT } from '@/i18n';
import { formatDate, formatTime } from '@/i18n/format';
import { useToast } from '@/components/ui/Toast';
import { useTrainingsT } from './i18n';
import { statusLine, whenText, type Tone } from './labels';
import { daysUntil, groupByMonth, nextTraining, type MyPlan, type OpenPoll, type TrainingItem } from './model';
import { SignupButton } from './SignupButton';
import { ts } from './styles';
import { useMyTrainings } from './useMyTrainings';
import { STACK_SCREEN_EDGES } from '@/lib/safeAreaEdges';

const TONE: Record<Tone, object> = { ok: {}, warn: ts.pillWarn, muted: ts.pillMuted };

/** Öffnet einen Termin: Trainingstag der Gruppe oder festgelegte Terminumfrage. */
export function openItemPath(item: TrainingItem): object {
  return item.kind === 'plan'
    ? { pathname: '/groups/plan/[id]', params: { id: item.planId, groupId: item.groupId } }
    : { pathname: '/umfrage/[id]', params: { id: item.umfrageId } };
}

/**
 * «Meine Trainings» (Mockup trainerhub/mockup-termine-ausgeben.png, Bild 2): alle kommenden
 * Trainings aus allen Gruppen, oben das nächste, darunter nach Monat, dann offene Umfragen.
 * Optional nur ein Ausgabe-Paket (batchId), z. B. nach «Neue Trainingstermine».
 */
export function MyTrainingsScreen({ now: nowProp }: { now?: number }) {
  const [now] = useState(() => nowProp ?? Date.now());
  const router = useRouter();
  const t = useTrainingsT();
  const { t: tc } = useT();
  const { showToast, toast } = useToast();
  const { data, error, loading, reload, replacePlan } = useMyTrainings();
  const items = data?.items ?? [];
  const next = nextTraining(items, now);
  const back = () => { if (router.canGoBack()) router.back(); else router.replace('/(tabs)/home'); };

  return (
    <SafeAreaView style={ts.safe} edges={STACK_SCREEN_EDGES}>
      <View style={ts.header}>
        <TouchableOpacity style={ts.iconBtn} onPress={back} hitSlop={8} accessibilityRole="button" accessibilityLabel={tc('common.back')}>
          <Ionicons name="chevron-back" size={22} color={C.white} />
        </TouchableOpacity>
        <View style={ts.flex}>
          <Text style={ts.headerTitle} accessibilityRole="header">{t('title')}</Text>
          <Text style={ts.headerSub}>{t('sub')}</Text>
        </View>
      </View>
      <ScrollView contentContainerStyle={ts.content}
        refreshControl={<RefreshControl refreshing={loading && data !== null} onRefresh={() => void reload()} tintColor={C.accent} />}>
        {data === null && loading ? <ActivityIndicator color={C.accent} style={{ marginTop: 24 }} /> : null}
        {data === null && !loading && error ? (
          <View style={{ gap: 10 }}>
            <Text style={ts.empty}>{t('loadFailed')}</Text>
            <TouchableOpacity style={ts.btnGhost} onPress={() => void reload()} accessibilityRole="button"><Text style={ts.btnGhostTxt}>{t('retry')}</Text></TouchableOpacity>
          </View>
        ) : null}

        {next ? <NextCard item={next} now={now} onPress={() => router.push(openItemPath(next) as never)} /> : null}

        {data && items.length === 0 && data.openPolls.length === 0 ? <Text style={[ts.empty, { marginTop: 12 }]} testID="trainings-empty">{t('empty')}</Text> : null}

        {groupByMonth(items).map(month => (
          <View key={month.key}>
            <Text style={ts.label}>{formatDate(new Date(month.firstMs), { month: 'long', year: 'numeric' })}</Text>
            {month.items.map(item => (
              <TrainingRow key={item.kind === 'plan' ? item.planId : item.umfrageId} item={item}
                onOpen={() => router.push(openItemPath(item) as never)} onChange={replacePlan} onError={showToast} />
            ))}
          </View>
        ))}

        {data && data.openPolls.length > 0 ? (
          <>
            <Text style={ts.label}>{t('openPolls')}</Text>
            {data.openPolls.map(p => <PollRow key={p.umfrageId} poll={p} onPress={() => router.push({ pathname: '/umfrage/[id]', params: { id: p.umfrageId } } as never)} />)}
          </>
        ) : null}
      </ScrollView>
      {toast}
    </SafeAreaView>
  );
}

export function NextCard({ item, now, onPress, compact }: { item: TrainingItem; now: number; onPress: () => void; compact?: boolean }) {
  const t = useTrainingsT();
  const d = new Date(item.startsAtMs);
  const where = item.kind === 'plan' ? [item.groupTitle, item.meetingPoint] : [item.trainerName, item.place];
  const status = statusLine(item, t);
  return (
    <TouchableOpacity style={[s.next, compact && { marginBottom: 0 }]} onPress={onPress} activeOpacity={0.85} accessibilityRole="button" testID="trainings-next">
      <Text style={s.nextKicker}>{`${t('next')} · ${whenText(item.startsAtMs, now, daysUntil(item.startsAtMs, now), t).toUpperCase()}`}</Text>
      <Text style={s.nextWhen}>{`${formatDate(d, { weekday: 'short', day: '2-digit', month: '2-digit' })} · ${formatTime(d)}`}</Text>
      <Text style={s.nextSub} numberOfLines={2}>{[item.title, ...where].filter(Boolean).join(' · ')}{status ? ` · ${status.text}` : ''}</Text>
    </TouchableOpacity>
  );
}

function TrainingRow({ item, onOpen, onChange, onError }: {
  item: TrainingItem; onOpen: () => void; onChange: (p: MyPlan) => void; onError: (m: string) => void;
}) {
  const t = useTrainingsT();
  const d = new Date(item.startsAtMs);
  const status = statusLine(item, t);
  const who = item.kind === 'plan' ? item.groupTitle : (item.trainerName ?? '');
  return (
    <TouchableOpacity style={s.row} onPress={onOpen} activeOpacity={0.85} accessibilityRole="button"
      testID={`trainings-row-${item.kind === 'plan' ? item.planId : item.umfrageId}`}>
      <View style={s.day}>
        <Text style={s.dayWd}>{formatDate(d, { weekday: 'short' }).toUpperCase()}</Text>
        <Text style={s.dayNr}>{formatDate(d, { day: 'numeric' })}</Text>
      </View>
      <View style={ts.flex}>
        <Text style={ts.rowTitle} numberOfLines={1}>{`${item.title || who} · ${formatTime(d)}`}</Text>
        <Text style={ts.rowSub} numberOfLines={1}>{who}</Text>
        {status ? <Text style={[ts.pill, TONE[status.tone], { marginTop: 5 }]}>{status.text}</Text> : null}
      </View>
      {item.kind === 'plan' ? <SignupButton plan={item} onChange={onChange} onError={onError} /> : null}
    </TouchableOpacity>
  );
}

function PollRow({ poll, onPress }: { poll: OpenPoll; onPress: () => void }) {
  const t = useTrainingsT();
  const due = poll.answerUntilMs ? t('pollDue', { date: formatDate(new Date(poll.answerUntilMs), { weekday: 'short', day: '2-digit', month: '2-digit' }) }) : t('pollOpen');
  return (
    <TouchableOpacity style={[s.row, s.pollRow]} onPress={onPress} activeOpacity={0.85} accessibilityRole="button" testID={`trainings-poll-${poll.umfrageId}`}>
      <View style={s.day}><Text style={s.dayNr}>🗳</Text></View>
      <View style={ts.flex}>
        <Text style={ts.rowTitle} numberOfLines={1}>{poll.title}</Text>
        <Text style={ts.rowSub} numberOfLines={2}>{[poll.trainerName, due].filter(Boolean).join(' · ')}</Text>
      </View>
      {poll.answered ? <Text style={[ts.pill, ts.pillMuted]}>{t('pollAnswered')}</Text>
        : <View style={ts.btnGhost}><Text style={ts.btnGhostTxt}>{t('answer')}</Text></View>}
    </TouchableOpacity>
  );
}

const s = StyleSheet.create({
  next: { borderRadius: 22, padding: 16, backgroundColor: `${C.accent}14`, borderWidth: 1, borderColor: `${C.accent}55`, marginBottom: 4 },
  nextKicker: { fontSize: 11, color: C.accent, fontWeight: '900', letterSpacing: 1 },
  nextWhen: { fontSize: 26, color: C.white, fontWeight: '900', marginTop: 4 },
  nextSub: { fontSize: 13, color: C.textMuted, marginTop: 3, lineHeight: 18 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderRadius: 16, backgroundColor: C.card, borderWidth: 1, borderColor: C.border, marginBottom: 8 },
  pollRow: { borderStyle: 'dashed', borderColor: `${C.warning}66` },
  day: { width: 46, borderRadius: 12, backgroundColor: C.cardAlt, alignItems: 'center', paddingVertical: 6 },
  dayWd: { fontSize: 10, color: C.textMuted, fontWeight: '800' },
  dayNr: { fontSize: 18, color: C.white, fontWeight: '900' },
});
