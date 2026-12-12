import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { Redirect, useLocalSearchParams, useRouter } from 'expo-router';
import { C } from '@/constants/colors';
import { useT } from '@/i18n';
import { useSession } from '@/hooks/useSession';
import { useDogs } from '@/hooks/useDogs';
import { haptic, tapHaptic } from '@/lib/haptics';
import { OBEDIENCE_GRADES, classById, nameOf, type RingExercise, type RingSport } from '@/features/ring-sport/catalog';
import {
  TAGS, exercisesForMode, formatPoints, gradeFor, isComplete, mondioResult, obedienceResult, totals, type ExerciseResult,
} from '@/features/ring-sport/model';
import { clearResult, saveResult, useActiveRing } from '@/features/ring-sport/activeSession';
import { finishRing } from '@/features/ring-sport/finish';
import { useRingT } from '@/features/ring-sport/i18n';
import { Header, ScoreBar, ringStyles as rs } from '@/features/ring-sport/ui';

// Übungen bewerten (Obedience: Note × Koeffizient; Mondioring: Punkte abziehen).
// Jede bestätigte Bewertung wird sofort auf dem Gerät gespeichert (activeSession).

type Draft = { exerciseId: string; grade: number | null; points: number; tags: string[]; note: string };

export default function RingScoreScreen() {
  const params = useLocalSearchParams<{ sport?: string }>();
  const sport: RingSport = params.sport === 'mondioring' ? 'mondioring' : 'obedience';
  const p = sport === 'obedience' ? 'ob' : 'mr';
  const t = useRingT();
  const { t: tc, locale } = useT();
  const router = useRouter();
  const { session } = useSession();
  const uid = session?.user?.id ?? null;
  const { dogs } = useDogs();
  const { active, loaded } = useActiveRing(uid, sport);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [finishing, setFinishing] = useState(false);
  const busy = useRef(false);

  const cls = active ? classById(active.classId) : null;
  const list = useMemo(() => (cls && active ? exercisesForMode(cls, active.mode, active.groups as NonNullable<RingExercise['group']>[]) : []), [cls, active]);
  // Beim Öffnen gleich die erste noch nicht bewertete Übung aufklappen (einmal).
  const autoOpened = useRef(false);
  useEffect(() => {
    if (autoOpened.current || !active) return;
    autoOpened.current = true;
    const first = list.find(e => !active.results.some(r => r.exerciseId === e.id));
    // eslint-disable-next-line react-hooks/set-state-in-effect -- einmalig nach dem Laden des Trainings
    if (first) setDraft({ exerciseId: first.id, grade: null, points: first.maxPoints, tags: [], note: '' });
  }, [active, list]);

  if (!uid || !loaded) return <SafeAreaView style={rs.safe}><ActivityIndicator style={{ marginTop: 80 }} color={C.accent} /></SafeAreaView>;
  if (!active || !cls) return <Redirect href={{ pathname: '/ring', params: { sport } } as never} />;

  const dog = dogs.find(d => d.id === active.dogId);
  const results = new Map(active.results.map(r => [r.exerciseId, r]));
  const done = list.filter(e => results.has(e.id)).length;
  const tot = totals(active);
  const complete = isComplete(active);
  const max = active.mode === 'mock' ? cls.maxTotal : list.filter(e => !e.jumpChoice).reduce((a, e) => a + e.maxPoints, 0)
    + Math.min(cls.jumpsToChoose ?? Infinity, list.filter(e => e.jumpChoice).length) * (list.find(e => e.jumpChoice)?.maxPoints ?? 0);
  const marks = [...cls.grades].reverse().map(g => t('gradeFrom', { grade: t(`grade.${g.key}`), min: g.min }));
  const modeLabel = active.mode === 'mock'
    ? (sport === 'obedience' ? t('mode.mock', { cls: '' }).trim() : t('mr.mode.mock'))
    : t('mode.exercises');

  const open = (ex: RingExercise) => {
    tapHaptic();
    if (draft?.exerciseId === ex.id) { setDraft(null); return; }
    const r = results.get(ex.id);
    setDraft({ exerciseId: ex.id, grade: r?.grade ?? null, points: r?.points ?? ex.maxPoints, tags: r?.tags ?? [], note: r?.note ?? '' });
  };

  const commit = async (ex: RingExercise, d: Draft) => {
    if (busy.current) return;
    if (sport === 'obedience' && d.grade == null) { setDraft(null); return; }
    busy.current = true;
    try {
      const note = d.note.trim() || null;
      const result: ExerciseResult = sport === 'obedience'
        ? obedienceResult(ex, d.grade!, d.tags, note) : mondioResult(ex, d.points, d.tags, note);
      const ok = await saveResult(uid, sport, result);
      if (!ok) { haptic.error(); Alert.alert(tc('common.error'), t('saveError')); return; }
      haptic.light();
      // Weiter zur nächsten noch nicht bewerteten Übung.
      const next = list.find(e => e.id !== ex.id && !results.has(e.id));
      setDraft(next ? { exerciseId: next.id, grade: null, points: next.maxPoints, tags: [], note: '' } : null);
    } catch {
      haptic.error(); Alert.alert(tc('common.error'), t('saveError'));
    } finally { busy.current = false; }
  };

  const remove = async (ex: RingExercise) => {
    if (busy.current) return;
    busy.current = true;
    try {
      const ok = await clearResult(uid, sport, ex.id);
      if (ok === false) { haptic.error(); Alert.alert(tc('common.error'), t('saveError')); return; }
      setDraft(null);
    } catch {
      haptic.error(); Alert.alert(tc('common.error'), t('saveError'));
    } finally { busy.current = false; }
  };

  const finish = async () => {
    if (busy.current) return;
    busy.current = true; setFinishing(true);
    try {
      const route = await finishRing(uid, active, t, locale);
      haptic.success();
      router.replace(route as never);
    } catch {
      haptic.error(); Alert.alert(tc('common.error'), t('saveError'));
    } finally { busy.current = false; setFinishing(false); }
  };

  const groupsInList = sport === 'mondioring' ? (['obedience', 'jumps', 'protection'] as const).filter(g => list.some(e => e.group === g)) : [null];
  const hasFixedJump = cls.exercises.some(e => e.group === 'jumps' && !e.jumpChoice);
  let num = 0;

  return (
    <SafeAreaView style={rs.safe} edges={['top', 'bottom']}>
      <Header title={t(`${p}.title`)} onBack={() => (router.canGoBack() ? router.back() : router.replace({ pathname: '/ring', params: { sport } } as never))} backLabel={t('back')} />
      <ScrollView contentContainerStyle={rs.content} keyboardShouldPersistTaps="handled">
        <Text style={rs.eyebrow}>{t('sessionEyebrow', { sport: t(`${p}.title`), cls: nameOf(cls.label, locale), mode: modeLabel })}</Text>
        <Text style={rs.h1} accessibilityRole="header">{t('sessionTitle', { dog: dog?.name ?? '—', done, total: list.length })}</Text>
        <Text style={[rs.muted, { marginBottom: 10 }]}>{sport === 'obedience' ? t('gradeHint') : t('pointsHint')}</Text>

        <View style={[rs.card, { paddingVertical: 4 }]} testID="ring-exercises">
          {groupsInList.map(g => (
            <View key={g ?? 'all'}>
              {g && <Text style={st.group}>{t(`group.${g}`)}</Text>}
              {g === 'jumps' && cls.jumpsToChoose ? <Text style={[rs.muted, { marginBottom: 4 }]}>{hasFixedJump ? t('jumpChoiceAdd') : t('jumpChoice1')}</Text> : null}
              {list.filter(e => !g || e.group === g).map(ex => {
                num++;
                const r = results.get(ex.id);
                const editing = draft?.exerciseId === ex.id;
                return (
                  <View key={ex.id} style={[st.row, editing && st.rowOpen]}>
                    <TouchableOpacity accessibilityRole="button" accessibilityState={{ expanded: editing }} testID={`ring-ex-${ex.id}`}
                      accessibilityLabel={`${nameOf(ex.name, locale)}, ${r ? `${formatPoints(r.points, locale)} ${t('ofMax', { max: ex.maxPoints })}` : t('noneScored')}`}
                      style={st.rowHead} onPress={() => open(ex)}>
                      {sport === 'obedience' && <View style={st.num}><Text style={st.numTxt}>{num}</Text></View>}
                      <Text style={[st.name, editing && { fontWeight: '800' }]}>{nameOf(ex.name, locale)}</Text>
                      {sport === 'obedience'
                        ? <Text style={st.meta}>×{ex.coefficient}</Text>
                        : null}
                      <Text style={[st.score, !r && st.scoreEmpty]}>
                        {sport === 'obedience' ? (r ? formatPoints(r.points, locale) : '–') : `${r ? formatPoints(r.points, locale) : '–'} / ${ex.maxPoints}`}
                      </Text>
                    </TouchableOpacity>
                    {editing && draft && (
                      <Editor ex={ex} sport={sport} draft={draft} setDraft={setDraft} hasResult={!!r}
                        onDone={() => commit(ex, draft)} onClear={() => remove(ex)} />
                    )}
                  </View>
                );
              })}
            </View>
          ))}
        </View>

        <View style={rs.card} testID="ring-total">
          <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 8 }}>
            <Text style={st.total}>{formatPoints(tot.points, locale)}</Text>
            <Text style={rs.muted}>{complete ? t('ofMax', { max: cls.maxTotal }) : t('ofMaxSoFar', { max })}</Text>
          </View>
          <ScoreBar value={tot.points} max={complete ? cls.maxTotal : max} marks={active.mode === 'mock' ? marks : undefined} />
          {complete && cls.grades.length > 0 && (
            <Text style={[rs.body, { marginTop: 6, fontWeight: '800', color: gradeFor(cls, tot.points) ? C.accent : C.textMuted }]}>
              {gradeFor(cls, tot.points) ? t(`grade.${gradeFor(cls, tot.points)!.key}`) : t('grade.none')}
            </Text>
          )}
        </View>

        <TouchableOpacity accessibilityRole="button" testID="ring-score-finish" style={rs.secondary} onPress={finish} disabled={finishing}>
          {finishing ? <ActivityIndicator color={C.white} /> : <Text style={rs.secondaryTxt}>{t('finish')}</Text>}
        </TouchableOpacity>
        <Text style={rs.hint}>{t('finishHint')}</Text>
      </ScrollView>
    </SafeAreaView>
  );
}

