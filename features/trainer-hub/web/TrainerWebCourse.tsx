import { useState } from 'react';
import { ActivityIndicator, Platform, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useRouter } from 'expo-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { C } from '@/constants/colors';
import { getCourseMatrix, setAttendance, setCourseMinPresent } from '@/services/trainerHubService';
import { heldPlans, nextMark, presentCount, quotaSummary, setMark, type CourseMatrix, type MarkStatus } from '../webModel';
import { useTrainerWebT } from '../i18nWeb';
import { TRAINER_WEB_REFRESH, useTrainerGroups } from './TrainerWebOverview';
import { TrainerWebFrame, webStyles as w } from './TrainerWebFrame';

// Kurs als Tabelle (Mockup Bild 2): Teilnehmende × Termine, ein Klick setzt die Anwesenheit
// (✓ → E → – → leer). Gleiche Daten wie «Anwesenheit» in der App.

const CELL: Record<MarkStatus, { label: string; bg: string; fg: string }> = {
  present: { label: '✓', bg: C.accentDim, fg: C.accent },
  excused: { label: 'E', bg: C.warningDim, fg: C.warning },
  absent: { label: '–', bg: C.dangerDim, fg: C.danger },
};
const colDate = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'numeric' });

export function TrainerWebCourse({ groupId }: { groupId: string | null }) {
  const tw = useTrainerWebT();
  const router = useRouter();
  const qc = useQueryClient();
  const wide = useWindowDimensions().width >= 1200;
  const groups = useTrainerGroups();
  const courses = (groups.data ?? []).filter(g => g.open && g.canAnnounce);
  const active = groupId && courses.some(g => g.groupId === groupId) ? groupId : courses[0]?.groupId ?? null;
  const key = ['trainerWeb', 'course', active] as const;
  const matrix = useQuery({ queryKey: key, queryFn: () => getCourseMatrix(active as string), enabled: !!active, refetchInterval: TRAINER_WEB_REFRESH.ms });
  const [failed, setFailed] = useState(false);

  if (!groups.data) {
    return <View style={s.center}>{groups.isError ? <Text style={w.body}>{tw('loadFailed')}</Text> : <ActivityIndicator color={C.accent} size="large" />}</View>;
  }
  const m = matrix.data ?? null;
  // Laufendes Neuladen abbrechen, damit es die sofort sichtbare Änderung nicht überschreibt.
  const update = (fn: (x: CourseMatrix) => CourseMatrix) => {
    void qc.cancelQueries({ queryKey: key });
    qc.setQueryData<CourseMatrix | null>(key, x => (x ? fn(x) : x));
  };

  const tap = async (userId: string, planId: string, current: MarkStatus | undefined) => {
    const next = nextMark(current);
    setFailed(false);
    update(x => setMark(x, userId, planId, next));
    const ok = await setAttendance(planId, userId, next).catch(() => false);
    if (!ok) { update(x => setMark(x, userId, planId, current ?? 'open')); setFailed(true); }
  };
  const changeMin = async (min: number | null) => {
    if (!m || !active) return;
    const before = m.minPresent;
    update(x => ({ ...x, minPresent: min }));
    const ok = await setCourseMinPresent(active, min).catch(() => false);
    if (!ok) { update(x => ({ ...x, minPresent: before })); setFailed(true); }
  };

  const held = m ? heldPlans(m) : [];
  const heldIds = new Set(held.map(p => p.planId));
  const quota = m ? quotaSummary(m) : { reached: 0, open: 0 };

  return (
    <TrainerWebFrame area="course" groups={groups.data} activeGroupId={active}>
      <View style={[w.cardHead, { flexWrap: 'wrap' }]}>
        <View style={w.chips}>
          {courses.map(g => (
            <Pressable key={g.groupId} accessibilityRole="tab" accessibilityState={{ selected: g.groupId === active }}
              onPress={() => router.setParams({ groupId: g.groupId } as never)} style={[w.chip, g.groupId === active && w.chipOn]}>
              <Text style={[w.chipText, g.groupId === active && w.chipTextOn]}>{g.title}</Text>
            </Pressable>
          ))}
        </View>
        {active ? (
          <View style={w.chips}>
            <Pressable accessibilityRole="button" style={w.btnGhost} testID="tw-homework"
              onPress={() => router.navigate({ pathname: '/trainer-web', params: { groupId: active } } as never)}>
              <Text style={w.btnGhostText}>{tw('homework')}</Text>
            </Pressable>
            {Platform.OS === 'web' ? (
              <Pressable accessibilityRole="button" style={w.btnGhost} onPress={() => { (globalThis as { print?: () => void }).print?.(); }}>
                <Text style={w.btnGhostText}>{tw('print')}</Text>
              </Pressable>
            ) : null}
          </View>
        ) : null}
      </View>
      {failed ? <Text style={w.error} accessibilityRole="alert">{tw('saveFailed')}</Text> : null}
      {!active ? <Text style={w.mut}>{tw('noTrainings')}</Text> : !m ? (
        matrix.isError ? <Text style={w.error}>{tw('loadFailed')}</Text> : <ActivityIndicator color={C.accent} />
      ) : (
        <View style={[s.grid, wide && s.gridWide]}>
          <View style={[w.card, s.tableCard]} testID="tw-matrix">
            <View style={w.cardHead}>
              <Text style={w.cardTitle}>{tw('courseSummary', { total: m.plans.length, held: held.length })}</Text>
              <Text style={w.mut}>{tw('courseTapHint')}</Text>
            </View>
            {m.plans.length === 0 ? <Text style={w.mut}>{tw('courseEmpty')}</Text> : m.people.length === 0 ? <Text style={w.mut}>{tw('courseNoPeople')}</Text> : (
              <ScrollView horizontal>
                <View>
                  <View style={s.tr}>
                    <Text style={[s.th, s.nameCol]}>{tw('colPerson')}</Text>
                    {m.plans.map(p => <Text key={p.planId} style={[s.th, s.cellCol]} accessibilityLabel={p.title}>{colDate(p.startsAt)}</Text>)}
                    <Text style={[s.th, s.cellCol]}>{tw('colQuota')}</Text>
                  </View>
                  {m.people.map(person => (
                    <View key={person.userId} style={s.tr}>
                      <Text style={[w.body, s.nameCol]} numberOfLines={1}>{person.name}</Text>
                      {m.plans.map(p => {
                        const mark = person.marks[p.planId];
                        const canTap = heldIds.has(p.planId);
                        const look = mark ? CELL[mark] : null;
                        return (
                          <View key={p.planId} style={s.cellCol}>
                            <Pressable accessibilityRole="button" disabled={!canTap} testID={`tw-cell-${person.userId}-${p.planId}`}
                              accessibilityLabel={`${person.name} ${colDate(p.startsAt)}`}
                              onPress={() => { void tap(person.userId, p.planId, mark); }}
                              style={[s.cell, { backgroundColor: look?.bg ?? C.cardAlt }, !canTap && { opacity: 0.4 }]}>
                              <Text style={[s.cellText, { color: look?.fg ?? C.subtle }]}>{look?.label ?? '·'}</Text>
                            </Pressable>
                          </View>
                        );
                      })}
                      <Text style={[w.body, s.cellCol, { textAlign: 'center' }]}>{presentCount(m, person)}/{held.length}</Text>
                    </View>
                  ))}
                </View>
              </ScrollView>
            )}
          </View>
          <View style={[w.card, wide && { width: 300 }]} testID="tw-quota">
            <Text style={w.cardTitle}>{tw('confirmation')}</Text>
            <Text style={[w.mut, { lineHeight: 18 }]}>{tw('confirmationHint')}</Text>
            <Text style={w.label}>{tw('minLabel')}</Text>
            <View style={[w.chips, { alignItems: 'center' }]}>
              <Pressable accessibilityRole="button" accessibilityLabel="−" style={w.btnGhost} testID="tw-min-down"
                onPress={() => { void changeMin(m.minPresent == null || m.minPresent <= 1 ? null : m.minPresent - 1); }}>
                <Text style={w.btnGhostText}>−</Text>
              </Pressable>
              <Text style={[w.body, { minWidth: 150, textAlign: 'center' }]} testID="tw-min-value">
                {m.minPresent == null ? tw('minNone') : tw('minOf', { min: m.minPresent, total: m.plans.length })}
              </Text>
              <Pressable accessibilityRole="button" accessibilityLabel="+" style={w.btnGhost} testID="tw-min-up"
                onPress={() => { void changeMin(Math.min(100, (m.minPresent ?? 0) + 1)); }}>
                <Text style={w.btnGhostText}>+</Text>
              </Pressable>
            </View>
            {m.minPresent != null ? (
              <>
                <View style={w.line}><Text style={w.body}>{tw('reached')}</Text><View style={w.pill}><Text style={w.pillText}>{quota.reached}</Text></View></View>
                <View style={w.line}><Text style={w.body}>{tw('notReached')}</Text><View style={[w.pill, w.pillWarn]}><Text style={[w.pillText, w.pillWarnText]}>{quota.open}</Text></View></View>
              </>
            ) : null}
          </View>
        </View>
      )}
    </TrainerWebFrame>
  );
}

const s = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  grid: { gap: 16 },
  gridWide: { flexDirection: 'row', alignItems: 'flex-start' },
  tableCard: { flex: 1 },
  tr: { flexDirection: 'row', alignItems: 'center', minHeight: 42, borderBottomWidth: 1, borderBottomColor: C.border },
  th: { color: C.textMuted, fontSize: 11, fontWeight: '700', textAlign: 'center' },
  nameCol: { width: 180, textAlign: 'left', paddingRight: 8 },
  cellCol: { width: 64, alignItems: 'center' },
  cell: { width: 34, height: 28, borderRadius: 7, alignItems: 'center', justifyContent: 'center' },
  cellText: { fontWeight: '800', fontSize: 13 },
});
