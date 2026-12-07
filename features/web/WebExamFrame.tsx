import { useCallback, useState, type ReactNode } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { C } from '@/constants/colors';
import { isoDay } from '@/features/exam-plan/model';
import type { ClubExam } from '@/features/tracking-exchange/groups/examService';
import { useGroupServices } from '@/features/training-groups/groupHub';
import { sortExams } from '@/features/training-groups/exams/examLogic';
import { formatExamDate } from '@/features/training-groups/exams/format';
import { hasTrackKind } from '@/features/training-groups/exams/groundLogic';
import { useClubExamT } from '@/features/training-groups/exams/i18n';
import { useWebT } from './webI18n';

import { FRAME_MIN } from './frameSize';
import { WebClubFrame } from './club/WebClubFrame';

export { FRAME_MIN };
export type ExamTab = 'overview' | 'ground';

type Props = { examId: string; groupId?: string | null; active: ExamTab; children: ReactNode };

/**
 * Rahmen einer Vereinsprüfung im Browser am grossen Bildschirm: links die Prüfungen der Gruppe,
 * oben Reiter. In der App und in schmalen Fenstern unverändert nur der Inhalt.
 */
export function WebExamFrame(props: Props) {
  const { width } = useWindowDimensions();
  if (Platform.OS !== 'web' || width < FRAME_MIN || !props.examId) return <>{props.children}</>;
  return <Frame {...props} />;
}

