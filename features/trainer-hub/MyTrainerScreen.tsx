import { useCallback, useRef, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { C } from '@/constants/colors';
import { useSession } from '@/hooks/useSession';
import { formatDate, formatTime } from '@/i18n/format';
import { getSharedPlans } from '@/services/trainingPlanService';
import { getMyInvitations } from '@/services/umfrageService';
import { getMyTrainings } from '@/services/trainingsService';
import { buildMyTrainerView, type MyTrainerView } from './myTrainerModel';
import { useTrainerStartT } from './i18nStart';
import { useT } from '@/i18n';
import { STACK_SCREEN_EDGES } from '@/lib/safeAreaEdges';

type IconName = React.ComponentProps<typeof Ionicons>['name'];

// Seite «Meine Trainer:in» für Kund:innen (Mockup trainer.png D, 11.12.2026).
// Params: id = Verbindung, trainerId = Nutzer-ID der Trainer:in, name, status.
export function MyTrainerScreen() {
  const t = useTrainerStartT();
  const { t: tc } = useT();
  const router = useRouter();
  const { session } = useSession();
  const meId = session?.user.id;
  const { id, trainerId, name, status } = useLocalSearchParams<{ id: string; trainerId?: string; name?: string; status?: string }>();
  const display = name || t('myTrainerEyebrow');
  const accepted = status === 'accepted';
  const [view, setView] = useState<MyTrainerView | null>(null);
  const [failed, setFailed] = useState(false);
  const [loading, setLoading] = useState(false);
  const run = useRef(0);

  const load = useCallback(() => {
    if (!meId || !trainerId || !accepted) return;
    const mine = ++run.current;
    setLoading(true);
    Promise.allSettled([getSharedPlans(meId), getMyInvitations(meId), getMyTrainings()]).then(([plans, polls, trainings]) => {
      if (mine !== run.current) return;
      const okTrainings = trainings.status === 'fulfilled' && !trainings.value.error ? trainings.value.data : null;
      setFailed(plans.status === 'rejected' || polls.status === 'rejected' || okTrainings === null);
      setView(buildMyTrainerView(trainerId, {
        plans: plans.status === 'fulfilled' ? plans.value : null,
        polls: polls.status === 'fulfilled' ? polls.value : null,
        trainings: okTrainings,
        nowMs: Date.now(),
      }));
      setLoading(false);
    });
  }, [meId, trainerId, accepted]);
  useFocusEffect(useCallback(() => { load(); return () => { run.current += 1; }; }, [load]));

  const chat = () => router.push(`/chat/${id}?name=${encodeURIComponent(name ?? '')}` as never);
  const permissions = () => router.push(`/connection/${id}?name=${encodeURIComponent(name ?? '')}` as never);
  const next = view?.next ?? null;

  return (
    <SafeAreaView style={s.safe} edges={STACK_SCREEN_EDGES}>
      <View style={s.header}>
        <TouchableOpacity style={s.back} onPress={() => router.back()} hitSlop={8} accessibilityRole="button" accessibilityLabel={tc('common.back')}>
          <Ionicons name="chevron-back" size={22} color={C.white} />
        </TouchableOpacity>
        <View style={s.flex}>
          <Text style={s.eyebrow}>{t('myTrainerEyebrow').toUpperCase()}</Text>
          <Text style={s.title} numberOfLines={1} accessibilityRole="header">{display}</Text>
        </View>
      </View>
      <ScrollView contentContainerStyle={s.content} refreshControl={<RefreshControl refreshing={loading} onRefresh={load} tintColor={C.accent} />}>
        {!accepted ? <Text style={s.note}>{t('pending')}</Text> : null}
        {accepted && failed ? <Text style={s.note} accessibilityRole="alert">{t('loadFailed')}</Text> : null}
        {accepted ? (
          <>
            <Text style={s.section}>{t('nextTraining').toUpperCase()}</Text>
            <Row icon="calendar-outline" testID="my-trainer-next"
              title={next ? `${formatDate(new Date(next.startsAtMs))} · ${formatTime(new Date(next.startsAtMs))}` : t('nextTrainingNone')}
              sub={next ? `${next.title}${next.kind === 'plan' ? ` · ${next.groupTitle}` : ''}` : t('nextTrainingAll')}
              onPress={() => router.push('/trainings' as never)} />
            {(view?.openPolls ?? []).length ? <Text style={s.section}>{t('openPolls').toUpperCase()}</Text> : null}
            {(view?.openPolls ?? []).map(poll => (
              <Row key={poll.id} icon="list-outline" warn title={poll.titel || poll.training_arten.join(', ') || t('openPolls')}
                sub={poll.trainer_name} onPress={() => router.push(`/umfrage/${poll.id}` as never)} />
            ))}
            <View style={s.gap} />
            <Row icon="clipboard-outline" title={t('plans')} testID="my-trainer-plans"
              sub={view && view.plans.length ? t('plansCount', { count: view.plans.length }) : t('plansNone')}
              onPress={() => router.push('/plaene' as never)} />
            <Row icon="chatbubble-ellipses-outline" title={t('message')} sub={t('messageSub', { name: display })} onPress={chat} />
          </>
        ) : null}
        <Row icon="lock-closed-outline" title={t('permissions', { name: display })} sub={t('permissionsSub')} onPress={permissions} />
      </ScrollView>
    </SafeAreaView>
  );
}

function Row({ icon, title, sub, onPress, warn, testID }: { icon: IconName; title: string; sub: string; onPress: () => void; warn?: boolean; testID?: string }) {
  return (
    <TouchableOpacity style={[s.row, warn && s.rowWarn]} onPress={onPress} activeOpacity={0.85} accessibilityRole="button"
      accessibilityLabel={`${title}. ${sub}`} testID={testID}>
      <View style={s.rowIcon}><Ionicons name={icon} size={18} color={warn ? C.warning : C.accent} /></View>
      <View style={s.flex}>
        <Text style={s.rowTitle} numberOfLines={2}>{title}</Text>
        <Text style={s.rowSub} numberOfLines={2}>{sub}</Text>
      </View>
      <Ionicons name="chevron-forward" size={17} color={C.subtle} />
    </TouchableOpacity>
  );
}

const s = StyleSheet.create({
  safe:     { flex: 1, backgroundColor: C.bg },
  header:   { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingTop: 8, paddingBottom: 14 },
  back:     { width: 38, height: 38, borderRadius: 12, backgroundColor: C.cardAlt, borderWidth: 1, borderColor: C.border, alignItems: 'center', justifyContent: 'center' },
  flex:     { flex: 1 },
  eyebrow:  { fontSize: 10.5, color: C.accent, fontWeight: '800', letterSpacing: 1.2 },
  title:    { fontSize: 22, color: C.white, fontWeight: '900' },
  content:  { paddingHorizontal: 16, paddingBottom: 60, gap: 9 },
  section:  { fontSize: 11, color: C.muted, fontWeight: '900', letterSpacing: 1.2, marginTop: 10 },
  note:     { fontSize: 13.5, color: C.muted, lineHeight: 19 },
  gap:      { height: 6 },
  row:      { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 60, borderRadius: 16, borderWidth: 1, borderColor: C.border, backgroundColor: C.card, paddingHorizontal: 13, paddingVertical: 10 },
  rowWarn:  { borderColor: 'rgba(255,181,71,0.4)', backgroundColor: 'rgba(255,181,71,0.10)' },
  rowIcon:  { width: 34, height: 34, borderRadius: 10, backgroundColor: C.cardAlt, alignItems: 'center', justifyContent: 'center' },
  rowTitle: { fontSize: 15, color: C.white, fontWeight: '800' },
  rowSub:   { fontSize: 12.5, color: C.muted, marginTop: 2 },
});
