import { useCallback, useRef, useState } from 'react';
import { Alert, Linking, RefreshControl, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AnyvoButton } from '@/components/ui/AnyvoButton';
import { AnyvoCard } from '@/components/ui/AnyvoCard';
import { useT } from '@/i18n';
import { C } from '@/constants/colors';
import { useDogs } from '@/hooks/useDogs';
import { isoDay } from '@/features/exam-plan/model';
import { saveClubExamPlan } from '@/features/exam-plan/store';
import { ContactScreenHeader } from '@/features/contacts/ContactScreenHeader';
import { contactStyles as cs } from '@/features/contacts/contactStyles';
import {
  CLUB_ENTRY_STATES, type ClubEntryState, type ClubExamDetail, type ClubExamEntry, type ClubExamKind, type ClubExamResult, type ClubHelperRole,
  type ClubResultState,
} from '@/features/tracking-exchange/groups/examService';
import type { GroupErrorCode } from '@/features/tracking-exchange/groups/groupRpc';
import { groupErrorCode, groupErrorText, useGroupServices } from '../groupHub';
import { Chip } from './Chip';
import { canEditExam, canEnter, canEnterResult, helperSummary, isFull, kindLabel, levelsFor, localStatus, myEntry, resultSnapshot, ROLE_ICON } from './examLogic';
import { formatExamDate } from './format';
import { useExamGroundT } from './groundI18n';
import { hasTrackKind } from './groundLogic';
import { useClubExamT } from './i18n';
import { useExamLive } from '@/features/tracking-exchange/groups/examLive';
import { showChoiceAlert } from '@/lib/choiceAlert';
import { STACK_SCREEN_EDGES } from '@/lib/safeAreaEdges';

const STATE_COLOR: Record<ClubEntryState, string> = { interest: C.trackTextMut, registered: C.trackText, confirmed: C.trackPrimary };
const RESULT_COLOR: Record<ClubResultState, string> = { pending: '#ffd34d', accepted: C.trackPrimary, declined: C.trackDanger };
const row = { flexDirection: 'row' as const, flexWrap: 'wrap' as const, gap: 8, marginTop: 6 };