function Frame({ examId, groupId: groupParam, active, children }: Props) {
  const w = useWebT();
  const tc = useClubExamT();
  const router = useRouter();
  const services = useGroupServices();
  const [exam, setExam] = useState<ClubExam | null>(null);
  const [list, setList] = useState<{ exams: ClubExam[]; canPlan: boolean } | null>(null);

  useFocusEffect(useCallback(() => {
    const exams = services.exams;
    if (!exams) return;
    let alive = true;
    (async () => {
      try {
        const one = await exams.get(examId);
        if (!alive) return;
        setExam(one.exam);
        const r = await exams.list(groupParam || one.exam.groupId);
        if (alive) setList({ exams: r.exams, canPlan: r.canPlan });
      } catch { /* Seitenleiste fehlt still; der Inhalt zeigt eigene Fehler */ }
    })();
    return () => { alive = false; };
  }, [services.exams, examId, groupParam]));

  const groupId = groupParam || exam?.groupId || '';
  const showGround = !!exam && hasTrackKind(exam.examKinds);
  const go = (tab: ExamTab) => {
    if (tab === active || !groupId) return;
    if (tab === 'ground') router.navigate({ pathname: '/groups/exam/ground', params: { examId, groupId } } as never);
    else router.navigate({ pathname: '/groups/exam/[id]', params: { id: examId, groupId } } as never);
  };
  const exams = list ? sortExams(list.exams, isoDay(new Date())) : [];
  const tabs = (inline = false) => (
    <View style={inline ? s.tabsInline : s.tabs} accessibilityRole="tablist">
      {(['overview', ...(showGround ? ['ground'] as const : [])] as ExamTab[]).map(tab => (
        <Pressable key={tab} accessibilityRole="tab" accessibilityState={{ selected: tab === active }} onPress={() => go(tab)}
          style={[s.tab, tab === active ? s.tabOn : null]} testID={`web-tab-${tab}`}>
          <Text style={[s.tabText, tab === active ? s.tabTextOn : null]}>{w(tab === 'ground' ? 'tabGround' : 'tabOverview')}</Text>
        </Pressable>
      ))}
    </View>
  );

  // Mit bekannter Gruppe: im Vereinsrahmen (Navigation «Prüfungen»), oben Pfad und Reiter.
  if (groupId) {
    return (
      <WebClubFrame groupId={groupId} active="exams">
        <View style={s.main}>
          <View style={s.crumbRow}>
            <Pressable accessibilityRole="link" onPress={() => router.navigate({ pathname: '/groups/[id]', params: { id: groupId, focus: 'exams' } } as never)}>
              <Text style={s.crumb}>{`${w('gExamsCrumb')} ›`}</Text>
            </Pressable>
            <Text style={s.crumbTitle} numberOfLines={1}>{exam ? `${exam.title} · ${formatExamDate(exam.examDate)}` : ''}</Text>
            {tabs(true)}
          </View>
          <View style={s.content}>{children}</View>
        </View>
      </WebClubFrame>
    );
  }

  return (
    <View style={s.root}>
      <View style={s.side} accessibilityRole="navigation">
        <ScrollView contentContainerStyle={s.sideContent}>
          {groupId ? (
            <Pressable accessibilityRole="link" style={s.item} onPress={() => router.navigate({ pathname: '/groups/[id]', params: { id: groupId } } as never)}>
              <Text style={s.itemText}>{w('sideBack')}</Text>
            </Pressable>
          ) : null}
          <Text style={s.h}>{w('sideExams')}</Text>
          {exams.map(e => {
            const on = e.examId === examId;
            return (
              <Pressable key={e.examId} accessibilityRole="link" accessibilityState={{ selected: on }} style={[s.item, on ? s.itemOn : null]} testID={`web-exam-${e.examId}`}
                onPress={() => { if (!on) router.navigate({ pathname: '/groups/exam/[id]', params: { id: e.examId, groupId } } as never); }}>
                <Text style={[s.itemText, on ? s.itemTextOn : null]} numberOfLines={1}>{formatExamDate(e.examDate)}</Text>
                <Text style={s.itemSub} numberOfLines={1}>{[e.title, e.status === 'draft' || e.status === 'cancelled' ? tc(`status.${e.status}`) : w('sideStarts', { n: e.startersCount })].join(' · ')}</Text>
              </Pressable>
            );
          })}
          {list?.canPlan && groupId ? (
            <Pressable accessibilityRole="button" style={s.item} onPress={() => router.navigate({ pathname: '/groups/exam/edit', params: { groupId } } as never)}>
              <Text style={s.itemText}>{w('sideNew')}</Text>
            </Pressable>
          ) : null}
          <Text style={s.sideHint}>{w('sideHint')}</Text>
        </ScrollView>
      </View>
      <View style={s.main}>
        {tabs()}
        <View style={s.content}>{children}</View>
      </View>
    </View>
  );
}
const s = StyleSheet.create({
  root: { flex: 1, flexDirection: 'row', backgroundColor: C.bg },
  side: { width: 230, borderRightWidth: 1, borderRightColor: C.border, backgroundColor: C.card },
  sideContent: { padding: 12, gap: 2 },
  h: { color: C.muted, fontSize: 11, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.6, marginTop: 14, marginBottom: 4, marginHorizontal: 10 },
  item: { paddingVertical: 8, paddingHorizontal: 10, borderRadius: 9, minHeight: 40, justifyContent: 'center' },
  itemOn: { backgroundColor: 'rgba(0,255,204,0.12)' },
  itemText: { color: C.white, fontSize: 14 },
  itemTextOn: { color: C.trackPrimary, fontWeight: '700' },
  itemSub: { color: C.muted, fontSize: 12, marginTop: 2 },
  sideHint: { color: C.muted, fontSize: 12, lineHeight: 17, marginTop: 24, marginHorizontal: 10 },
  main: { flex: 1 },
  tabs: { flexDirection: 'row', gap: 4, paddingHorizontal: 16, paddingTop: 10, borderBottomWidth: 1, borderBottomColor: C.border },
  tab: { paddingVertical: 10, paddingHorizontal: 16, borderBottomWidth: 2, borderBottomColor: 'transparent' },
  tabOn: { borderBottomColor: C.trackPrimary },
  tabText: { color: C.muted, fontSize: 14 },
  tabTextOn: { color: C.trackPrimary, fontWeight: '700' },
  content: { flex: 1, minHeight: 0 },
  tabsInline: { flexDirection: 'row', gap: 4, paddingTop: 6 },
  crumbRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingLeft: 20, borderBottomWidth: 1, borderBottomColor: C.border },
  crumb: { color: C.muted, fontSize: 13 },
  crumbTitle: { color: C.white, fontSize: 15, fontWeight: '700', maxWidth: 360, marginRight: 12 },
});
