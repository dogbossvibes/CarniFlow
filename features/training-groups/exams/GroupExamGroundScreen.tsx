import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Platform, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, useWindowDimensions, View } from 'react-native';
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
import { metersToSteps } from '@/features/tracking/utils/steps';
import {
  BARRIER_KINDS, EMPTY_TERRAIN, GROUND_GROWTHS, GROUND_LIMITS, GROUND_SLOPES, GROUND_SOILS, newFieldId,
  type BarrierKind, type ExamGround, type GeoPoint, type GroundField, type GroundTerrain,
} from '@/features/tracking-exchange/groups/groundService';
import { groupErrorCode, groupErrorText, useGroupServices } from '../groupHub';
import { useLeaveGuard } from '../useLeaveGuard';
import { Chip } from './Chip';
import { kindLabel } from './examLogic';
import { formatExamDate } from './format';
import { GroundMap, type GroundMapApi } from './GroundMap';
import { GroundPlaceSearch } from './GroundPlaceSearch';
import { useWebT } from '@/features/web/webI18n';
import { GroundPlanOverview } from './GroundPlanOverview';
import {
  areaM2, badTimes, checkField, distanceToFieldM, fieldExtentM, fieldsFromSplit, firstHeading, myFields, pathLengthM, seedFor,
  splitIntoFields, suggestLayAt, templateFor, TRACK_KINDS,
} from './groundLogic';
import { suggestTrack } from './trackSuggest';
import { emptyHistory, insertPoint, record, redo as redoStep, removePoint, undo as undoStep, type History } from './groundEdit';
import { GroundWorkspace } from '@/features/web/ground/GroundWorkspace';
import { mergeGround, type GroundState, type MergeConflict } from './groundMerge';
import { useExamLive, type ExamLiveSignal } from '@/features/tracking-exchange/groups/examLive';
import { useExamGroundT } from './groundI18n';
import { useClubExamT } from './i18n';
import i18n from '@/i18n/config';
import { STACK_SCREEN_EDGES } from '@/lib/safeAreaEdges';

const row = { flexDirection: 'row' as const, flexWrap: 'wrap' as const, gap: 8, marginTop: 6 };
const isTrack = (e: ClubExamEntry) => (TRACK_KINDS as readonly string[]).includes(e.examType);
const PLANNABLE = new Set(['draft', 'published']);
type Draft = { outline: GeoPoint[]; fields: GroundField[]; permissionOk: boolean; terrain: GroundTerrain; base: number | null };
const fromGround = (g: ExamGround | null): Draft => ({ outline: g?.outline ?? [], fields: g?.fields ?? [], permissionOk: g?.permissionOk === true,
  terrain: g?.terrain ?? EMPTY_TERRAIN, base: g?.updatedAtMs ?? null });
/** «select» nur im Browser: Klicks setzen keine Punkte, Ecken lassen sich wählen und verschieben. */
type Mode = 'select' | 'outline' | 'barrier' | 'access';
const WIND_DIRS = [0, 45, 90, 135, 180, 225, 270, 315] as const;
/** Zufahrt zählt für ein Feld, wenn sie höchstens so weit davon entfernt ist (m). */
const ACCESS_NEAR_M = 60;
const stateOf = (g: ExamGround | null): GroundState => ({ outline: g?.outline ?? [], fields: g?.fields ?? [], permissionOk: g?.permissionOk === true,
  terrain: g?.terrain ?? EMPTY_TERRAIN });
