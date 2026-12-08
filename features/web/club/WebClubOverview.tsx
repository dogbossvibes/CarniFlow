import { useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View, type PressableStateCallbackType, type ViewStyle } from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { C } from '@/constants/colors';
import { formatTime } from '@/i18n/format';
import { GroupChatCard } from '@/features/community/GroupChatCard';
import { useWebT, type WebKey } from '../webI18n';
import { clubNavTarget } from './WebClubFrame';
import { buildTodos, daysBetween, filterAgenda, nextOf, type AgendaFilter, type AgendaRow, type AgendaStatus, type TodoItem } from './clubOverviewModel';
import { useClubOverview } from './useClubOverview';

// Vereins-Übersicht im Browser (Mockup web-planer/mockup-vereins-uebersicht.png).
// Nur Anzeige und Sprünge zu den bestehenden Seiten; gespeichert wird dort wie bisher.

const STATUS: Record<AgendaStatus, { key: WebKey; tone: 'ok' | 'muted' | 'warn' }> = {
  draft: { key: 'stDraft', tone: 'muted' }, published: { key: 'stPublished', tone: 'ok' }, started: { key: 'stStarted', tone: 'ok' },
  entryOpen: { key: 'stEntryOpen', tone: 'ok' }, entryClosed: { key: 'stEntryClosed', tone: 'warn' },
};

const dayDate = (day: string) => new Date(`${day}T12:00:00`);
const shortDate = (day: string) => dayDate(day).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
const hover = (base: ViewStyle, extra: ViewStyle | null = null) => (st: PressableStateCallbackType) =>
  [base, extra, (st as PressableStateCallbackType & { hovered?: boolean }).hovered ? s.hover : null];

