import { useEffect, useState } from 'react';
import { ScrollView, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AnyvoButton } from '@/components/ui/AnyvoButton';
import { DateField } from '@/components/ui/DateField';
import { useT } from '@/i18n';
import { C } from '@/constants/colors';
import { isoDay } from '@/features/exam-plan/model';
import { ContactScreenHeader } from '@/features/contacts/ContactScreenHeader';
import { contactStyles as cs } from '@/features/contacts/contactStyles';
import {
  CLUB_EXAM_KINDS, CLUB_HELPER_ROLES, type ClubExamInput, type ClubExamKind, type ClubHelperRole,
} from '@/features/tracking-exchange/groups/examService';
import type { GroupErrorCode } from '@/features/tracking-exchange/groups/groupRpc';
import { groupErrorCode, groupErrorText, useGroupServices } from '../groupHub';
import { useLeaveGuard } from '../useLeaveGuard';
import { Chip } from './Chip';
import { kindLabel, validateExamInput, type ExamFormIssue } from './examLogic';
import { dayFromIso } from './format';
import { useClubExamT, type ClubExamKey } from './i18n';
import { AddressInput } from '@/features/address-search/AddressInput';
import { STACK_SCREEN_EDGES } from '@/lib/safeAreaEdges';

const ISSUE_KEY: Record<ExamFormIssue, ClubExamKey> = {
  title: 'invalidTitle', date: 'invalidDate', kinds: 'invalidKinds', deadline: 'invalidDeadline', url: 'invalidUrl', max: 'invalidMax',
};