/** Ab dieser Breite zeigt der Browser Karte und Felder nebeneinander (Arbeit am Laptop). */
const WIDE_MIN = 1000;
const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]?.toUpperCase() ?? '').join('') || '?';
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
  /** Server-Stand, auf dem die ungespeicherte Planung beruht (für den Abgleich beim gleichzeitigen Planen). */
  const [editBase, setEditBase] = useState<ExamGround | null>(null);
  const [count, setCount] = useState<number | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [error, setError] = useState<GroupErrorCode | null>(null);
  const [problem, setProblem] = useState<'needOutline' | 'badTime' | 'splitFailed' | 'conflict' | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [where, setWhere] = useState<string | null>(null);
  const [mode, setMode] = useState<Mode>('outline');
  const [pending, setPending] = useState<GeoPoint[]>([]);
  const [barrierKind, setBarrierKind] = useState<BarrierKind>('path');
  const [rounds, setRounds] = useState<Record<string, number>>({});
  const [sketchMsg, setSketchMsg] = useState<Record<string, string>>({});
  const generation = useRef(0);
  /** Rückgängig/Wiederholen der ungespeicherten Planung (null = gespeicherter Stand). */
  const [history, setHistory] = useState<History<Draft | null>>(emptyHistory);
  const [activePoint, setActivePoint] = useState<number | null>(null);
  /** Karte in der App: für die Ortssuche (flyTo). */
  const mapApi = useRef<GroundMapApi | null>(null);
  const w = useWebT();
  const { width, height } = useWindowDimensions();
  const wide = Platform.OS === 'web' && width >= WIDE_MIN;
  const wideRef = useRef(wide);
  useEffect(() => { wideRef.current = wide; }, [wide]);
  const firstLoad = useRef(true);

  const load = useCallback(async (force = false) => {
    const { grounds, exams, groups } = services;
    if (!grounds || !exams || !examId) return;
    const token = ++generation.current;
    try {
      const [gr, ex, list] = await Promise.all([grounds.get(examId), exams.get(examId), groups ? groups.list().catch(() => null) : Promise.resolve(null)]);
      if (token !== generation.current) return;
      setGround(gr.ground); setCanPlan(gr.canPlan); setExam(ex.exam);
      // Im Browser startet die Karte im Auswahlmodus: kein versehentlicher Punkt. Nach der Ortssuche oder mit «Fläche» wird gezeichnet.
      if (firstLoad.current) { firstLoad.current = false; if (wideRef.current) setMode('select'); }
      setMembers(list?.groups.find(x2 => x2.groupId === ex.exam.groupId)?.members ?? []);
      if (force) { setEdit(null); setEditBase(null); setHistory(emptyHistory()); setActivePoint(null); }
      setError(null);
    } catch (e) { if (token === generation.current) setError(groupErrorCode(e)); }
    finally { if (token === generation.current) setLoaded(true); }
  }, [services, examId]);
  useFocusEffect(useCallback(() => { void load(); return () => { generation.current++; }; }, [load]));

  const draft = edit ?? fromGround(ground);
  const dirty = edit !== null;
  // Ungespeicherte Planung nicht still verlieren (Zurück, Wegnavigieren, im Browser Tab schliessen).
  useLeaveGuard(dirty, t('leaveBody'));
  const change = (next: (d: Draft) => Draft) => {
    if (edit === null) setEditBase(ground);
    setHistory(h => record(h, edit));
    setEdit(e => next(e ?? fromGround(ground))); setNotice(null); setProblem(null);
  };
  /** Schritt zurück: zuerst offene Sperrlinien-Punkte, dann die Planung. Zurück auf null = gespeicherter Stand. */
  const undo = () => {
    if (pending.length) { setPending(x2 => x2.slice(0, -1)); return; }
    const r = undoStep(history, edit);
    if (!r) return;
    setHistory(r.history); setEdit(r.value); if (r.value === null) setEditBase(null);
    setActivePoint(null); setNotice(null); setProblem(null);
  };
  const redo = () => {
    const r = redoStep(history, edit);
    if (!r) return;
    if (edit === null) setEditBase(ground);
    setHistory(r.history); setEdit(r.value); setActivePoint(null);
  };
  const removeCorner = (i: number) => { change(d => ({ ...d, outline: removePoint(d.outline, i) })); setActivePoint(null); };
  const insertCorner = (after: number, p: GeoPoint) => {
    if (draft.outline.length >= GROUND_LIMITS.outline) return;
    change(d => ({ ...d, outline: insertPoint(d.outline, after, p) })); setActivePoint(after + 1);
  };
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
    { text: t('clear'), style: 'destructive', onPress: () => { change(d => ({ ...d, outline: [], fields: [] })); setActivePoint(null); } },
  ]);

  const conflictText = (cs2: MergeConflict[]) => t('liveConflict', {
    what: cs2.map(c => (c.kind === 'field' ? t('field', { label: c.label }) : t(`what.${c.kind}`))).join(', '),
  });
  /** Neuen Server-Stand übernehmen; eigene ungespeicherte Änderungen bleiben (Abgleich pro Feld). */
  const applyServer = (next: ExamGround | null, current: Draft | null, base: ExamGround | null): { draft: Draft | null; conflicts: MergeConflict[] } => {
    setGround(next);
    if (!current) return { draft: null, conflicts: [] };
    const { merged, conflicts } = mergeGround(stateOf(base), { outline: current.outline, fields: current.fields, permissionOk: current.permissionOk, terrain: current.terrain }, stateOf(next));
    const d = { ...merged, base: next?.updatedAtMs ?? null };
    setEdit(d); setEditBase(next); setHistory(emptyHistory()); setActivePoint(null);
    return { draft: d, conflicts };
  };
  const refreshGround = async (by: string | null) => {
    const grounds = services.grounds;
    if (!grounds) return;
    try {
      const r = await grounds.get(examId);
      if (r.ground?.updatedAtMs === ground?.updatedAtMs) return;
      const { conflicts } = applyServer(r.ground, edit, editBase);
      if (conflicts.length) setNotice(conflictText(conflicts));
      else if (by && by !== userId) setNotice(t('liveUpdated', { name: members.find(m => m.userId === by)?.displayName ?? t('someone') }));
    } catch { /* nächster Versuch beim nächsten Signal oder Öffnen */ }
  };
  const onSignal = (sig: ExamLiveSignal) => {
    if (sig.area === 'ground') void refreshGround(sig.byUserId);
    else void services.exams?.get(examId).then(r => setExam(r.exam)).catch(() => undefined);
  };
  const { present, live } = useExamLive(examId, userId, onSignal, canPlan ? selected : null);
  const nameOf = (uid: string) => members.find(m => m.userId === uid)?.displayName ?? t('someone');

  const save = async (override?: Draft, retried = false): Promise<void> => {
    const grounds = services.grounds;
    if (!grounds || (busy && !retried)) return;
    const draft = override ?? (edit ?? fromGround(ground));
    if (draft.outline.length < 3) { setProblem('needOutline'); return; }
    if (badTimes(draft.fields)) { setProblem('badTime'); return; }
    setBusy(true); setError(null); setProblem(null); setNotice(null);
    try {
      const fields = draft.fields.map(f => ({ ...f, layAt: blank(f.layAt), searchAt: blank(f.searchAt), note: blank(f.note) }));
      const r = await grounds.save(examId, { outline: draft.outline, fields, permissionOk: draft.permissionOk, terrain: draft.terrain }, draft.base);
      setGround(r.ground); setEdit(null); setEditBase(null); setHistory(emptyHistory()); setNotice(t('saved'));
    } catch (e) {
      const code = groupErrorCode(e);
      if (code !== 'GROUP_CONFLICT') { setError(code); return; }
      // Jemand hat inzwischen gespeichert: abgleichen und, wenn nichts doppelt geändert ist, gleich nochmals speichern.
      if (!retried) {
        try {
          const now = await grounds.get(examId);
          const { draft: merged, conflicts } = applyServer(now.ground, draft, editBase);
          if (merged && conflicts.length === 0) { await save(merged, true); return; }
          if (conflicts.length) { setNotice(conflictText(conflicts)); return; }
        } catch { /* fällt auf «Neu laden» zurück */ }
      }
      setProblem('conflict');
    } finally { if (!retried) setBusy(false); }
  };

  const setTerrain = (p: Partial<GroundTerrain>) => change(d => ({ ...d, terrain: { ...d.terrain, ...p } }));
  const tapMap = (p: GeoPoint) => {
    if (mode === 'select' && wide) return;
    if (mode === 'access') { setTerrain({ access: p }); return; }
    if (mode === 'barrier') { if (pending.length < GROUND_LIMITS.barrierPoints) setPending(x2 => [...x2, p]); return; }
    if (draft.outline.length < GROUND_LIMITS.outline) change(d => ({ ...d, outline: [...d.outline, p] }));
  };
  const finishBarrier = () => {
    if (pending.length >= 2 && draft.terrain.barriers.length < GROUND_LIMITS.barriers) {
      setTerrain({ barriers: [...draft.terrain.barriers, { kind: barrierKind, points: pending }] });
    }
    setPending([]);
  };

  /** Fährte(n) nach Vorlage vorschlagen; next = neue Variante statt der bisherigen. */
  const suggest = (ids: string[], next: boolean) => {
    const terrain = draft.terrain;
    const nextRounds = { ...rounds }, msgs: Record<string, string> = { ...sketchMsg };
    let fields = draft.fields;
    for (const id of ids) {
      const f = fields.find(x2 => x2.fieldId === id);
      if (!f) continue;
      const e = entryOf(f.entryId);
      const tpl = e ? templateFor(e.examType, e.examLevel) : null;
      if (!tpl) { msgs[id] = t('sketchNoTemplate'); continue; }
      const round = (nextRounds[id] ?? 0) + (next ? 1 : 0);
      nextRounds[id] = round;
      const access = terrain.access && distanceToFieldM(terrain.access, f.polygon) <= ACCESS_NEAR_M ? terrain.access : null;
      const sketch = suggestTrack(f.polygon, tpl, {
        seed: seedFor(id, round), firstHeadingDeg: firstHeading(terrain.windFrom, terrain.firstLeg), access,
        barriers: terrain.barriers.map(b => b.points),
        avoid: fields.filter(o => o.fieldId !== id && o.sketch).map(o => o.sketch!.points),
      });
      if (!sketch) { msgs[id] = t('sketchNoFit', { label: f.label }); continue; }
      delete msgs[id];
      fields = fields.map(o => (o.fieldId === id ? { ...o, sketch: { points: sketch.points, articles: sketch.articles }, start: sketch.points[0] } : o));
    }
    setRounds(nextRounds); setSketchMsg(msgs);
    change(d => ({ ...d, fields }));
  };
  const sketchInfo = (f: GroundField) => (f.sketch ? t('sketchInfo', {
    legs: f.sketch.points.length - 1, articles: f.sketch.articles.length, steps: metersToSteps(pathLengthM(f.sketch.points)),
  }) : null);
  const terrainText = (f: GroundField) => [f.soil ? t(`soil.${f.soil}`) : null, f.growth ? `${t('growth')} ${t(`growth.${f.growth}`)}` : null,
    f.slope ? `${t('slope')} ${t(`slope.${f.slope}`)}` : null].filter(Boolean).join(' · ');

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

  const leaderMap = () => (
      <AnyvoCard>
        {editable ? (
          <GroundPlaceSearch onPick={pl => { mapApi.current?.flyTo({ lat: pl.lat, lng: pl.lng }); setActivePoint(null); if (mode !== 'barrier' && mode !== 'access') setMode('outline'); }} />
        ) : null}
        {editable ? (
          <View style={[row, { marginTop: 8 }]}>
            {(['outline', 'barrier', 'access'] as const).map(m => (
              <Chip key={m} label={t(m === 'outline' ? 'modeOutline' : m === 'barrier' ? 'modeBarrier' : 'modeAccess')} on={mode === m || (m === 'outline' && mode === 'select')}
                onPress={() => { if (mode === 'barrier' && m !== 'barrier') finishBarrier(); setMode(m); }} testID={`ground-mode-${m}`} />
            ))}
          </View>
        ) : null}
        <Text style={[cs.hint, { marginTop: 6 }]}>{!editable ? t('readOnly') : mode === 'barrier' ? t('barrierHint') : mode === 'access' ? t('accessHint') : t('outlineHint')}</Text>
        <View style={{ marginTop: 8 }}>
          <GroundMap outline={draft.outline} fields={draft.fields} selected={selected} onSelect={setSelected} height={wide ? Math.max(420, height - 300) : undefined}
            barriers={draft.terrain.barriers} pending={pending} access={draft.terrain.access}
            onAdd={editable ? tapMap : undefined}
            onMove={editable && mode === 'outline' ? (i, p) => change(d => ({ ...d, outline: d.outline.map((q, k) => (k === i ? p : q)) })) : undefined}
            activePoint={editable && mode === 'outline' ? activePoint : null} onPointSelect={editable && mode === 'outline' ? setActivePoint : undefined}
            onReady={api => { mapApi.current = api; }} />
        </View>
        {editable && mode === 'outline' && activePoint !== null && activePoint < draft.outline.length ? (
          // Gewählte Ecke (Ecke auf der Karte antippen): gezielt löschen oder danach einen Punkt einfügen.
          <View style={{ marginTop: 8 }}>
            <Text style={cs.hint}>{w('ptTitle', { n: activePoint + 1, m: draft.outline.length })}</Text>
            <View style={cs.actions}>
              <AnyvoButton style={cs.flex} label={w('ptDelete')} variant="ghost" onPress={() => removeCorner(activePoint)} />
              <AnyvoButton style={cs.flex} label={w('ptInsert')} variant="secondary"
                disabled={draft.outline.length < 2 || draft.outline.length >= GROUND_LIMITS.outline}
                onPress={() => {
                  const a = draft.outline[activePoint], b = draft.outline[(activePoint + 1) % draft.outline.length];
                  insertCorner(activePoint, { lat: (a.lat + b.lat) / 2, lng: (a.lng + b.lng) / 2 });
                }} />
            </View>
          </View>
        ) : null}
        {editable && mode === 'barrier' ? (
          <>
            <Text style={[cs.hint, { marginTop: 8 }]}>{t('barrierKind')}</Text>
            <View style={row}>
              {BARRIER_KINDS.map(k => <Chip key={k} label={t(`barrier.${k}`)} on={barrierKind === k} onPress={() => setBarrierKind(k)} testID={`ground-barrier-${k}`} />)}
            </View>
            <View style={cs.actions}>
              <AnyvoButton style={cs.flex} label={t('barrierDone')} disabled={pending.length < 2} onPress={finishBarrier} />
              <AnyvoButton style={cs.flex} label={t('barrierUndo')} variant="ghost" disabled={!draft.terrain.barriers.length && !pending.length}
                onPress={() => { if (pending.length) setPending([]); else setTerrain({ barriers: draft.terrain.barriers.slice(0, -1) }); }} />
            </View>
          </>
        ) : null}
        {editable && mode === 'access' && draft.terrain.access ? (
          <View style={cs.actions}><AnyvoButton style={cs.flex} label={t('accessClear')} variant="ghost" onPress={() => setTerrain({ access: null })} /></View>
        ) : null}
        {draft.terrain.barriers.length ? <Text style={cs.hint}>{t('barrierCount', { n: draft.terrain.barriers.length })}</Text> : null}
        {draft.outline.length >= 3 ? <Text style={[cs.body, { marginTop: 8 }]}>{t('area', { ha: (areaM2(draft.outline) / 10_000).toFixed(2) })}</Text> : null}
        {draft.outline.length >= GROUND_LIMITS.outline ? <Text style={cs.hint}>{t('outlineLimit')}</Text> : null}
        {editable && mode === 'outline' ? (
          <View style={cs.actions}>
            <AnyvoButton style={cs.flex} label={t('undo')} variant="secondary" disabled={!draft.outline.length}
              onPress={() => change(d => ({ ...d, outline: d.outline.slice(0, -1) }))} />
            <AnyvoButton style={cs.flex} label={t('clear')} variant="ghost" disabled={!draft.outline.length && !draft.fields.length} onPress={clear} />
          </View>
        ) : null}
      </AnyvoCard>
  );

  /** Kurzfassung eines Feldes (Mitglieder ohne Planungsrecht und nicht gewählte Felder im Browser). */
  const fieldSummary = (f: GroundField, e: ClubExamEntry | null) => (
    <>
      <Text style={cs.body}>{`${t('entry')}: ${e ? entryText(e) : t('entryNone')}`}</Text>
      <Text style={cs.body}>{`${t('layer')}: ${f.layerUserId ? memberName(f.layerUserId) : t('layerNone')}`}</Text>
      {f.searchAt ? <Text style={cs.body}>{t('searchAtLine', { time: f.searchAt })}</Text> : null}
      {f.layAt ? <Text style={cs.body}>{t('layAtLine', { time: f.layAt })}</Text> : null}
      {terrainText(f) ? <Text style={cs.body}>{t('terrainLine', { text: terrainText(f) })}</Text> : null}
      {f.note ? <Text style={cs.body}>{f.note}</Text> : null}
    </>
  );

  const leaderSide = (inBar = false) => (
    <>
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

      {editable && draft.fields.length > 0 ? (
        <AnyvoCard>
          <Text style={cs.section}>{t('sketchCard')}</Text>
          <Text style={[cs.hint, { marginTop: 6 }]}>{t('wind')}</Text>
          <View style={row}>
            <Chip label={t('windNone')} on={draft.terrain.windFrom == null} onPress={() => setTerrain({ windFrom: null })} />
            {WIND_DIRS.map(d => <Chip key={d} label={t(`dir.${d}`)} on={draft.terrain.windFrom === d} onPress={() => setTerrain({ windFrom: d })} testID={`ground-wind-${d}`} />)}
          </View>
          {draft.terrain.windFrom != null ? (
            <>
              <Text style={[cs.hint, { marginTop: 6 }]}>{t('firstLeg')}</Text>
              <View style={row}>
                <Chip label={t('withWind')} on={draft.terrain.firstLeg !== 'against'} onPress={() => setTerrain({ firstLeg: 'with' })} testID="ground-leg-with" />
                <Chip label={t('againstWind')} on={draft.terrain.firstLeg === 'against'} onPress={() => setTerrain({ firstLeg: 'against' })} testID="ground-leg-against" />
              </View>
            </>
          ) : null}
          <View style={cs.actions}>
            <AnyvoButton style={cs.flex} label={t('suggestAll')} icon="sparkles-outline" onPress={() => suggest(draft.fields.map(f => f.fieldId), false)} />
          </View>
          <Text style={cs.hint}>{t('sketchHint')}</Text>
        </AnyvoCard>
      ) : null}

      {draft.fields.map(f => {
        const e = entryOf(f.entryId);
        // Im Browser ist nur das gewählte Feld aufgeklappt; die anderen zeigen ihre Kurzfassung.
        const open = !wide || f.fieldId === selected;
        const chk = checkField(f.polygon, e?.examType ?? null, e?.examLevel ?? null);
        const ext = fieldExtentM(f.polygon);
        const hint = suggestLayAt(f.searchAt, e?.examType ?? null, e?.examLevel ?? null);
        return (
          <AnyvoCard key={f.fieldId}>
            <Text style={[cs.section, f.fieldId === selected ? { color: C.trackPrimary } : null]} onPress={() => setSelected(f.fieldId)}>{t('field', { label: f.label })}</Text>
            <Text style={cs.hint}>{t('extent', { long: Math.round(ext.long), short: Math.round(ext.short) })}</Text>
            {chk.check !== 'unknown' ? <Text style={[cs.body, { color: chk.check === 'ok' ? C.trackPrimary : C.warning }]}>{t(chk.check === 'ok' ? 'checkOk' : 'checkSmall', { m: chk.legM ?? 0 })}</Text> : null}
            {present.filter(p => p.fieldId === f.fieldId).map(p => (
              <Text key={p.userId} style={[cs.hint, { color: '#9db8ff' }]}>{t('editingField', { name: nameOf(p.userId) })}</Text>
            ))}
            {f.sketch ? <Text style={cs.body}>{sketchInfo(f)}</Text> : null}
            {editable && !open ? (
              <>
                {fieldSummary(f, e)}
                <Pressable accessibilityRole="button" style={ws.openField} onPress={() => setSelected(f.fieldId)} testID={`ground-open-${f.fieldId}`}>
                  <Text style={ws.openFieldText}>{t('editField')}</Text>
                </Pressable>
              </>
            ) : null}
            {sketchMsg[f.fieldId] ? <Text style={[cs.body, { color: C.warning }]} accessibilityLiveRegion="polite">{sketchMsg[f.fieldId]}</Text> : null}
            {editable && open ? (
              <>
                <View style={cs.actions}>
                  <AnyvoButton style={cs.flex} label={f.sketch ? t('suggestAgain') : t('suggest')} variant="secondary" icon="sparkles-outline"
                    onPress={() => suggest([f.fieldId], !!f.sketch)} />
                  {f.sketch ? <AnyvoButton style={cs.flex} label={t('sketchRemove')} variant="ghost" onPress={() => patch(f.fieldId, { sketch: null })} /> : null}
                </View>
                <Text style={[cs.hint, { marginTop: 8 }]}>{t('soil')}</Text>
                <View style={row}>
                  {GROUND_SOILS.map(v => <Chip key={v} label={t(`soil.${v}`)} on={f.soil === v} onPress={() => patch(f.fieldId, { soil: f.soil === v ? null : v })} testID={`ground-soil-${f.fieldId}-${v}`} />)}
                </View>
                <Text style={[cs.hint, { marginTop: 8 }]}>{t('growth')}</Text>
                <View style={row}>
                  {GROUND_GROWTHS.map(v => <Chip key={v} label={t(`growth.${v}`)} on={f.growth === v} onPress={() => patch(f.fieldId, { growth: f.growth === v ? null : v })} />)}
                </View>
                <Text style={[cs.hint, { marginTop: 8 }]}>{t('slope')}</Text>
                <View style={row}>
                  {GROUND_SLOPES.map(v => <Chip key={v} label={t(`slope.${v}`)} on={f.slope === v} onPress={() => patch(f.fieldId, { slope: f.slope === v ? null : v })} />)}
                </View>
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
            ) : !editable ? fieldSummary(f, e) : null}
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
      {editable && !inBar ? (
        <>
          {dirty ? <Text style={cs.hint}>{t('unsaved')}</Text> : null}
          <AnyvoButton label={t('save')} loading={busy} disabled={busy || !dirty} onPress={() => void save()} />
        </>
      ) : null}
    </>
  );
  const leader = () => <>{leaderMap()}{leaderSide()}</>;

  const member = () => {
    const own = ground ? myFields(ground.fields, userId, exam?.entries ?? []) : [];
    if (!ground) return <AnyvoCard><Text style={cs.body}>{t('noGround')}</Text></AnyvoCard>;
    if (own.length === 0) return <AnyvoCard><Text style={cs.body}>{t('noField')}</Text></AnyvoCard>;
    const ownFields = [...new Map(own.map(o => [o.field.fieldId, o.field])).values()];
    return (
      <>
        <AnyvoCard><GroundMap outline={[]} fields={ownFields} barriers={ground.terrain?.barriers ?? []} access={ground.terrain?.access ?? null} /></AnyvoCard>
        {own.map(({ field: f, role }) => {
          const e = entryOf(f.entryId);
          return (
            <AnyvoCard key={`${role}-${f.fieldId}`}>
              <Text style={cs.section}>{t(role === 'layer' ? 'youLay' : 'yourField', { label: f.label })}</Text>
              {e ? <Text style={cs.body}>{t('forEntry', { dog: e.dog?.name ?? t('dogHidden'), kind: kindLabel(e.examType, e.examLevel, tc('other')) })}</Text> : null}
              {role === 'layer' && f.layAt ? <Text style={cs.body}>{t('layAtLine', { time: f.layAt })}</Text> : null}
              {f.searchAt ? <Text style={cs.body}>{t('searchAtLine', { time: f.searchAt })}</Text> : null}
              {role === 'layer' && terrainText(f) ? <Text style={cs.body}>{t('terrainLine', { text: terrainText(f) })}</Text> : null}
              {role === 'layer' && f.sketch ? <Text style={cs.body}>{sketchInfo(f)}</Text> : null}
              {role === 'layer' && f.sketch ? <Text style={cs.hint}>{t('sketchLayer')}</Text> : null}
              {role === 'layer' && f.note ? <Text style={[cs.body, { marginTop: 6 }]}>{f.note}</Text> : null}
            </AnyvoCard>
          );
        })}
        <AnyvoButton label={t('checkLocation')} icon="locate-outline" variant="secondary" onPress={() => void checkWhere(ownFields)} />
        {where ? <Text style={cs.body} accessibilityLiveRegion="polite">{where}</Text> : null}
      </>
    );
  };

  function liveLine() {
    if (!live && present.length === 0) return null;
    return (
      <View style={ws.liveRow}>
        <Text style={[cs.hint, { color: C.trackPrimary }]} accessibilityLiveRegion="polite" testID="ground-live">
          {[live ? `● ${t('liveOn')}` : null, present.length ? t('presentNow', { names: present.map(p => nameOf(p.userId)).join(', ') }) : null].filter(Boolean).join(' · ')}
        </Text>
        {wide ? present.map(p => (
          <View key={p.userId} style={ws.avatar} accessibilityLabel={nameOf(p.userId)}><Text style={ws.avatarText}>{initials(nameOf(p.userId))}</Text></View>
        )) : null}
      </View>
    );
  }

  // Browser am Laptop: Arbeitsfläche mit Karte über die ganze Höhe, Werkzeugen auf der Karte und Schritten rechts.
  if (wide && loaded && exam && canPlan) {
    const workMode: Mode = !editable ? 'select' : mode;
    return (
      <GroundWorkspace
        examId={examId} groupId={exam.groupId} title={t('title')} subtitle={[exam.title, formatExamDate(exam.examDate), exam.location].filter(Boolean).join(' · ')}
        editable={editable} mode={workMode}
        onMode={m => { if (mode === 'barrier' && m !== 'barrier') finishBarrier(); setActivePoint(null); setMode(m); }}
        outline={draft.outline} fields={draft.fields} barriers={draft.terrain.barriers} access={draft.terrain.access} pendingCount={pending.length}
        starts={entries.length} dirty={dirty} busy={busy} onSave={() => void save()}
        canUndo={pending.length > 0 || history.past.length > 0} canRedo={history.future.length > 0} onUndo={undo} onRedo={redo}
        onClear={clear} onFinishBarrier={finishBarrier}
        activePoint={activePoint} onPointSelect={editable ? setActivePoint : undefined}
        onRemovePoint={editable ? removeCorner : undefined} onInsertPoint={editable ? insertCorner : undefined}
        onAdopt={g => { change(d => ({ ...d, outline: g.outline, terrain: { ...d.terrain, barriers: g.terrain?.barriers ?? [], access: g.terrain?.access ?? null } })); setMode('select'); }}
        mapProps={{
          outline: draft.outline, fields: draft.fields, selected, onSelect: setSelected,
          barriers: draft.terrain.barriers, pending, access: draft.terrain.access,
          onAdd: editable && workMode !== 'select' ? tapMap : undefined,
          onMove: editable && (workMode === 'select' || workMode === 'outline') ? (i, p) => change(d => ({ ...d, outline: d.outline.map((q, k) => (k === i ? p : q)) })) : undefined,
        }}
        top={<>
          {errorKey ? <Text style={[cs.body, { color: C.trackDanger }]} accessibilityRole="alert">{tg(errorKey)}</Text> : null}
          {liveLine()}
        </>}
        side={<>
          {notice ? <Text style={[cs.body, { color: C.trackPrimary }]} accessibilityLiveRegion="polite">{notice}</Text> : null}
          {draft.fields.length ? (
            <GroundPlanOverview title={`${t('title')} · ${exam.title}`} subtitle={[formatExamDate(exam.examDate), exam.location].filter(Boolean).join(' · ')}
              outline={draft.outline} fields={draft.fields} permissionOk={draft.permissionOk} dirty={dirty}
              trackEntries={entries} entryOf={entryOf} entryText={entryText} memberName={memberName}
              selected={selected} onSelect={setSelected} lang={i18n.language || 'de'} />
          ) : null}
          {leaderSide(true)}
          <Text style={cs.hint}>{t('planningOnly')}</Text>
          <Text style={cs.hint}>{t('privacy')}</Text>
        </>}
      />
    );
  }

  return (
    <View style={cs.root}>
      <SafeAreaView edges={STACK_SCREEN_EDGES} style={cs.flex}>
        <ContactScreenHeader title={t('title')} subtitle={exam ? `${exam.title} · ${formatExamDate(exam.examDate)}` : undefined} />
        <ScrollView contentContainerStyle={cs.scroll} keyboardShouldPersistTaps="handled">
          {errorKey ? <Text style={[cs.body, { color: C.trackDanger }]} accessibilityRole="alert">{tg(errorKey)}</Text> : null}
          {notice ? <Text style={[cs.body, { color: C.trackPrimary }]} accessibilityLiveRegion="polite">{notice}</Text> : null}
          {!loaded && !error ? <Text style={cs.hint}>{t('loading')}</Text> : null}
          {loaded && exam ? liveLine() : null}
          {loaded && exam ? (canPlan ? leader() : member()) : null}
          {loaded && exam ? <Text style={cs.hint}>{t('planningOnly')}</Text> : null}
          {loaded && exam ? <Text style={cs.hint}>{t('privacy')}</Text> : null}
        </ScrollView>
      </SafeAreaView>
    </View>
  );
}
const ws = StyleSheet.create({
  split: { flex: 1, flexDirection: 'row', gap: 16, paddingHorizontal: 16 },
  mapCol: { flex: 1 },
  sideCol: { width: 440, flexGrow: 0 },
  colContent: { gap: 12, paddingBottom: 32 },
  liveRow: { flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' },
  avatar: { width: 30, height: 30, borderRadius: 15, backgroundColor: '#9db8ff', alignItems: 'center', justifyContent: 'center' },
  avatarText: { color: '#000000', fontWeight: '800', fontSize: 12 },
  openField: { minHeight: 44, marginTop: 8, borderRadius: 12, borderWidth: 1, borderColor: C.trackPrimary, alignItems: 'center', justifyContent: 'center' },
  openFieldText: { color: C.trackPrimary, fontWeight: '800' },
});