export function WebClubOverview({ groupId }: { groupId: string }) {
  const w = useWebT();
  const router = useRouter();
  const { data, error, reload } = useClubOverview(groupId);
  const [filter, setFilter] = useState<AgendaFilter>('all');

  if (!data) {
    return (
      <View style={s.center}>
        {error ? (
          <>
            <Text style={s.body}>{w('loadFailed')}</Text>
            <Pressable accessibilityRole="button" style={[s.btn, { marginTop: 12 }]} onPress={() => { void reload(); }}><Text style={s.btnText}>{w('retryLoad')}</Text></Pressable>
          </>
        ) : <ActivityIndicator size="large" color={C.trackPrimary} />}
      </View>
    );
  }

  const { group, agenda, today } = data;
  const nextPlan = nextOf(agenda, 'plan');
  const nextExam = nextOf(agenda, 'exam');
  const first = agenda.find(r => r.status !== 'draft');
  const inDays = first ? daysBetween(today, first.day) : null;
  const todos = buildTodos({ requestCount: data.requestCount, agenda, deadline: data.deadline, today });
  const rows = filterAgenda(agenda, filter);

  const openRow = (r: Pick<AgendaRow, 'kind' | 'id'>) => router.navigate((r.kind === 'plan'
    ? { pathname: '/groups/plan/[id]', params: { id: r.id, groupId } }
    : { pathname: '/groups/exam/[id]', params: { id: r.id, groupId } }) as never);
  const openTodo = (t: TodoItem) => {
    if (t.kind === 'requests') router.navigate(clubNavTarget('members', groupId) as never);
    else if (t.targetId && t.agendaKind) openRow({ kind: t.agendaKind, id: t.targetId });
  };
  const deadlineDays = data.deadline ? daysBetween(today, data.deadline.deadline) : null;

  return (
    <ScrollView style={s.root} contentContainerStyle={s.content}>
      <View style={s.head}>
        <View style={{ flex: 1 }}>
          <Text style={s.h1} accessibilityRole="header">{w('navOverview')}</Text>
          <Text style={s.sub}>{[
            w('ovMembers', { n: group.members.length }),
            inDays === null ? w('ovNextNone') : inDays <= 0 ? w('ovNextToday') : w('ovNextIn', { n: inDays }),
          ].join(' · ')}</Text>
        </View>
        {data.canPlanExam ? (
          <Pressable accessibilityRole="button" testID="ov-new-exam" style={hover(s.btnGhost)} onPress={() => router.navigate({ pathname: '/groups/exam/edit', params: { groupId } } as never)}>
            <Text style={s.btnGhostText}>{w('newExam')}</Text>
          </Pressable>
        ) : null}
        {data.canPlan ? (
          <Pressable accessibilityRole="button" testID="ov-new-plan" style={s.btn} onPress={() => router.navigate({ pathname: '/groups/plan/edit', params: { groupId } } as never)}>
            <Text style={s.btnText}>{w('newPlan')}</Text>
          </Pressable>
        ) : null}
      </View>

      <View style={s.kpis}>
        <Kpi label={w('kNextPlan')} value={nextPlan ? shortDate(nextPlan.day) : w('kNone')}
          sub={nextPlan ? [nextPlan.startsAtMs ? formatTime(new Date(nextPlan.startsAtMs)) : null, nextPlan.place, nextPlan.count !== null ? w('kYes', { n: nextPlan.count }) : null].filter(Boolean).join(' · ') : null}
          onPress={nextPlan ? () => openRow(nextPlan) : undefined} testID="kpi-plan" />
        <Kpi label={w('kNextExam')} value={nextExam ? shortDate(nextExam.day) : w('kNone')}
          sub={nextExam ? [nextExam.title, w('kStarts', { n: nextExam.count ?? 0 })].join(' · ') : null}
          onPress={nextExam ? () => openRow(nextExam) : undefined} testID="kpi-exam" />
        <Kpi label={w('kMembers')} value={String(group.members.length)}
          sub={data.requestCount > 0 ? w('kRequests', { n: data.requestCount }) : w('kNoRequests')}
          onPress={() => router.navigate(clubNavTarget('members', groupId) as never)} testID="kpi-members" />
        <Kpi label={w('kDeadline')} value={deadlineDays === null ? '–' : deadlineDays <= 0 ? w('kDeadlineToday') : w('kDeadlineIn', { n: deadlineDays })}
          sub={data.deadline ? `${data.deadline.title} · ${shortDate(data.deadline.deadline)}` : w('kNoDeadline')}
          onPress={data.deadline ? () => openRow({ kind: 'exam', id: data.deadline!.examId }) : undefined} testID="kpi-deadline" />
      </View>

      <View style={s.grid}>
        <View style={[s.card, s.agenda]}>
          <View style={s.cardHead}>
            <Text style={s.cardTitle}>{w('agTitle')}</Text>
            <View style={s.seg} accessibilityRole="tablist">
              {(['all', 'plan', 'exam'] as AgendaFilter[]).map(f => (
                <Pressable key={f} accessibilityRole="tab" accessibilityState={{ selected: f === filter }} testID={`ag-filter-${f}`}
                  style={[s.segItem, f === filter ? s.segOn : null]} onPress={() => setFilter(f)}>
                  <Text style={[s.segText, f === filter ? s.segTextOn : null]}>{w(f === 'all' ? 'fAll' : f === 'plan' ? 'fPlan' : 'fExam')}</Text>
                </Pressable>
              ))}
            </View>
          </View>
          <View style={s.tr}>
            <Text style={[s.th, s.cDate]}>{w('colDate')}</Text>
            <Text style={[s.th, s.cEvent]}>{w('colEvent')}</Text>
            <Text style={[s.th, s.cKind]}>{w('colKind')}</Text>
            <Text style={[s.th, s.cCount]}>{w('colCount')}</Text>
            <Text style={[s.th, s.cStatus]}>{w('colStatus')}</Text>
          </View>
          {rows.length === 0 ? <Text style={[s.body, { paddingVertical: 18 }]}>{w('agEmpty')}</Text> : null}
          {rows.map(r => {
            const st = STATUS[r.status];
            const d = dayDate(r.day);
            const members = group.members.length;
            return (
              <Pressable key={`${r.kind}-${r.id}`} accessibilityRole="link" testID={`ag-row-${r.id}`} style={hover(s.row)} onPress={() => openRow(r)}>
                <View style={s.cDate}>
                  <View style={s.cal}>
                    <Text style={s.calMonth}>{d.toLocaleDateString(undefined, { month: 'short' }).replace('.', '')}</Text>
                    <Text style={s.calDay}>{d.getDate()}</Text>
                  </View>
                </View>
                <View style={s.cEvent}>
                  <Text style={s.rowTitle} numberOfLines={1}>{r.title}</Text>
                  <Text style={s.rowSub} numberOfLines={1}>{[
                    d.toLocaleDateString(undefined, { weekday: 'long' }), r.startsAtMs ? formatTime(new Date(r.startsAtMs)) : null, r.place,
                  ].filter(Boolean).join(' · ')}</Text>
                </View>
                <View style={s.cKind}>
                  <View style={[s.tag, r.kind === 'plan' ? s.tagPlan : s.tagExam]}>
                    <Text style={[s.tagText, r.kind === 'plan' ? s.tagPlanText : s.tagExamText]}>{w(r.kind === 'plan' ? 'kindPlan' : 'kindExam')}</Text>
                  </View>
                </View>
                <View style={s.cCount}>
                  {r.count === null || r.status === 'draft' ? <Text style={s.rowSub}>–</Text> : r.kind === 'plan' ? (
                    <>
                      <View style={s.mini}><View style={[s.miniFill, { width: `${Math.min(100, Math.round((r.count / Math.max(1, members)) * 100))}%` }]} /></View>
                      <Text style={s.rowSub}>{`${r.count} / ${members}`}</Text>
                    </>
                  ) : <Text style={s.rowSub}>{w('kStarts', { n: r.count })}</Text>}
                </View>
                <View style={s.cStatus}>
                  <View style={[s.tag, st.tone === 'ok' ? s.tagOk : st.tone === 'warn' ? s.tagWarn : s.tagMuted]}>
                    <Text style={[s.tagText, st.tone === 'ok' ? s.tagOkText : st.tone === 'warn' ? s.tagWarnText : s.tagMutedText]}>{w(st.key)}</Text>
                  </View>
                </View>
              </Pressable>
            );
          })}
          <Text style={s.foot}>{w('agHint')}</Text>
        </View>

        <View style={s.right}>
          <View style={s.card}>
            <View style={s.cardHead}>
              <Text style={s.cardTitle}>{w('todoTitle')}</Text>
              <Text style={[s.rowSub, { marginLeft: 'auto' }]}>{todos.length ? w('todoOpen', { n: todos.length }) : ''}</Text>
            </View>
            {todos.length === 0 ? <Text style={s.body}>{w('todoNone')}</Text> : null}
            <View style={{ gap: 8 }}>
              {todos.map(t => (
                <Pressable key={t.key} accessibilityRole="button" testID={`todo-${t.key}`} style={hover(s.todo)} onPress={() => openTodo(t)}>
                  <View style={[s.dot, { backgroundColor: t.kind === 'requests' ? C.trackPrimary : t.kind === 'deadline' ? '#FFD34D' : '#8FB6FF' }]} />
                  <View style={{ flex: 1 }}>
                    <Text style={s.rowTitle} numberOfLines={1}>{t.kind === 'requests' ? w('todoRequests', { n: t.count ?? 0 }) : `${t.day ? shortDate(t.day) : ''} · ${t.title}`}</Text>
                    <Text style={s.rowSub}>{t.kind === 'requests' ? w('todoRequestsSub') : t.kind === 'deadline' ? w('todoDeadlineSub', { date: shortDate(t.day ?? today) }) : w('todoDraftSub')}</Text>
                  </View>
                  <Text style={s.go}>{w('todoGo')}</Text>
                  <Ionicons name="chevron-forward" size={14} color={C.trackPrimary} accessible={false} />
                </Pressable>
              ))}
            </View>
          </View>
          <GroupChatCard groupId={groupId} groupTitle={group.title} />
        </View>
      </View>
    </ScrollView>
  );
}

