import { useCallback, useRef, useState } from 'react';
import { Alert, ScrollView, Switch, Text, TextInput, View } from 'react-native';
import * as Location from 'expo-location';
import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AnyvoButton } from '@/components/ui/AnyvoButton';
import { AnyvoCard } from '@/components/ui/AnyvoCard';
import { useT } from '@/i18n';
import { C } from '@/constants/colors';
import { ContactScreenHeader } from '@/features/contacts/ContactScreenHeader';
import { contactStyles as cs } from '@/features/contacts/contactStyles';
import type { ClubExamDetail, ClubExamEntry } from '@/features/tracking-exchange/groups/examService';
import type { GroupMember } from '@/features/tracking-exchange/groups/groupModels';
import type { GroupErrorCode } from '@/features/tracking-exchange/groups/groupRpc';
import { GROUND_LIMITS, newFieldId, type ExamGround, type GeoPoint, type GroundField } from '@/features/tracking-exchange/groups/groundService';
import { groupErrorCode, groupErrorText, useGroupServices } from '../groupHub';
import { Chip } from './Chip';
import { kindLabel } from './examLogic';
import { formatExamDate } from './format';
import { GroundMap } from './GroundMap';
import {
  areaM2, badTimes, checkField, distanceToFieldM, fieldExtentM, fieldsFromSplit, myFields, splitIntoFields, suggestLayAt, TRACK_KINDS,
} from './groundLogic';
import { useExamGroundT } from './groundI18n';
import { useClubExamT } from './i18n';

const row = { flexDirection: 'row' as const, flexWrap: 'wrap' as const, gap: 8, marginTop: 6 };
const isTrack = (e: ClubExamEntry) => (TRACK_KINDS as readonly string[]).includes(e.examType);
const PLANNABLE = new Set(['draft', 'published']);
type Draft = { outline: GeoPoint[]; fields: GroundField[]; permissionOk: boolean; base: number | null };
const fromGround = (g: ExamGround | null): Draft => ({ outline: g?.outline ?? [], fields: g?.fields ?? [], permissionOk: g?.permissionOk === true, base: g?.updatedAtMs ?? null });
const blank = (v: string | null) => (v && v.trim() ? v.trim() : null);