/** Vereinsprüfung anlegen oder ändern (nur Inhaber:in/Organisator:in; Server prüft). */
export default function GroupExamFormScreen() {
  const { groupId: g, examId: x } = useLocalSearchParams<{ groupId: string; examId?: string }>();
  const groupId = typeof g === 'string' ? g : '';
  const examId = typeof x === 'string' ? x : null;
  const t = useClubExamT();
  const { t: tg } = useT();
  const router = useRouter();
  const services = useGroupServices();
  const [title, setTitle] = useState('');
  const [examDate, setExamDate] = useState<string | null>(null);
  const [kinds, setKinds] = useState<ClubExamKind[]>([]);
  const [practice, setPractice] = useState(false);
  const [location, setLocation] = useState('');
  const [judge, setJudge] = useState('');
  const [deadline, setDeadline] = useState<string | null>(null);
  const [maxText, setMaxText] = useState('');
  const [url, setUrl] = useState('');
  const [notes, setNotes] = useState('');
  const [helpers, setHelpers] = useState<Partial<Record<ClubHelperRole, number>>>({});
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<ExamFormIssue | null>(null);
  const [error, setError] = useState<GroupErrorCode | null>(null);
  // Vergleichsstand für «ungespeichert»: leeres Formular bzw. der geladene Stand der Prüfung.
  const snapshot = JSON.stringify([title, examDate, kinds, practice, location, judge, deadline, maxText, url, notes, helpers]);
  const [baseline, setBaseline] = useState<string | null>(examId ? null : snapshot);
  const { release } = useLeaveGuard(baseline !== null && snapshot !== baseline);

  useEffect(() => {
    const exams = services.exams;
    if (!exams || !examId) return;
    let alive = true;
    exams.get(examId).then(({ exam }) => {
      if (!alive) return;
      setTitle(exam.title); setExamDate(exam.examDate); setKinds(exam.examKinds); setPractice(exam.practice);
      setLocation(exam.location ?? ''); setJudge(exam.judge ?? ''); setDeadline(exam.entryDeadline);
      setMaxText(exam.maxStarters != null ? String(exam.maxStarters) : ''); setUrl(exam.officialUrl ?? '');
      setNotes(exam.notes ?? ''); setHelpers(exam.helpersNeeded);
      setBaseline(JSON.stringify([exam.title, exam.examDate, exam.examKinds, exam.practice, exam.location ?? '', exam.judge ?? '',
        exam.entryDeadline, exam.maxStarters != null ? String(exam.maxStarters) : '', exam.officialUrl ?? '', exam.notes ?? '', exam.helpersNeeded]));
    }).catch(e => { if (alive) setError(groupErrorCode(e)); });
    return () => { alive = false; };
  }, [services.exams, examId]);

  const toggleKind = (k: ClubExamKind) => setKinds(list => (list.includes(k) ? list.filter(v => v !== k) : [...list, k]));
  const stepHelper = (role: ClubHelperRole, delta: number) =>
    setHelpers(h => ({ ...h, [role]: Math.max(0, Math.min(20, (h[role] ?? 0) + delta)) }));

  const save = async () => {
    const exams = services.exams;
    const max = maxText.trim() ? Number(maxText.trim()) : null;
    const input: ClubExamInput = {
      title, examDate: examDate ?? '', examKinds: kinds, practice, location, judge, entryDeadline: deadline,
      maxStarters: max, officialUrl: url, notes, helpersNeeded: helpers,
    };
    const issue = validateExamInput(input);
    setProblem(issue);
    if (issue || !exams) return;
    setBusy(true); setError(null);
    try {
      const exam = examId ? await exams.update(examId, input) : await exams.create(groupId, input);
      release();
      router.replace({ pathname: '/groups/exam/[id]', params: { id: exam.examId, groupId: exam.groupId } } as never);
    } catch (e) { setError(groupErrorCode(e)); }
    finally { setBusy(false); }
  };
  const errorKey = groupErrorText(error);
  const multiline = { minHeight: 90, textAlignVertical: 'top' as const, paddingTop: 12 };

  return (
    <View style={cs.root}>
      <SafeAreaView edges={STACK_SCREEN_EDGES} style={cs.flex}>
        <ContactScreenHeader title={t(examId ? 'edit' : 'create')} />
        <ScrollView contentContainerStyle={cs.scroll} keyboardShouldPersistTaps="handled">
          <Text style={cs.hint}>{t('title')}</Text>
          <TextInput style={cs.input} value={title} onChangeText={setTitle} maxLength={80} accessibilityLabel={t('title')}
            placeholder={t('titlePlaceholder')} placeholderTextColor={C.trackTextMut} testID="exam-title" />
          <DateField label={t('date')} quick="future" value={dayFromIso(examDate)} onChange={d => setExamDate(isoDay(d))} minimumDate={examId ? undefined : new Date()} />

          <Text style={cs.hint}>{t('kindOfExam')}</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 6, marginBottom: 6 }}>
            <Chip label={t('official')} on={!practice} onPress={() => setPractice(false)} />
            <Chip label={t('practice')} on={practice} onPress={() => setPractice(true)} testID="exam-practice" />
          </View>
          <Text style={cs.hint}>{t('kinds')}</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 6, marginBottom: 6 }}>
            {CLUB_EXAM_KINDS.map(k => <Chip key={k} label={kindLabel(k, null, t('other'))} on={kinds.includes(k)} onPress={() => toggleKind(k)} testID={`exam-kind-${k}`} />)}
          </View>

          <Text style={cs.hint}>{t('location')}</Text>
          <AddressInput style={cs.input} value={location} onChangeText={setLocation} maxLength={120} accessibilityLabel={t('location')} placeholderTextColor={C.trackTextMut} />
          <Text style={cs.hint}>{t('judge')}</Text>
          <TextInput style={cs.input} value={judge} onChangeText={setJudge} maxLength={120} accessibilityLabel={t('judge')} placeholderTextColor={C.trackTextMut} />
          <DateField label={t('deadline')} quick="future" placeholder={t('deadlineSet')} value={dayFromIso(deadline)} onChange={d => setDeadline(isoDay(d))}
            maximumDate={dayFromIso(examDate) ?? undefined} onClear={deadline ? () => setDeadline(null) : undefined} />
          <Text style={cs.hint}>{t('maxStarters')}</Text>
          <TextInput style={cs.input} value={maxText} onChangeText={v => setMaxText(v.replace(/[^0-9]/g, ''))} maxLength={2} keyboardType="number-pad"
            accessibilityLabel={t('maxStarters')} placeholderTextColor={C.trackTextMut} />
          <Text style={cs.hint}>{t('officialUrl')}</Text>
          <TextInput style={cs.input} value={url} onChangeText={setUrl} maxLength={500} autoCapitalize="none" autoCorrect={false} keyboardType="url"
            accessibilityLabel={t('officialUrl')} placeholder="https://" placeholderTextColor={C.trackTextMut} />
          <Text style={cs.hint}>{t('officialUrlHint')}</Text>

          <Text style={[cs.hint, { marginTop: 12 }]}>{t('helpersNeeded')}</Text>
          {CLUB_HELPER_ROLES.map(role => (
            <View key={role} style={[cs.row, { paddingVertical: 4 }]}>
              <Text style={[cs.body, { flex: 1 }]}>{t(`role.${role}`)}</Text>
              <TouchableOpacity accessibilityRole="button" accessibilityLabel={`${t(`role.${role}`)} −`} onPress={() => stepHelper(role, -1)} style={{ padding: 10 }}>
                <Text style={cs.textButtonLabel}>−</Text>
              </TouchableOpacity>
              <Text style={[cs.body, { minWidth: 24, textAlign: 'center' }]} accessibilityLabel={`${t(`role.${role}`)}: ${helpers[role] ?? 0}`}>{helpers[role] ?? 0}</Text>
              <TouchableOpacity accessibilityRole="button" accessibilityLabel={`${t(`role.${role}`)} +`} onPress={() => stepHelper(role, 1)} style={{ padding: 10 }} testID={`exam-helper-${role}-plus`}>
                <Text style={cs.textButtonLabel}>+</Text>
              </TouchableOpacity>
            </View>
          ))}

          <Text style={cs.hint}>{t('notes')}</Text>
          <TextInput style={[cs.input, multiline]} value={notes} onChangeText={setNotes} maxLength={1000} multiline accessibilityLabel={t('notes')} placeholderTextColor={C.trackTextMut} />

          {problem ? <Text style={[cs.body, { color: C.trackDanger }]} accessibilityRole="alert">{t(ISSUE_KEY[problem])}</Text> : null}
          {errorKey ? <Text style={[cs.body, { color: C.trackDanger }]} accessibilityRole="alert">{tg(errorKey)}</Text> : null}
          <View style={cs.actions}>
            <AnyvoButton style={cs.flex} label={t('cancel')} variant="ghost" onPress={() => router.back()} />
            <AnyvoButton style={cs.flex} label={t('save')} loading={busy} disabled={busy} onPress={() => void save()} />
          </View>
        </ScrollView>
      </SafeAreaView>
    </View>
  );
}