/** Vereinsprüfung: Ausschreibung, «Ich starte», Startliste, Helfer:innen; Leitung plant (Prüfungsplaner Teil 2). */
export default function GroupExamScreen() {
  const { id, groupId: groupParam } = useLocalSearchParams<{ id: string; groupId: string }>();
  const examId = typeof id === 'string' ? id : '';
  const groupId = typeof groupParam === 'string' ? groupParam : '';
  const t = useClubExamT();
  const tGround = useExamGroundT();
  const { t: tg } = useT();
  const router = useRouter();
  const services = useGroupServices();
  const userId = services.userId;
  const { dogs } = useDogs();
  const [exam, setExam] = useState<ClubExamDetail | null>(null);
  const [canPlan, setCanPlan] = useState(false);
  const [groupTitle, setGroupTitle] = useState<string | null>(null);
  const [error, setError] = useState<GroupErrorCode | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [results, setResults] = useState<Record<string, ClubExamResult>>({});
  const [form, setForm] = useState<{ dogId: string | null; kind: ClubExamKind | null; level: string | null; state: ClubEntryState }>({ dogId: null, kind: null, level: null, state: 'interest' });
  const generation = useRef(0);

  const load = useCallback(async () => {
    const { exams, groups, examResults } = services;
    if (!exams || !examId) return;
    const token = ++generation.current;
    setLoading(true);
    try {
      const [r, list, res] = await Promise.all([exams.get(examId), groups ? groups.list().catch(() => null) : Promise.resolve(null),
        // Ergebnisse (Teil 3): ohne Server-Stand still leer.
        examResults ? examResults.list(examId).catch(() => null) : Promise.resolve(null)]);
      if (token !== generation.current) return;
      setExam(r.exam); setCanPlan(r.canPlan);
      setResults(Object.fromEntries((res?.results ?? []).map(x => [x.entryId, x])));
      setGroupTitle(list?.groups.find(g => g.groupId === r.exam.groupId)?.title ?? null);
      setError(null);
    } catch (e) { if (token === generation.current) setError(groupErrorCode(e)); }
    finally { if (token === generation.current) setLoading(false); }
  }, [services, examId]);
  useFocusEffect(useCallback(() => { void load(); return () => { generation.current++; }; }, [load]));
  // Live: Änderungen von anderen (Startliste, Helfer:innen, Ergebnisse) sofort nachladen.
  useExamLive(examId, userId, useCallback(() => { void load(); }, [load]));

  const exams = services.exams;
  const run = async (key: string, op: () => Promise<ClubExamDetail>) => {
    if (busy) return null;
    setBusy(key); setError(null); setNotice(null);
    try { const next = await op(); setExam(next); return next; }
    catch (e) { setError(groupErrorCode(e)); return null; }
    finally { setBusy(null); }
  };

  /** Nach «Ich starte»: geplante Prüfung im Prüfungsbuch anlegen bzw. nachführen (nur lokal, nie löschen). */
  const syncLocal = async (x: ClubExamDetail, entry: Pick<ClubExamEntry, 'examType' | 'examLevel' | 'state'>, dogId: string) => {
    if (!userId) return;
    const dogName = dogs.find(d => d.id === dogId)?.name ?? '';
    try {
      await saveClubExamPlan(userId, x.examId, {
        dog_id: dogId, exam_date: x.examDate, exam_type: entry.examType, exam_level: entry.examLevel, location: x.location,
        club: groupTitle, status: localStatus(entry.state), own_url: x.officialUrl,
      });
      setNotice(t('planSaved', { dog: dogName }));
    } catch { setNotice(t('planFailed')); }
  };

  const updateMine = async (e: ClubExamEntry, state: ClubEntryState) => {
    if (!exams || !exam) return;
    const next = await run(`state-${e.entryId}`, () => exams.setState(exam.examId, e.entryId, state));
    if (next && e.dog) await syncLocal(next, { ...e, state }, e.dog.dogId);
  };
  const withdraw = (e: ClubExamEntry) => Alert.alert(t('withdraw'), t('withdrawText'), [
    { text: t('cancel'), style: 'cancel' },
    { text: t('withdraw'), style: 'destructive', onPress: () => { if (exams && exam) void run(`wd-${e.entryId}`, () => exams.withdraw(exam.examId, e.entryId)); } },
  ]);
  const openResult = (e: ClubExamEntry) => {
    if (exam) router.push({ pathname: '/groups/exam/result', params: { examId: exam.examId, entryId: e.entryId, groupId: exam.groupId } } as never);
  };
  const manageEntry = (e: ClubExamEntry) => {
    if (!exam) return;
    const editable = canEditExam(exam.status);
    if (!editable) { openResult(e); return; }   // abgeschlossen: nur noch Ergebnis
    showChoiceAlert(t('setState'), `${e.handlerName ?? t('formerMember')} · ${kindLabel(e.examType, e.examLevel, t('other'))}`, [
      ...(canEnterResult(exam.status) ? [{ text: t('resultEnter'), onPress: () => openResult(e) }] : []),
      ...CLUB_ENTRY_STATES.filter(s => s !== e.state).map(s => ({
        text: t(`state.${s}`), onPress: () => { if (exams) void run(`state-${e.entryId}`, () => exams.setState(exam.examId, e.entryId, s)); },
      })),
      { text: t('withdraw'), style: 'destructive' as const, onPress: () => withdraw(e) },
      { text: t('cancel'), style: 'cancel' as const },
    ]);
  };

  /** «Ins Prüfungsbuch übernehmen»: bestätigen, Werte in die geplante Prüfung, Prüfungsbuch vorausgefüllt öffnen. */
  const takeOver = async (e: ClubExamEntry, result: ClubExamResult) => {
    const examResults = services.examResults;
    if (!examResults || !exam || !userId || !e.dog || busy) return;
    setBusy(`take-${e.entryId}`); setError(null); setNotice(null);
    try {
      const next = result.state === 'accepted' ? result : await examResults.respond(exam.examId, e.entryId, 'accept');
      setResults(r => ({ ...r, [e.entryId]: next }));
      const dogId = e.dog.dogId;
      const plan = await saveClubExamPlan(userId, exam.examId, {
        dog_id: dogId, exam_date: exam.examDate, exam_type: e.examType, exam_level: e.examLevel, location: exam.location,
        club: groupTitle, status: localStatus(e.state), own_url: exam.officialUrl, club_result: resultSnapshot(next),
      }).catch(() => null);
      if (!plan) { setNotice(t('resultTakeFailed')); return; }
      // Schon übernommen → Prüfungsbuch zeigen statt einen zweiten Eintrag anzulegen.
      if (plan.result_exam_id) router.push({ pathname: '/dog-exams/[id]', params: { id: dogId, name: e.dog.name } } as never);
      else router.push({ pathname: '/dog-exam/edit', params: { dogId, planId: plan.id } } as never);
    } catch (err) { setError(groupErrorCode(err)); }
    finally { setBusy(null); }
  };
  const declineResult = (e: ClubExamEntry) => Alert.alert(t('resultDecline'), t('resultDeclineText'), [
    { text: t('cancel'), style: 'cancel' },
    { text: t('resultDecline'), onPress: () => {
      const examResults = services.examResults;
      if (!examResults || !exam) return;
      setBusy(`decline-${e.entryId}`); setError(null);
      examResults.respond(exam.examId, e.entryId, 'decline')
        .then(next => setResults(r => ({ ...r, [e.entryId]: next })))
        .catch(err => setError(groupErrorCode(err)))
        .finally(() => setBusy(null));
    } },
  ]);
  const help = (role: ClubHelperRole, on: boolean, helperId?: string) => {
    if (exams && exam) void run(`help-${role}`, () => exams.help(exam.examId, role, on, helperId));
  };
  const confirm = (title: string, text: string, op: () => Promise<ClubExamDetail>) => Alert.alert(title, text, [
    { text: t('cancel'), style: 'cancel' },
    { text: title, style: 'destructive', onPress: () => void run('status', op) },
  ]);

  const errorKey = groupErrorText(error);
  const today = isoDay(new Date());
  const mine = exam ? myEntry(exam, userId) : [];
  const enteredDogs = new Set(mine.map(e => e.dog?.dogId).filter(Boolean));
  const freeDogs = dogs.filter(d => !enteredDogs.has(d.id));
  const chosenDog = form.dogId ?? (freeDogs.length === 1 ? freeDogs[0].id : null);
  const chosenKind = form.kind ?? (exam && exam.examKinds.length === 1 ? exam.examKinds[0] : null);
  const levels = chosenKind ? levelsFor(chosenKind) : [];

  return (
    <View style={cs.root}>
      <SafeAreaView edges={STACK_SCREEN_EDGES} style={cs.flex}>
        <ContactScreenHeader title={exam?.title ?? t('sectionTitle')} subtitle={exam ? formatExamDate(exam.examDate, true) : undefined} />
        <ScrollView contentContainerStyle={cs.scroll} refreshControl={<RefreshControl refreshing={loading} onRefresh={() => void load()} tintColor={C.trackPrimary} />}>
          {errorKey ? <Text style={[cs.body, { color: C.trackDanger }]} accessibilityRole="alert" accessibilityLiveRegion="polite">{tg(errorKey)}</Text> : null}
          {notice ? <Text style={[cs.body, { color: C.trackPrimary }]} accessibilityLiveRegion="polite">{notice}</Text> : null}
          {!exam && !error ? <Text style={cs.hint}>{t('loading')}</Text> : null}
          {exam ? (
            <>
              <AnyvoCard>
                <Text style={cs.section}>{`${t(`status.${exam.status}`)} · ${exam.practice ? t('practiceTag') : t('officialTag')}`}</Text>
                <Text style={cs.body}>{exam.examKinds.map(k => kindLabel(k, null, t('other'))).join(' · ')}</Text>
                {exam.location ? <Text style={cs.body}><Ionicons name="location-outline" size={14} color={C.trackTextSec} /> {exam.location}</Text> : null}
                {exam.judge ? <Text style={cs.body}>{t('judgeLine', { name: exam.judge })}</Text> : null}
                {exam.entryDeadline ? <Text style={cs.body}>{t('deadlineLine', { date: formatExamDate(exam.entryDeadline) })}</Text> : null}
                <Text style={cs.body}>{exam.maxStarters != null ? t('starters', { n: exam.startersCount, max: exam.maxStarters }) : t('startersOpen', { n: exam.startersCount })}</Text>
                {exam.notes ? <Text style={[cs.body, { marginTop: 6 }]}>{exam.notes}</Text> : null}
                {exam.officialUrl ? (
                  <View style={cs.actions}>
                    <AnyvoButton style={cs.flex} label={t('openOfficial')} icon="open-outline" variant="secondary"
                      onPress={() => { void Linking.openURL(exam.officialUrl!).catch(() => undefined); }} />
                  </View>
                ) : null}
                {canPlan && canEditExam(exam.status) ? (
                  <View style={cs.actions}>
                    <AnyvoButton style={cs.flex} label={t('edit')} icon="create-outline" variant="secondary"
                      onPress={() => router.push({ pathname: '/groups/exam/edit', params: { groupId: exam.groupId, examId: exam.examId } } as never)} />
                    {exam.status === 'draft' ? <AnyvoButton style={cs.flex} label={t('publish')} loading={busy === 'publish'}
                      onPress={() => { if (exams) void run('publish', () => exams.publish(exam.examId)); }} /> : null}
                  </View>
                ) : null}
                {hasTrackKind(exam.examKinds) && exam.status !== 'cancelled' ? (
                  <View style={cs.actions}>
                    <AnyvoButton style={cs.flex} label={tGround(canPlan && canEditExam(exam.status) ? 'openPlan' : 'openView')} icon="map-outline" variant="secondary"
                      onPress={() => router.push({ pathname: '/groups/exam/ground', params: { examId: exam.examId, groupId: exam.groupId } } as never)} />
                  </View>
                ) : null}
                {exam.status === 'draft' ? <Text style={[cs.hint, { marginTop: 8 }]}>{t('draftHint')}</Text> : null}
              </AnyvoCard>

              {/* Eigene Anmeldungen: Stand der offiziellen Anmeldung nachführen, zurückziehen */}
              {mine.map(e => (
                <AnyvoCard key={`me-${e.entryId}`}>
                  <Text style={cs.section}>{t('youStart', { dog: e.dog?.name ?? t('dogHidden') })}</Text>
                  <Text style={cs.body}>{kindLabel(e.examType, e.examLevel, t('other'))}</Text>
                  {canEditExam(exam.status) ? (
                    <>
                      <Text style={[cs.hint, { marginTop: 10 }]}>{t('myState')}</Text>
                      <View style={row}>
                        {CLUB_ENTRY_STATES.map(s => <Chip key={s} label={t(`state.${s}`)} on={e.state === s} disabled={!!busy}
                          onPress={() => { if (e.state !== s) void updateMine(e, s); }} testID={`exam-my-state-${s}`} />)}
                      </View>
                      <View style={cs.actions}>
                        <AnyvoButton style={cs.flex} label={t('withdraw')} variant="ghost" disabled={!!busy} onPress={() => withdraw(e)} />
                      </View>
                    </>
                  ) : <Text style={cs.hint}>{t(`state.${e.state}`)}</Text>}
                  {results[e.entryId] ? <MyResult result={results[e.entryId]} busy={busy} onTake={() => void takeOver(e, results[e.entryId])}
                    onDecline={() => declineResult(e)} canTake={!!e.dog} /> : exam.status === 'done' ? <Text style={[cs.hint, { marginTop: 6 }]}>{t('resultHint')}</Text> : null}
                </AnyvoCard>
              ))}

              {/* «Ich starte» mit eigenem Hund */}
              {canEnter(exam.status) && (mine.length === 0 || freeDogs.length > 0) ? (
                <AnyvoCard>
                  <Text style={cs.section}>{t('iStart')}</Text>
                  {exam.entryDeadline && exam.entryDeadline < today ? <Text style={cs.hint}>{t('deadlinePassed')}</Text> : null}
                  {isFull(exam) ? <Text style={cs.body}>{t('full')}</Text> : (
                    <>
                      <Text style={[cs.hint, { marginTop: 6 }]}>{t('myDog')}</Text>
                      <View style={row}>
                        {freeDogs.length === 0 ? <Text style={cs.body}>{t('noDogs')}</Text> : null}
                        {freeDogs.map(d => <Chip key={d.id} label={d.name} on={chosenDog === d.id} onPress={() => setForm(f => ({ ...f, dogId: d.id }))} testID={`exam-dog-${d.id}`} />)}
                      </View>
                      <Text style={[cs.hint, { marginTop: 10 }]}>{t('kind')}</Text>
                      <View style={row}>
                        {exam.examKinds.map(k => <Chip key={k} label={kindLabel(k, null, t('other'))} on={chosenKind === k}
                          onPress={() => setForm(f => ({ ...f, kind: k, level: null }))} testID={`exam-enter-kind-${k}`} />)}
                      </View>
                      {levels.length > 1 ? (
                        <>
                          <Text style={[cs.hint, { marginTop: 10 }]}>{t('level')}</Text>
                          <View style={row}>
                            {levels.map(l => <Chip key={l.key} label={l.label} on={form.level === l.key}
                              onPress={() => setForm(f => ({ ...f, kind: chosenKind, level: f.level === l.key ? null : l.key }))} />)}
                          </View>
                        </>
                      ) : null}
                      <Text style={[cs.hint, { marginTop: 10 }]}>{t('myState')}</Text>
                      <View style={row}>
                        {CLUB_ENTRY_STATES.map(s => <Chip key={s} label={t(`state.${s}`)} on={form.state === s} onPress={() => setForm(f => ({ ...f, state: s }))} testID={`exam-state-${s}`} />)}
                      </View>
                      <View style={cs.actions}>
                        <AnyvoButton style={cs.flex} label={t('iStart')} icon="ribbon-outline" loading={busy === 'enter'} disabled={!!busy || !chosenDog || !chosenKind}
                          onPress={() => void enterWith(chosenDog, chosenKind)} />
                      </View>
                      <Text style={[cs.hint, { marginTop: 6 }]}>{t('iStartHint')}</Text>
                    </>
                  )}
                </AnyvoCard>
              ) : null}

              <AnyvoCard>
                <Text style={cs.section}>{t('startList')}</Text>
                {exam.entries.length === 0 ? <Text style={cs.body}>{t('startListEmpty')}</Text> : null}
                {exam.entries.map((e, i) => {
                  const editable = canPlan && (canEditExam(exam.status) || canEnterResult(exam.status));
                  const res = canPlan ? results[e.entryId] : undefined;
                  return (
                    <View key={e.entryId} testID={`exam-entry-${e.entryId}`}>
                      {i > 0 ? <View style={cs.divider} /> : null}
                      <TouchableOpacity style={cs.row} accessibilityRole={editable ? 'button' : undefined} disabled={!editable || !!busy} onPress={() => manageEntry(e)}>
                        <View style={cs.rowText}>
                          <Text style={cs.rowTitle}>{`${e.dog?.name ?? t('dogHidden')} · ${kindLabel(e.examType, e.examLevel, t('other'))}`}</Text>
                          <Text style={cs.rowSub}>{[e.handlerName ?? t('formerMember'), res?.totalPoints != null ? t('resultPoints', { n: res.totalPoints }) : null].filter(Boolean).join(' · ')}</Text>
                        </View>
                        {res ? <Text style={{ color: RESULT_COLOR[res.state], fontWeight: '600' }}>{t(`result.${res.state}`)}</Text>
                          : canPlan && exam.status === 'done' ? <Text style={{ color: C.trackTextMut, fontWeight: '600' }}>{t('resultMissing')}</Text>
                          : <Text style={{ color: STATE_COLOR[e.state], fontWeight: '600' }}>{t(`state.${e.state}`)}</Text>}
                      </TouchableOpacity>
                    </View>
                  );
                })}
                <Text style={[cs.hint, { marginTop: 8 }]}>{t('privacy')}</Text>
              </AnyvoCard>

              {helperSummary(exam, userId).length > 0 ? (
                <AnyvoCard>
                  <Text style={cs.section}>{t('helpers')}</Text>
                  {helperSummary(exam, userId).map((h, i) => (
                    <View key={h.role}>
                      {i > 0 ? <View style={cs.divider} /> : null}
                      <View style={cs.row}>
                        <Ionicons name={ROLE_ICON[h.role] as never} size={18} color={C.trackTextSec} />
                        <View style={cs.rowText}>
                          <Text style={cs.rowTitle}>{`${t(`role.${h.role}`)} · ${h.need > 0 ? t('helperCount', { n: h.names.length, need: h.need }) : h.names.length}`}</Text>
                          <Text style={cs.rowSub}>{h.names.length ? h.names.map(n => n ?? t('formerMember')).join(', ') : t('helperNobody')}</Text>
                        </View>
                        {canEnter(exam.status) ? (
                          <TouchableOpacity accessibilityRole="button" disabled={!!busy} onPress={() => help(h.role, !h.mine, h.mine?.helperId)} testID={`exam-help-${h.role}`}>
                            <Text style={cs.textButtonLabel}>{h.mine ? t('helpOff') : t('helpOn')}</Text>
                          </TouchableOpacity>
                        ) : null}
                      </View>
                    </View>
                  ))}
                </AnyvoCard>
              ) : null}

              {canPlan && exam.status === 'published' ? (
                <AnyvoButton label={t('finish')} variant="secondary" disabled={!!busy}
                  onPress={() => { if (exams) confirm(t('finish'), t('finishText'), () => exams.finish(exam.examId)); }} />
              ) : null}
              {canPlan && canEditExam(exam.status) ? (
                <AnyvoButton label={t('cancelExam')} variant="danger" disabled={!!busy}
                  onPress={() => { if (exams) confirm(t('cancelExam'), t('cancelText'), () => exams.cancel(exam.examId)); }} />
              ) : null}
              <AnyvoButton label={t('toGroup')} variant="ghost"
                onPress={() => router.replace({ pathname: '/groups/[id]', params: { id: exam.groupId || groupId } } as never)} />
            </>
          ) : null}
        </ScrollView>
      </SafeAreaView>
    </View>
  );

  async function enterWith(dogId: string | null, kind: ClubExamKind | null) {
    if (!dogId || !kind) return;
    if (!exams || !exam) return;
    const input = { dogId, examType: kind, examLevel: form.kind === kind ? form.level : null, state: form.state };
    const next = await run('enter', async () => (await exams.enter(exam.examId, input)).exam);
    if (next) {
      setForm({ dogId: null, kind: null, level: null, state: 'interest' });
      await syncLocal(next, { examType: input.examType, examLevel: input.examLevel, state: input.state }, dogId);
    }
  }
}