/** Fährtengelände einer Vereinsprüfung: Leitung zeichnet und teilt zu, Mitglieder sehen ihr Feld. */
export default function GroupExamGroundScreen() {
  const { examId: x } = useLocalSearchParams<{ examId: string; groupId?: string }>();
  const examId = typeof x === 'string' ? x : '';
  const t = useExamGroundT();
  const tc = useClubExamT();
  const { t: tg } = useT();
  const services = useGroupServices();
  const userId = services.userId;
  const [exam, setExam] = useState<ClubExamDetail | null>(null);
  const [members, setMembers] = useState<GroupMember[]>([]);
  const [ground, setGround] = useState<ExamGround | null>(null);
  const [canPlan, setCanPlan] = useState(false);
  const [loaded, setLoaded] = useState(false);
  /** Ungespeicherte Planung; null = gespeicherter Stand. */
  const [edit, setEdit] = useState<Draft | null>(null);
  const [count, setCount] = useState<number | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [error, setError] = useState<GroupErrorCode | null>(null);
  const [problem, setProblem] = useState<'needOutline' | 'badTime' | 'splitFailed' | 'conflict' | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [where, setWhere] = useState<string | null>(null);
  const generation = useRef(0);

  const load = useCallback(async (force = false) => {
    const { grounds, exams, groups } = services;
    if (!grounds || !exams || !examId) return;
    const token = ++generation.current;
    try {
      const [gr, ex, list] = await Promise.all([grounds.get(examId), exams.get(examId), groups ? groups.list().catch(() => null) : Promise.resolve(null)]);
      if (token !== generation.current) return;
      setGround(gr.ground); setCanPlan(gr.canPlan); setExam(ex.exam);
      setMembers(list?.groups.find(x2 => x2.groupId === ex.exam.groupId)?.members ?? []);
      if (force) setEdit(null);
      setError(null);
    } catch (e) { if (token === generation.current) setError(groupErrorCode(e)); }
    finally { if (token === generation.current) setLoaded(true); }
  }, [services, examId]);
  useFocusEffect(useCallback(() => { void load(); return () => { generation.current++; }; }, [load]));

  const draft = edit ?? fromGround(ground);
  const dirty = edit !== null;
  const change = (next: (d: Draft) => Draft) => { setEdit(e => next(e ?? fromGround(ground))); setNotice(null); setProblem(null); };
  const patch = (fieldId: string, p: Partial<GroundField>) => change(d => ({
    ...d, fields: d.fields.map(f => {
      if (f.fieldId === fieldId) return { ...f, ...p };
      // Ein Start gehört zu höchstens einem Feld (Server prüft das ebenfalls).
      return p.entryId && f.entryId === p.entryId ? { ...f, entryId: null } : f;
    }),
  }));

  const entries = (exam?.entries ?? []).filter(isTrack);
  const entryOf = (id: string | null) => (id ? exam?.entries.find(e => e.entryId === id) ?? null : null);
  const editable = canPlan && !!exam && PLANNABLE.has(exam.status);
  const fieldCount = count ?? Math.max(1, Math.min(GROUND_LIMITS.fields, draft.fields.length || entries.length || 1));

  const split = () => {
    const doSplit = () => {
      const polygons = splitIntoFields(draft.outline, fieldCount);
      if (polygons.length !== fieldCount) { setProblem('splitFailed'); return; }
      change(d => ({ ...d, fields: fieldsFromSplit(polygons, entries, newFieldId) }));
      setSelected(null);
    };
    if (draft.fields.length === 0) { doSplit(); return; }
    Alert.alert(t('split'), t('splitText'), [{ text: tc('cancel'), style: 'cancel' }, { text: t('split'), style: 'destructive', onPress: doSplit }]);
  };
  const clear = () => Alert.alert(t('clear'), t('clearText'), [
    { text: tc('cancel'), style: 'cancel' },
    { text: t('clear'), style: 'destructive', onPress: () => change(d => ({ ...d, outline: [], fields: [] })) },
  ]);

  const save = async () => {
    const grounds = services.grounds;
    if (!grounds || busy) return;
    if (draft.outline.length < 3) { setProblem('needOutline'); return; }
    if (badTimes(draft.fields)) { setProblem('badTime'); return; }
    setBusy(true); setError(null); setProblem(null); setNotice(null);
    try {
      const fields = draft.fields.map(f => ({ ...f, layAt: blank(f.layAt), searchAt: blank(f.searchAt), note: blank(f.note) }));
      const r = await grounds.save(examId, { outline: draft.outline, fields, permissionOk: draft.permissionOk }, draft.base);
      setGround(r.ground); setEdit(null); setNotice(t('saved'));
    } catch (e) {
      const code = groupErrorCode(e);
      if (code === 'GROUP_CONFLICT') setProblem('conflict'); else setError(code);
    } finally { setBusy(false); }
  };

  const checkWhere = async (fs: GroundField[]) => {
    setWhere(null);
    try {
      const permission = await Location.requestForegroundPermissionsAsync();
      if (permission.status !== 'granted') { setWhere(t('locationDenied')); return; }
      const fix = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
      const here = { lat: fix.coords.latitude, lng: fix.coords.longitude };
      const best = fs.map(f => ({ f, m: distanceToFieldM(here, f.polygon) })).sort((a, b) => a.m - b.m)[0];
      if (!best) return;
      setWhere(best.m === 0 ? t('inField', { label: best.f.label }) : t('nearField', { label: best.f.label, m: Math.max(1, Math.round(best.m)) }));
    } catch { setWhere(t('locationDenied')); }
  };

  const errorKey = groupErrorText(error);
  const memberName = (uid: string) => members.find(m => m.userId === uid)?.displayName ?? t('formerMember');
  const entryText = (e: ClubExamEntry) => `${e.dog?.name ?? t('dogHidden')} · ${kindLabel(e.examType, e.examLevel, tc('other'))}`;

  const leader = () => (
    <>
      <AnyvoCard>
        <Text style={cs.hint}>{editable ? t('outlineHint') : t('readOnly')}</Text>
        <View style={{ marginTop: 8 }}>
          <GroundMap outline={draft.outline} fields={draft.fields} selected={selected} onSelect={setSelected}
            onAdd={editable && draft.outline.length < GROUND_LIMITS.outline ? p => change(d => ({ ...d, outline: [...d.outline, p] })) : undefined}
            onMove={editable ? (i, p) => change(d => ({ ...d, outline: d.outline.map((q, k) => (k === i ? p : q)) })) : undefined} />
        </View>
        {draft.outline.length >= 3 ? <Text style={[cs.body, { marginTop: 8 }]}>{t('area', { ha: (areaM2(draft.outline) / 10_000).toFixed(2) })}</Text> : null}
        {draft.outline.length >= GROUND_LIMITS.outline ? <Text style={cs.hint}>{t('outlineLimit')}</Text> : null}
        {editable ? (
          <View style={cs.actions}>
            <AnyvoButton style={cs.flex} label={t('undo')} variant="secondary" disabled={!draft.outline.length}
              onPress={() => change(d => ({ ...d, outline: d.outline.slice(0, -1) }))} />
            <AnyvoButton style={cs.flex} label={t('clear')} variant="ghost" disabled={!draft.outline.length && !draft.fields.length} onPress={clear} />
          </View>
        ) : null}
      </AnyvoCard>

      {editable && draft.outline.length >= 3 ? (
        <AnyvoCard>
          <Text style={cs.section}>{t('fieldCount')}</Text>
          <View style={[row, { alignItems: 'center' }]}>
            <Chip label="−" on={false} disabled={fieldCount <= 1} onPress={() => setCount(Math.max(1, fieldCount - 1))} testID="ground-fewer" />
            <Text style={[cs.rowTitle, { minWidth: 32, textAlign: 'center' }]} accessibilityLabel={`${t('fieldCount')} ${fieldCount}`}>{String(fieldCount)}</Text>
            <Chip label="+" on={false} disabled={fieldCount >= GROUND_LIMITS.fields} onPress={() => setCount(Math.min(GROUND_LIMITS.fields, fieldCount + 1))} testID="ground-more" />
          </View>
          <View style={cs.actions}><AnyvoButton style={cs.flex} label={t('split')} icon="grid-outline" onPress={split} /></View>
          <Text style={cs.hint}>{t('splitHint')}</Text>
        </AnyvoCard>
      ) : null}

      {draft.fields.map(f => {
        const e = entryOf(f.entryId);
        const chk = checkField(f.polygon, e?.examType ?? null, e?.examLevel ?? null);
        const ext = fieldExtentM(f.polygon);
        const hint = suggestLayAt(f.searchAt, e?.examType ?? null, e?.examLevel ?? null);
        return (
          <AnyvoCard key={f.fieldId}>
            <Text style={[cs.section, f.fieldId === selected ? { color: C.trackPrimary } : null]} onPress={() => setSelected(f.fieldId)}>{t('field', { label: f.label })}</Text>
            <Text style={cs.hint}>{t('extent', { long: Math.round(ext.long), short: Math.round(ext.short) })}</Text>
            {chk.check !== 'unknown' ? <Text style={[cs.body, { color: chk.check === 'ok' ? C.trackPrimary : C.warning }]}>{t(chk.check === 'ok' ? 'checkOk' : 'checkSmall', { m: chk.legM ?? 0 })}</Text> : null}
            {editable ? (
              <>
                <Text style={[cs.hint, { marginTop: 8 }]}>{t('label')}</Text>
                <TextInput style={cs.input} value={f.label} maxLength={GROUND_LIMITS.label} accessibilityLabel={t('label')} onChangeText={v => patch(f.fieldId, { label: v })} />
                <Text style={[cs.hint, { marginTop: 8 }]}>{t('entry')}</Text>
                <View style={row}>
                  <Chip label={t('entryNone')} on={!f.entryId} onPress={() => patch(f.fieldId, { entryId: null })} />
                  {entries.map(en => <Chip key={en.entryId} label={entryText(en)} on={f.entryId === en.entryId}
                    onPress={() => patch(f.fieldId, { entryId: en.entryId })} testID={`ground-entry-${f.fieldId}-${en.entryId}`} />)}
                </View>
                <Text style={[cs.hint, { marginTop: 8 }]}>{t('layer')}</Text>
                <View style={row}>
                  <Chip label={t('layerNone')} on={!f.layerUserId} onPress={() => patch(f.fieldId, { layerUserId: null })} />
                  {members.map(m => <Chip key={m.userId} label={m.displayName} on={f.layerUserId === m.userId}
                    onPress={() => patch(f.fieldId, { layerUserId: m.userId })} testID={`ground-layer-${f.fieldId}-${m.userId}`} />)}
                </View>
                <View style={[row, { marginTop: 8 }]}>
                  <View style={cs.flex}>
                    <Text style={cs.hint}>{t('searchAt')}</Text>
                    <TextInput style={cs.input} value={f.searchAt ?? ''} maxLength={5} keyboardType="numbers-and-punctuation" placeholder="09:30"
                      placeholderTextColor={C.trackTextMut} accessibilityLabel={t('searchAt')} onChangeText={v => patch(f.fieldId, { searchAt: v })} testID={`ground-search-${f.fieldId}`} />
                  </View>
                  <View style={cs.flex}>
                    <Text style={cs.hint}>{t('layAt')}</Text>
                    <TextInput style={cs.input} value={f.layAt ?? ''} maxLength={5} keyboardType="numbers-and-punctuation" placeholder="08:30"
                      placeholderTextColor={C.trackTextMut} accessibilityLabel={t('layAt')} onChangeText={v => patch(f.fieldId, { layAt: v })} testID={`ground-lay-${f.fieldId}`} />
                  </View>
                </View>
                {hint && hint !== f.layAt ? (
                  <View style={[row, { alignItems: 'center' }]}>
                    <Text style={cs.hint}>{t('laySuggest', { time: hint })}</Text>
                    <Chip label={t('useSuggest')} on={false} onPress={() => patch(f.fieldId, { layAt: hint })} testID={`ground-suggest-${f.fieldId}`} />
                  </View>
                ) : null}
                <Text style={[cs.hint, { marginTop: 8 }]}>{t('note')}</Text>
                <TextInput style={[cs.input, { minHeight: 70, textAlignVertical: 'top', paddingTop: 12 }]} multiline value={f.note ?? ''} maxLength={GROUND_LIMITS.note}
                  accessibilityLabel={t('note')} onChangeText={v => patch(f.fieldId, { note: v })} />
              </>
            ) : (
              <>
                <Text style={cs.body}>{`${t('entry')}: ${e ? entryText(e) : t('entryNone')}`}</Text>
                <Text style={cs.body}>{`${t('layer')}: ${f.layerUserId ? memberName(f.layerUserId) : t('layerNone')}`}</Text>
                {f.searchAt ? <Text style={cs.body}>{t('searchAtLine', { time: f.searchAt })}</Text> : null}
                {f.layAt ? <Text style={cs.body}>{t('layAtLine', { time: f.layAt })}</Text> : null}
                {f.note ? <Text style={cs.body}>{f.note}</Text> : null}
              </>
            )}
          </AnyvoCard>
        );
      })}

      <AnyvoCard>
        <View style={[cs.row, { alignItems: 'center' }]}>
          <Text style={[cs.body, cs.flex]}>{t('permission')}</Text>
          <Switch value={draft.permissionOk} disabled={!editable} accessibilityLabel={t('permission')} testID="ground-permission"
            onValueChange={v => change(d => ({ ...d, permissionOk: v }))} />
        </View>
        <Text style={cs.hint}>{draft.permissionOk ? t('permissionHint') : t('permissionOpen')}</Text>
      </AnyvoCard>

      {problem ? <Text style={[cs.body, { color: C.trackDanger }]} accessibilityRole="alert">{t(problem)}</Text> : null}
      {problem === 'conflict' ? <AnyvoButton label={t('reload')} variant="secondary" onPress={() => void load(true)} /> : null}
      {editable ? (
        <>
          {dirty ? <Text style={cs.hint}>{t('unsaved')}</Text> : null}
          <AnyvoButton label={t('save')} loading={busy} disabled={busy || !dirty} onPress={() => void save()} />
        </>
      ) : null}
    </>
  );

  const member = () => {
    const own = ground ? myFields(ground.fields, userId, exam?.entries ?? []) : [];
    if (!ground) return <AnyvoCard><Text style={cs.body}>{t('noGround')}</Text></AnyvoCard>;
    if (own.length === 0) return <AnyvoCard><Text style={cs.body}>{t('noField')}</Text></AnyvoCard>;
    const ownFields = [...new Map(own.map(o => [o.field.fieldId, o.field])).values()];
    return (
      <>
        <AnyvoCard><GroundMap outline={[]} fields={ownFields} /></AnyvoCard>
        {own.map(({ field: f, role }) => {
          const e = entryOf(f.entryId);
          return (
            <AnyvoCard key={`${role}-${f.fieldId}`}>
              <Text style={cs.section}>{t(role === 'layer' ? 'youLay' : 'yourField', { label: f.label })}</Text>
              {e ? <Text style={cs.body}>{t('forEntry', { dog: e.dog?.name ?? t('dogHidden'), kind: kindLabel(e.examType, e.examLevel, tc('other')) })}</Text> : null}
              {role === 'layer' && f.layAt ? <Text style={cs.body}>{t('layAtLine', { time: f.layAt })}</Text> : null}
              {f.searchAt ? <Text style={cs.body}>{t('searchAtLine', { time: f.searchAt })}</Text> : null}
              {role === 'layer' && f.note ? <Text style={[cs.body, { marginTop: 6 }]}>{f.note}</Text> : null}
            </AnyvoCard>
          );
        })}
        <AnyvoButton label={t('checkLocation')} icon="locate-outline" variant="secondary" onPress={() => void checkWhere(ownFields)} />
        {where ? <Text style={cs.body} accessibilityLiveRegion="polite">{where}</Text> : null}
      </>
    );
  };

  return (
    <View style={cs.root}>
      <SafeAreaView edges={['top']} style={cs.flex}>
        <ContactScreenHeader title={t('title')} subtitle={exam ? `${exam.title} · ${formatExamDate(exam.examDate)}` : undefined} />
        <ScrollView contentContainerStyle={cs.scroll} keyboardShouldPersistTaps="handled">
          {errorKey ? <Text style={[cs.body, { color: C.trackDanger }]} accessibilityRole="alert">{tg(errorKey)}</Text> : null}
          {notice ? <Text style={[cs.body, { color: C.trackPrimary }]} accessibilityLiveRegion="polite">{notice}</Text> : null}
          {!loaded && !error ? <Text style={cs.hint}>{t('loading')}</Text> : null}
          {loaded && exam ? (canPlan ? leader() : member()) : null}
          {loaded && exam ? <Text style={cs.hint}>{t('planningOnly')}</Text> : null}
          {loaded && exam ? <Text style={cs.hint}>{t('privacy')}</Text> : null}
        </ScrollView>
      </SafeAreaView>
    </View>
  );
}