function Kpi({ label, value, sub, onPress, testID }: { label: string; value: string; sub: string | null; onPress?: () => void; testID: string }) {
  return (
    <Pressable accessibilityRole={onPress ? 'button' : undefined} disabled={!onPress} testID={testID} style={hover(s.kpi)} onPress={onPress}>
      <Text style={s.kpiLabel}>{label}</Text>
      <Text style={s.kpiValue} numberOfLines={1}>{value}</Text>
      {sub ? <Text style={s.rowSub} numberOfLines={2}>{sub}</Text> : null}
    </Pressable>
  );
}

const s = StyleSheet.create({
  root: { flex: 1 },
  content: { padding: 24, gap: 18, maxWidth: 1480 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  head: { flexDirection: 'row', alignItems: 'flex-end', gap: 10 },
  h1: { color: C.white, fontSize: 26, fontWeight: '800', letterSpacing: -0.3 },
  sub: { color: C.muted, fontSize: 14, marginTop: 4 },
  body: { color: C.muted, fontSize: 14 },
  btn: { backgroundColor: C.trackPrimary, borderRadius: 10, paddingVertical: 10, paddingHorizontal: 16 },
  btnText: { color: C.accentText, fontWeight: '800', fontSize: 14 },
  btnGhost: { borderWidth: 1, borderColor: '#2A3C40', borderRadius: 10, paddingVertical: 10, paddingHorizontal: 16 },
  btnGhostText: { color: C.white, fontWeight: '700', fontSize: 14 },
  hover: { backgroundColor: 'rgba(255,255,255,0.035)' },
  kpis: { flexDirection: 'row', gap: 14 },
  kpi: { flex: 1, minWidth: 0, backgroundColor: C.card, borderWidth: 1, borderColor: C.border, borderRadius: 14, paddingVertical: 14, paddingHorizontal: 16, gap: 4 },
  kpiLabel: { color: C.muted, fontSize: 11, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 1 },
  kpiValue: { color: C.white, fontSize: 21, fontWeight: '800', marginTop: 4 },
  grid: { flexDirection: 'row', gap: 16, alignItems: 'flex-start' },
  agenda: { flex: 1.65 },
  right: { flex: 1, gap: 16 },
  card: { backgroundColor: C.card, borderWidth: 1, borderColor: C.border, borderRadius: 14, padding: 16, minWidth: 0 },
  cardHead: { flexDirection: 'row', alignItems: 'center', gap: 14, marginBottom: 10 },
  cardTitle: { color: C.white, fontSize: 15, fontWeight: '800' },
  seg: { flexDirection: 'row', backgroundColor: C.bg, borderWidth: 1, borderColor: C.border, borderRadius: 9, padding: 3 },
  segItem: { paddingVertical: 4, paddingHorizontal: 10, borderRadius: 6 },
  segOn: { backgroundColor: 'rgba(0,255,204,0.14)' },
  segText: { color: C.muted, fontSize: 12, fontWeight: '600' },
  segTextOn: { color: C.trackPrimary },
  tr: { flexDirection: 'row', alignItems: 'center', paddingVertical: 7, paddingHorizontal: 8, borderBottomWidth: 1, borderBottomColor: C.border },
  th: { color: C.muted, fontSize: 10.5, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.8 },
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: 10, paddingHorizontal: 8, borderBottomWidth: 1, borderBottomColor: '#161B1C', borderRadius: 8 },
  cDate: { width: 64 },
  cEvent: { flex: 1, minWidth: 0, paddingRight: 12 },
  cKind: { width: 110 },
  cCount: { width: 110 },
  cStatus: { width: 150 },
  cal: { width: 42, alignItems: 'center', borderRadius: 9, borderWidth: 1, borderColor: '#253235', backgroundColor: C.bg, paddingVertical: 4 },
  calMonth: { color: C.muted, fontSize: 9.5, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.6 },
  calDay: { color: C.white, fontSize: 16, fontWeight: '800' },
  rowTitle: { color: C.white, fontSize: 14, fontWeight: '700' },
  rowSub: { color: C.muted, fontSize: 12.5, marginTop: 2 },
  tag: { alignSelf: 'flex-start', borderRadius: 20, paddingVertical: 3, paddingHorizontal: 9 },
  tagText: { fontSize: 11.5, fontWeight: '700' },
  tagPlan: { backgroundColor: '#15202A' }, tagPlanText: { color: '#8FB6FF' },
  tagExam: { backgroundColor: '#3A3210' }, tagExamText: { color: '#FFD34D' },
  tagOk: { backgroundColor: 'rgba(0,255,204,0.12)' }, tagOkText: { color: C.trackPrimary },
  tagWarn: { backgroundColor: '#3A1715' }, tagWarnText: { color: '#FF8A80' },
  tagMuted: { backgroundColor: '#1A2020' }, tagMutedText: { color: '#9FB3AD' },
  mini: { height: 5, width: 84, backgroundColor: '#1C2526', borderRadius: 4, overflow: 'hidden' },
  miniFill: { height: '100%', backgroundColor: C.trackPrimary },
  foot: { color: C.muted, fontSize: 12, marginTop: 10 },
  todo: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: C.bg, borderWidth: 1, borderColor: C.border, borderRadius: 11, paddingVertical: 10, paddingHorizontal: 12 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  go: { color: C.trackPrimary, fontSize: 12.5, fontWeight: '700' },
});