/** Eigenes Ergebnis: Abteilungen, Total, bestätigen oder «Stimmt nicht». */
function MyResult({ result, busy, onTake, onDecline, canTake }: {
  result: ClubExamResult; busy: string | null; onTake: () => void; onDecline: () => void; canTake: boolean;
}) {
  const t = useClubExamT();
  const summary = [
    result.totalPoints != null ? `${result.totalPoints}${result.maxPoints != null ? ` / ${result.maxPoints}` : ''}` : null,
    result.rating, result.placement != null ? t('resultPlace', { n: result.placement }) : null,
  ].filter(Boolean).join(' · ');
  return (
    <View style={{ marginTop: 10 }} testID="my-result">
      <View style={cs.row}>
        <Text style={[cs.section, { flex: 1 }]}>{t('resultTitle')}</Text>
        {result.passed != null ? <Text style={{ color: result.passed ? C.trackPrimary : C.trackDanger, fontWeight: '700' }}>{t(result.passed ? 'resultPassed' : 'resultFailed')}</Text> : null}
      </View>
      <Text style={cs.hint}>{t('resultByLeader')}</Text>
      {result.sections.map(s => (
        <View key={s.key} style={cs.row}>
          <Text style={[cs.body, { flex: 1 }]}>{`${s.key} · ${s.label}`}</Text>
          <Text style={cs.body}>{s.points != null ? String(s.points) : s.passed != null ? t(s.passed ? 'resultPassed' : 'resultFailed') : '–'}</Text>
        </View>
      ))}
      {summary ? <View style={cs.row}><Text style={[cs.rowTitle, { flex: 1 }]}>{t('resultTotal')}</Text><Text style={cs.rowTitle}>{summary}</Text></View> : null}
      {result.notes ? <Text style={[cs.body, { marginTop: 4 }]}>{result.notes}</Text> : null}
      {canTake ? (
        <View style={cs.actions}>
          <AnyvoButton style={cs.flex} label={t(result.state === 'accepted' ? 'resultOpenBook' : 'resultTake')} icon="book-outline"
            loading={busy?.startsWith('take-') ?? false} disabled={!!busy} onPress={onTake} />
          {result.state === 'pending' ? <AnyvoButton style={cs.flex} label={t('resultDecline')} variant="secondary" disabled={!!busy} onPress={onDecline} /> : null}
        </View>
      ) : null}
      <Text style={[cs.hint, { marginTop: 6 }]}>{t(result.state === 'declined' ? 'resultDeclined' : result.state === 'accepted' ? 'resultAcceptedHint' : 'resultTakeHint')}</Text>
    </View>
  );
}
