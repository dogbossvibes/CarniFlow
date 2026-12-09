import { useCallback, useState } from 'react';
import { ActivityIndicator, ScrollView, Share, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import { C } from '@/constants/colors';
import { AnyvoButton } from '@/components/ui/AnyvoButton';
import { useToast } from '@/components/ui/Toast';
import { haptic } from '@/lib/haptics';
import { formatDate } from '@/i18n/format';
import { getAttendance, getCourseConfirmation, setAttendance } from '@/services/trainerHubService';
import { useTrainerHub3T } from './i18nStage3';
import {
  applyAttendance, attendanceCounts, type AttendanceList, type AttendancePerson, type AttendanceStatus, type CourseConfirmation,
} from './model';

const STATUS_COLOR: Record<AttendanceStatus, string> = { present: C.accent, excused: C.warning, absent: C.danger, open: C.muted };
const STATUS_KEY = { present: 'attPresent', excused: 'attExcused', absent: 'attAbsent', open: 'attOpen' } as const;
const CHOICES: { s: AttendanceStatus; mark: string }[] = [
  { s: 'present', mark: '✓' }, { s: 'excused', mark: 'E' }, { s: 'absent', mark: '–' },
];

const day = (iso: string, opts: Intl.DateTimeFormatOptions) => formatDate(new Date(iso), opts);

/** Text der Kursbestätigung (teilen als Nachricht oder in Notizen ablegen). */
export function confirmationText(c: CourseConfirmation, t: ReturnType<typeof useTrainerHub3T>): string {
  return t('confText', {
    name: c.name, course: c.groupTitle, present: c.present, held: c.held,
    dates: c.dates.map(d => `✓ ${day(d, { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric' })}`).join('\n'),
    issuer: c.issuedBy,
  });
}

/**
 * Kurs mit Anwesenheit (Mockup trainerhub/mockup-3-weitere-ideen.png): Leitung und
 * Trainer:innen haken am Platz ab, Mitglieder sehen nur sich selbst und können ihre
 * Kursbestätigung teilen.
 */
export function AttendanceScreen({ planId }: { planId: string }) {
  const router = useRouter();
  const t = useTrainerHub3T();
  const { showToast, toast } = useToast();
  const [list, setList] = useState<AttendanceList | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    const { list: l, error } = await getAttendance(planId);
    if (error || !l) { setState(s => (s === 'ready' ? s : 'error')); return; }
    setList(l);
    setState('ready');
  }, [planId]);
  useFocusEffect(useCallback(() => { void load(); }, [load]));

  const mark = async (p: AttendancePerson, next: AttendanceStatus) => {
    if (!list || busy) return;
    const target: AttendanceStatus = p.status === next ? 'open' : next;   // nochmals tippen = zurück auf offen
    const before = list;
    setList(applyAttendance(list, p.userId, target));
    setBusy(p.userId);
    const ok = await setAttendance(list.plan.planId, p.userId, target);
    setBusy(null);
    if (ok) haptic.light(); else { haptic.error(); setList(before); showToast(t('attSaveFailed')); }
  };

  const share = async (userId: string | null) => {
    if (!list) return;
    const c = await getCourseConfirmation(list.plan.groupId, userId);
    if (!c) { showToast(t('attLoadFailed')); return; }
    await Share.share({ message: confirmationText(c, t) }).catch(() => undefined);
  };

  const back = () => { if (router.canGoBack()) router.back(); else router.replace('/trainer-hub'); };
  const counts = list ? attendanceCounts(list.people) : null;

  return (
    <SafeAreaView style={s.safe} edges={['top', 'bottom']}>
      <View style={s.header}>
        <TouchableOpacity style={s.iconBtn} onPress={back} hitSlop={8} accessibilityRole="button" accessibilityLabel={t('cancel')}>
          <Ionicons name="chevron-back" size={22} color={C.white} />
        </TouchableOpacity>
        <View style={s.headerText}>
          <Text style={s.headerTitle} numberOfLines={1} accessibilityRole="header">{list?.plan.groupTitle ?? t('attTitle')}</Text>
          {list ? <Text style={s.headerSub}>{`${t('attTitle')} · ${t('attTerm', { index: list.plan.index, total: list.plan.total })}`}</Text> : null}
        </View>
        <View style={s.iconBtnGhost} />
      </View>

      {state === 'loading' ? <ActivityIndicator color={C.accent} style={{ marginTop: 40 }} /> : null}
      {state === 'error' ? (
        <View style={s.center}><Text style={s.centerTxt} accessibilityRole="alert">{t('attLoadFailed')}</Text></View>
      ) : null}

      {state === 'ready' && list && counts ? (
        <ScrollView contentContainerStyle={s.content}>
          <View style={s.dayCard}>
            <Text style={s.dayTitle}>{day(list.plan.startsAt, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</Text>
            <Text style={s.daySub}>{list.plan.title}</Text>
            {list.plan.status === 'cancelled' ? <Text style={[s.daySub, { color: C.danger }]}>{t('attCancelled')}</Text> : null}
            {list.canEdit ? (
              <View style={s.counts}>
                {(['present', 'excused', 'open'] as const).map(k => (
                  <View key={k} style={s.countBox}>
                    <Text style={[s.countNum, { color: STATUS_COLOR[k] }]}>{counts[k]}</Text>
                    <Text style={s.countLbl}>{t(STATUS_KEY[k])}</Text>
                  </View>
                ))}
              </View>
            ) : null}
          </View>

          {!list.canEdit ? <Text style={s.label}>{t('attMine')}</Text> : null}
          {list.people.length === 0 ? <Text style={s.hint}>{t('attEmpty')}</Text> : (
            <View style={s.list}>
              {list.people.map((p, i) => (
                <View key={p.userId} style={[s.row, i > 0 && s.rowBorder]} testID={`att-row-${p.userId}`}>
                  <View style={s.flex}>
                    <Text style={s.name} numberOfLines={1}>{p.dog ? `${p.name} · ${p.dog}` : p.name}</Text>
                    <Text style={s.sub} numberOfLines={1}>
                      {[t('attSoFar', { present: p.presentSoFar, held: p.heldSoFar }), p.declined ? t('attDeclined') : null,
                        !list.canEdit ? t(STATUS_KEY[p.status]) : null].filter(Boolean).join(' · ')}
                    </Text>
                  </View>
                  {list.canEdit ? (
                    <View style={s.choices}>
                      {CHOICES.map(c => {
                        const on = p.status === c.s;
                        return (
                          <TouchableOpacity key={c.s} style={[s.choice, on && { backgroundColor: STATUS_COLOR[c.s], borderColor: STATUS_COLOR[c.s] }]}
                            onPress={() => { void mark(p, c.s); }} disabled={busy === p.userId}
                            accessibilityRole="radio" accessibilityState={{ selected: on }}
                            accessibilityLabel={`${p.name}: ${t(STATUS_KEY[c.s])}`} testID={`att-${p.userId}-${c.s}`}>
                            <Text style={[s.choiceTxt, on && { color: C.bg }]}>{c.mark}</Text>
                          </TouchableOpacity>
                        );
                      })}
                      <TouchableOpacity style={s.shareBtn} onPress={() => { void share(p.userId); }} hitSlop={6}
                        accessibilityRole="button" accessibilityLabel={`${t('attConfirm')}: ${p.name}`} testID={`att-share-${p.userId}`}>
                        <Ionicons name="ribbon-outline" size={18} color={C.muted} />
                      </TouchableOpacity>
                    </View>
                  ) : null}
                </View>
              ))}
            </View>
          )}

          {list.canEdit ? (
            <AnyvoButton label={t('attHomework')} icon="megaphone-outline" variant="secondary"
              onPress={() => router.push({ pathname: '/trainer/announce', params: { groupId: list.plan.groupId } } as never)} />
          ) : (
            <AnyvoButton label={t('attConfirm')} icon="ribbon-outline" variant="secondary" onPress={() => { void share(null); }} />
          )}
          <Text style={s.hint}>{t('attPrivacy')}</Text>
        </ScrollView>
      ) : null}
      {toast}
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: C.bg },
  flex: { flex: 1, minWidth: 0 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingTop: 8, paddingBottom: 12 },
  iconBtn: { width: 44, height: 44, borderRadius: 12, backgroundColor: C.cardAlt, borderWidth: 1, borderColor: C.border, alignItems: 'center', justifyContent: 'center' },
  iconBtnGhost: { width: 44, height: 44 },
  headerText: { flex: 1, alignItems: 'center' },
  headerTitle: { fontSize: 17, color: C.white, fontWeight: '900' },
  headerSub: { fontSize: 12, color: C.textMuted, marginTop: 2 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  centerTxt: { color: C.textMuted, fontSize: 15, textAlign: 'center' },
  content: { padding: 16, paddingBottom: 40, gap: 12 },
  dayCard: { backgroundColor: C.card, borderRadius: 18, borderWidth: 1, borderColor: C.border, padding: 14, gap: 3 },
  dayTitle: { fontSize: 20, color: C.white, fontWeight: '900' },
  daySub: { fontSize: 13, color: C.muted },
  counts: { flexDirection: 'row', gap: 8, marginTop: 10 },
  countBox: { flex: 1, backgroundColor: C.cardAlt, borderRadius: 12, paddingVertical: 8, alignItems: 'center' },
  countNum: { fontSize: 20, fontWeight: '900' },
  countLbl: { fontSize: 11, color: C.muted, fontWeight: '700' },
  label: { fontSize: 11, color: C.muted, fontWeight: '800', letterSpacing: 1.2, textTransform: 'uppercase' },
  list: { backgroundColor: C.card, borderRadius: 18, borderWidth: 1, borderColor: C.border, paddingHorizontal: 12 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 60, paddingVertical: 10 },
  rowBorder: { borderTopWidth: 1, borderTopColor: C.border },
  name: { fontSize: 15, color: C.white, fontWeight: '700' },
  sub: { fontSize: 12, color: C.textMuted, marginTop: 2 },
  choices: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  choice: { width: 40, height: 40, borderRadius: 12, borderWidth: 1, borderColor: C.border, backgroundColor: C.cardAlt, alignItems: 'center', justifyContent: 'center' },
  choiceTxt: { fontSize: 15, color: C.muted, fontWeight: '900' },
  shareBtn: { width: 36, height: 40, alignItems: 'center', justifyContent: 'center' },
  hint: { fontSize: 12, color: C.textMuted, lineHeight: 18 },
});