function Editor({ ex, sport, draft, setDraft, hasResult, onDone, onClear }: {
  ex: RingExercise; sport: RingSport; draft: Draft; setDraft: (d: Draft) => void; hasResult: boolean; onDone: () => void; onClear: () => void;
}) {
  const t = useRingT();
  const { locale } = useT();
  const toggleTag = (tag: string) => setDraft({ ...draft, tags: draft.tags.includes(tag) ? draft.tags.filter(x => x !== tag) : [...draft.tags, tag] });
  const step = (d: number) => { tapHaptic(); setDraft({ ...draft, points: Math.max(0, Math.min(ex.maxPoints, draft.points + d)) }); };
  return (
    <View style={st.editor}>
      <Text style={rs.muted}>{sport === 'obedience' ? t('coefficient', { k: ex.coefficient ?? 0 }) : t('maxPoints', { max: ex.maxPoints })}</Text>
      {sport === 'obedience' ? (
        <View style={st.grades} accessibilityRole="radiogroup">
          {OBEDIENCE_GRADES.map(g => {
            const on = draft.grade === g;
            return (
              <TouchableOpacity key={g} accessibilityRole="radio" accessibilityState={{ checked: on }} testID={`ring-grade-${g}`}
                style={[st.grade, on && st.gradeOn]} onPress={() => { tapHaptic(); setDraft({ ...draft, grade: g }); }}>
                <Text style={[st.gradeTxt, on && st.gradeTxtOn]}>{formatPoints(g, locale)}</Text>
              </TouchableOpacity>
            );
          })}
        </View>
      ) : (
        <View style={st.stepper}>
          <TouchableOpacity accessibilityRole="button" accessibilityLabel={t('minus')} style={st.pm} onPress={() => step(-0.5)} testID="ring-minus">
            <Ionicons name="remove" size={22} color={C.white} />
          </TouchableOpacity>
          <Text style={st.stepVal} accessibilityLiveRegion="polite">{`${formatPoints(draft.points, locale)} / ${ex.maxPoints}`}</Text>
          <TouchableOpacity accessibilityRole="button" accessibilityLabel={t('plus')} style={st.pm} onPress={() => step(0.5)} testID="ring-plus">
            <Ionicons name="add" size={22} color={C.white} />
          </TouchableOpacity>
        </View>
      )}
      {sport === 'obedience' && draft.grade != null && (
        <Text style={[rs.muted, { marginTop: 6 }]}>{`${formatPoints(draft.grade, locale)} × ${ex.coefficient} = ${formatPoints(draft.grade * (ex.coefficient ?? 0), locale)} / ${ex.maxPoints}`}</Text>
      )}
      <View style={st.tags}>
        {TAGS[sport].map(tag => {
          const on = draft.tags.includes(tag);
          return (
            <TouchableOpacity key={tag} accessibilityRole="checkbox" accessibilityState={{ checked: on }}
              style={[st.tag, on && st.tagOn]} onPress={() => { tapHaptic(); toggleTag(tag); }}>
              <Text style={[st.tagTxt, on && st.tagTxtOn]}>{t(`tag.${tag}`)}</Text>
            </TouchableOpacity>
          );
        })}
      </View>
      <TextInput value={draft.note} onChangeText={v => setDraft({ ...draft, note: v.slice(0, 500) })} placeholder={t('notePlaceholder')}
        placeholderTextColor={C.textMuted} style={st.note} multiline accessibilityLabel={t('notePlaceholder')} />
      <View style={st.editorBtns}>
        {hasResult && (
          <TouchableOpacity accessibilityRole="button" style={st.clearBtn} onPress={onClear}>
            <Text style={[rs.link, { color: C.textMuted }]}>{t('clear')}</Text>
          </TouchableOpacity>
        )}
        <TouchableOpacity accessibilityRole="button" testID="ring-done" disabled={sport === 'obedience' && draft.grade == null}
          style={[st.doneBtn, sport === 'obedience' && draft.grade == null && { opacity: 0.4 }]} onPress={onDone}>
          <Text style={st.doneTxt}>{t('done')}</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

const st = StyleSheet.create({
  group: { color: '#9aa0a8', fontSize: 11, fontWeight: '800', letterSpacing: 1.2, textTransform: 'uppercase', marginTop: 10, marginBottom: 2 },
  row: { borderTopWidth: 1, borderTopColor: '#23252a' },
  rowOpen: { borderTopColor: 'transparent', backgroundColor: '#101a18', borderRadius: 14, borderWidth: 1, borderColor: C.accent, marginVertical: 6, paddingHorizontal: 10 },
  rowHead: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 48, paddingVertical: 8 },
  num: { width: 26, height: 26, borderRadius: 8, backgroundColor: C.cardAlt, alignItems: 'center', justifyContent: 'center' },
  numTxt: { color: '#9aa0a8', fontSize: 12, fontWeight: '800' },
  name: { flex: 1, minWidth: 0, color: C.white, fontSize: 14.5 },
  meta: { color: C.textMuted, fontSize: 12 },
  score: { minWidth: 44, textAlign: 'right', color: C.white, fontSize: 14.5, fontWeight: '800', fontVariant: ['tabular-nums'] },
  scoreEmpty: { color: C.textMuted, fontWeight: '600' },
  editor: { paddingBottom: 12 },
  grades: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 6, marginTop: 8 },
  grade: { width: '15.5%', minHeight: 44, borderRadius: 10, borderWidth: 1, borderColor: C.borderLight, backgroundColor: C.cardAlt, alignItems: 'center', justifyContent: 'center' },
  gradeOn: { backgroundColor: C.accent, borderColor: C.accent },
  gradeTxt: { color: C.white, fontSize: 14, fontWeight: '700' },
  gradeTxtOn: { color: C.accentText },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 8 },
  pm: { width: 48, height: 48, borderRadius: 12, backgroundColor: C.cardAlt, borderWidth: 1, borderColor: C.borderLight, alignItems: 'center', justifyContent: 'center' },
  stepVal: { flex: 1, textAlign: 'center', color: C.white, fontSize: 26, fontWeight: '800', fontVariant: ['tabular-nums'] },
  tags: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 10 },
  tag: { minHeight: 36, justifyContent: 'center', paddingHorizontal: 11, borderRadius: 999, borderWidth: 1, borderColor: C.borderLight, backgroundColor: C.cardAlt },
  tagOn: { backgroundColor: '#2a1f12', borderColor: '#6a4a1e' },
  tagTxt: { color: '#c9cdd3', fontSize: 12.5 },
  tagTxtOn: { color: '#ffb547', fontWeight: '700' },
  note: { marginTop: 10, minHeight: 44, borderRadius: 12, borderWidth: 1, borderColor: C.borderLight, backgroundColor: C.cardAlt, color: C.white, paddingHorizontal: 12, paddingVertical: 10, fontSize: 14 },
  editorBtns: { flexDirection: 'row', justifyContent: 'flex-end', alignItems: 'center', gap: 12, marginTop: 10 },
  clearBtn: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 8 },
  doneBtn: { minHeight: 44, borderRadius: 999, backgroundColor: C.accent, paddingHorizontal: 22, justifyContent: 'center' },
  doneTxt: { color: C.accentText, fontSize: 15, fontWeight: '800' },
  total: { color: C.white, fontSize: 34, fontWeight: '800', fontVariant: ['tabular-nums'] },
});
