import { useEffect, useMemo, useState } from 'react';
import { ScrollView, Text, TextInput, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AnyvoButton } from '@/components/ui/AnyvoButton';
import { AnyvoCard } from '@/components/ui/AnyvoCard';
import { useT } from '@/i18n';
import { C } from '@/constants/colors';
import { ContactScreenHeader } from '@/features/contacts/ContactScreenHeader';
import { contactStyles as cs } from '@/features/contacts/contactStyles';
import type { ClubExamDetail, ClubExamEntry, ClubResultSection } from '@/features/tracking-exchange/groups/examService';
import type { GroupErrorCode } from '@/features/tracking-exchange/groups/groupRpc';
import { groupErrorCode, groupErrorText, useGroupServices } from '../groupHub';
import { useLeaveGuard } from '../useLeaveGuard';
import { Chip } from './Chip';
import { kindLabel, parsePoints, resultSectionsFor, suggestFromSections, validateResult, type ResultIssue } from './examLogic';
import { formatExamDate } from './format';
import { useClubExamT } from './i18n';
import { STACK_SCREEN_EDGES } from '@/lib/safeAreaEdges';

const show = (n: number | null) => (n == null ? '' : String(n));

/** Ergebnis einer Anmeldung eintragen oder korrigieren (nur Leitung; Server prüft). */
export default function GroupExamResultScreen() {
  const { examId: x, entryId: e } = useLocalSearchParams<{ examId: string; entryId: string; groupId?: string }>();
  const examId = typeof x === 'string' ? x : '';
  const entryId = typeof e === 'string' ? e : '';
  const t = useClubExamT();
  const { t: tg } = useT();
  const router = useRouter();
  const services = useGroupServices();
  const [exam, setExam] = useState<ClubExamDetail | null>(null);
  const [entry, setEntry] = useState<ClubExamEntry | null>(null);
  const [sections, setSections] = useState<ClubResultSection[]>([]);
  const [pointText, setPointText] = useState<Record<string, string>>({});
  const [passed, setPassed] = useState<boolean | null>(null);
  const [rating, setRating] = useState('');
  const [placement, setPlacement] = useState('');
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<ResultIssue | null>(null);
  const [error, setError] = useState<GroupErrorCode | null>(null);
  // Vergleichsstand für «ungespeichert»: gesetzt, sobald das Ergebnis geladen ist.
  const snapshot = JSON.stringify([sections, pointText, passed, rating, placement, notes]);
  const [baseline, setBaseline] = useState<string | null>(null);
  const { release } = useLeaveGuard(baseline !== null && snapshot !== baseline);

  useEffect(() => {
    const { exams, examResults } = services;
    if (!exams || !examResults || !examId || !entryId) return;
    let alive = true;
    Promise.all([exams.get(examId), examResults.list(examId)]).then(([{ exam: ex }, { results }]) => {
      if (!alive) return;
      const en = ex.entries.find(v => v.entryId === entryId) ?? null;
      setExam(ex); setEntry(en);
      const old = results.find(r => r.entryId === entryId);
      const secs = old?.sections.length ? old.sections : en ? resultSectionsFor(en.examType) : [];
      setSections(secs);
      setPointText(Object.fromEntries(secs.map(s => [s.key, show(s.points)])));
      if (old) { setPassed(old.passed); setRating(old.rating ?? ''); setPlacement(show(old.placement)); setNotes(old.notes ?? ''); }
      setBaseline(JSON.stringify([secs, Object.fromEntries(secs.map(s => [s.key, show(s.points)])), old ? old.passed : null,
        old ? old.rating ?? '' : '', old ? show(old.placement) : '', old ? old.notes ?? '' : '']));
    }).catch(err => { if (alive) setError(groupErrorCode(err)); });
    return () => { alive = false; };
  }, [services, examId, entryId]);

  // Abteilungen mit den aktuell eingegebenen Punkten.
  const current = useMemo(() => sections.map(s => {
    if (s.maxPoints == null && s.points == null && !(pointText[s.key] ?? '').trim()) return s;
    return { ...s, points: parsePoints(pointText[s.key] ?? '') };
  }), [sections, pointText]);
  const suggestion = entry ? suggestFromSections(entry.examType, current.map(s => ({ ...s, points: Number.isNaN(s.points as number) ? null : s.points }))) : null;
  const suggestText = suggestion ? [
    suggestion.total != null ? `${t('resultTotal')} ${suggestion.total}${suggestion.max != null ? ` / ${suggestion.max}` : ''}` : null,
    suggestion.passed == null ? null : t(suggestion.passed ? 'resultPassed' : 'resultFailed'),
    suggestion.rating,
  ].filter(Boolean).join(' · ') : '';

  const setSectionPassed = (key: string, value: boolean) => setSections(list => list.map(s => (s.key === key ? { ...s, passed: s.passed === value ? null : value } : s)));

  const save = async () => {
    const examResults = services.examResults;
    if (!examResults || !entry) return;
    const place = parsePoints(placement);
    const input = { sections: current, passed, rating, placement: place, notes };
    const issue = current.some(s => Number.isNaN(s.points as number)) ? 'points' : Number.isNaN(place as number) ? 'placement' : validateResult(input);
    setProblem(issue);
    if (issue) return;
    setBusy(true); setError(null);
    try {
      await examResults.set(examId, entryId, input);
      release();
      router.back();
    } catch (err) { setError(groupErrorCode(err)); }
    finally { setBusy(false); }
  };
  const errorKey = groupErrorText(error);

  return (
    <View style={cs.root}>
      <SafeAreaView edges={STACK_SCREEN_EDGES} style={cs.flex}>
        <ContactScreenHeader title={t('resultEnter')} subtitle={exam ? `${exam.title} · ${formatExamDate(exam.examDate)}` : undefined} />
        <ScrollView contentContainerStyle={cs.scroll} keyboardShouldPersistTaps="handled">
          {errorKey ? <Text style={[cs.body, { color: C.trackDanger }]} accessibilityRole="alert">{tg(errorKey)}</Text> : null}
          {!exam && !error ? <Text style={cs.hint}>{t('loading')}</Text> : null}
          {entry ? (
            <AnyvoCard>
              <Text style={cs.section}>{`${entry.dog?.name ?? t('dogHidden')} · ${kindLabel(entry.examType, entry.examLevel, t('other'))}`}</Text>
              <Text style={cs.rowSub}>{entry.handlerName ?? t('formerMember')}</Text>
              {sections.map(s => (
                <View key={s.key} style={[cs.row, { paddingVertical: 6 }]}>
                  <Text style={[cs.body, { flex: 1 }]}>{`${s.key} · ${s.label}`}</Text>
                  {s.maxPoints != null ? (
                    <>
                      <TextInput style={[cs.input, { width: 80, textAlign: 'right', marginBottom: 0 }]} value={pointText[s.key] ?? ''}
                        onChangeText={v => setPointText(p => ({ ...p, [s.key]: v.replace(/[^0-9.,]/g, '') }))} keyboardType="decimal-pad" maxLength={8}
                        accessibilityLabel={`${s.label} (${s.maxPoints})`} testID={`result-points-${s.key}`} placeholderTextColor={C.trackTextMut} />
                      <Text style={[cs.hint, { marginLeft: 6 }]}>{`/ ${s.maxPoints}`}</Text>
                    </>
                  ) : (
                    <View style={{ flexDirection: 'row', gap: 6 }}>
                      <Chip label={t('resultPassed')} on={s.passed === true} onPress={() => setSectionPassed(s.key, true)} testID={`result-pass-${s.key}`} />
                      <Chip label={t('resultFailed')} on={s.passed === false} onPress={() => setSectionPassed(s.key, false)} />
                    </View>
                  )}
                </View>
              ))}
              {suggestText ? (
                <View style={[cs.row, { marginTop: 6 }]}>
                  <Text style={[cs.hint, { flex: 1 }]}>{t('resultSuggest', { text: suggestText })}</Text>
                  {suggestion && (suggestion.passed != null || suggestion.rating) ? (
                    <AnyvoButton label={t('resultSuggestApply')} variant="ghost" onPress={() => {
                      if (suggestion.passed != null) setPassed(suggestion.passed);
                      if (suggestion.rating) setRating(suggestion.rating);
                    }} />
                  ) : null}
                </View>
              ) : null}
              <Text style={[cs.hint, { marginTop: 10 }]}>{t('resultOverall')}</Text>
              <View style={{ flexDirection: 'row', gap: 8, marginTop: 6 }}>
                <Chip label={t('resultPassed')} on={passed === true} onPress={() => setPassed(passed === true ? null : true)} testID="result-passed" />
                <Chip label={t('resultFailed')} on={passed === false} onPress={() => setPassed(passed === false ? null : false)} testID="result-failed" />
              </View>
              <Text style={[cs.hint, { marginTop: 10 }]}>{t('resultRating')}</Text>
              <TextInput style={cs.input} value={rating} onChangeText={setRating} maxLength={30} accessibilityLabel={t('resultRating')} placeholderTextColor={C.trackTextMut} />
              <Text style={cs.hint}>{t('resultPlacement')}</Text>
              <TextInput style={cs.input} value={placement} onChangeText={v => setPlacement(v.replace(/[^0-9]/g, ''))} keyboardType="number-pad" maxLength={5}
                accessibilityLabel={t('resultPlacement')} placeholderTextColor={C.trackTextMut} />
              <Text style={cs.hint}>{t('resultNotes')}</Text>
              <TextInput style={[cs.input, { minHeight: 70, textAlignVertical: 'top', paddingTop: 12 }]} value={notes} onChangeText={setNotes} maxLength={500} multiline
                accessibilityLabel={t('resultNotes')} placeholderTextColor={C.trackTextMut} />
            </AnyvoCard>
          ) : null}
          {problem ? <Text style={[cs.body, { color: C.trackDanger }]} accessibilityRole="alert">{t(problem === 'points' ? 'invalidPoints' : 'invalidPlacement')}</Text> : null}
          <Text style={cs.hint}>{t('resultPrivacy')}</Text>
          <View style={cs.actions}>
            <AnyvoButton style={cs.flex} label={t('cancel')} variant="ghost" onPress={() => router.back()} />
            <AnyvoButton style={cs.flex} label={t('resultSave')} loading={busy} disabled={busy || !entry} onPress={() => void save()} />
          </View>
        </ScrollView>
      </SafeAreaView>
    </View>
  );
}
