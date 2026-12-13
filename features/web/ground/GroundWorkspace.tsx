import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View, type PressableStateCallbackType, type ViewStyle } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { C } from '@/constants/colors';
import i18n from '@/i18n/config';
import type { ExamGround, GeoPoint, GroundBarrier, GroundField } from '@/features/tracking-exchange/groups/groundService';
import { useGroupServices } from '@/features/training-groups/groupHub';
import { GroundMap, type GroundMapApi } from '@/features/training-groups/exams/GroundMap';
import { areaM2 } from '@/features/training-groups/exams/groundLogic';
import { groundSteps, perimeterM, type Step } from '@/features/training-groups/exams/groundEdit';
import { formatExamDate } from '@/features/training-groups/exams/format';
import { defaultTileSource, type TileSource } from '../leaflet';
import { MIN_QUERY, searchPlaces, type Place } from '../geocode';
import { useAddressSearchT } from '@/features/address-search/i18n';
import { useWebT, type WebKey } from '../webI18n';

// Arbeitsfläche Fährtengelände im Browser (Mockup web-planer/mockup-faehrtengelaende-modern.png):
// Karte über die ganze Höhe mit Suche, Werkzeugleiste, Ebenen, Zoom und Statuszeile; rechts die
// fünf Schritte und die bestehende Planung. Gespeichert wird weiterhin nur mit «Speichern».

export type WorkMode = 'select' | 'outline' | 'barrier' | 'access';
type MapProps = Pick<React.ComponentProps<typeof GroundMap>, 'outline' | 'fields' | 'selected' | 'onSelect' | 'barriers' | 'pending' | 'access' | 'onAdd' | 'onMove'>;
export type RecentGround = { examId: string; title: string; examDate: string; outline: GeoPoint[]; terrain: ExamGround['terrain']; fieldCount: number };

type Props = {
  examId: string; groupId: string; title: string; subtitle: string; editable: boolean;
  mode: WorkMode; onMode: (m: WorkMode) => void;
  outline: GeoPoint[]; fields: GroundField[]; barriers: GroundBarrier[]; access: GeoPoint | null; pendingCount: number; starts: number;
  dirty: boolean; busy: boolean; onSave: () => void;
  canUndo: boolean; canRedo: boolean; onUndo: () => void; onRedo: () => void; onClear: () => void; onFinishBarrier: () => void;
  activePoint: number | null; onPointSelect?: (i: number | null) => void;
  onRemovePoint?: (i: number) => void; onInsertPoint?: (after: number, p: GeoPoint) => void;
  onAdopt: (g: RecentGround) => void;
  mapProps: MapProps; top: ReactNode; side: ReactNode;
};

const hover = (base: ViewStyle, on: ViewStyle | null = null) => (st: PressableStateCallbackType) =>
  [base, on ?? ((st as PressableStateCallbackType & { hovered?: boolean }).hovered ? s.hovered : null)];
type IconName = React.ComponentProps<typeof Ionicons>['name'];
const TOOLS: { mode: WorkMode; icon: IconName; label: WebKey; key: string }[] = [
  { mode: 'select', icon: 'navigate-outline', label: 'gtSelect', key: 'v' },
  { mode: 'outline', icon: 'shapes-outline', label: 'gtOutline', key: 'f' },
  { mode: 'barrier', icon: 'remove-outline', label: 'gtBarrier', key: 's' },
  { mode: 'access', icon: 'location-outline', label: 'gtAccess', key: 'z' },
];
const LAYERS: { src: TileSource; label: WebKey }[] = [
  { src: 'chImage', label: 'gLayerImage' }, { src: 'chMap', label: 'gLayerMap' }, { src: 'deMap', label: 'gLayerDe' },
];
const fmt = (n: number, digits = 0) => n.toLocaleString(i18n.language || 'de', { minimumFractionDigits: digits, maximumFractionDigits: digits });
const typing = (el: EventTarget | null) => {
  const tag = (el as HTMLElement | null)?.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || (el as HTMLElement | null)?.isContentEditable === true;
};

/** Frühere Gelände derselben Gruppe (nur lesen), damit ein Platz nicht jedes Mal neu umrandet werden muss. */
function useRecentGrounds(groupId: string, examId: string, enabled: boolean): RecentGround[] {
  const services = useGroupServices();
  const [list, setList] = useState<RecentGround[]>([]);
  useEffect(() => {
    const { exams, grounds } = services;
    if (!enabled || !exams || !grounds || !groupId) return;
    let alive = true;
    (async () => {
      try {
        const r = await exams.list(groupId);
        const others = r.exams.filter(e => e.examId !== examId && e.status !== 'cancelled')
          .sort((a, b) => b.examDate.localeCompare(a.examDate)).slice(0, 4);
        const found = await Promise.all(others.map(async e => {
          const g = await grounds.get(e.examId).catch(() => null);
          const outline = g?.ground?.outline ?? [];
          return outline.length >= 3 ? { examId: e.examId, title: e.title, examDate: e.examDate, outline, terrain: g!.ground!.terrain, fieldCount: g!.ground!.fields.length } : null;
        }));
        if (alive) setList(found.filter((x): x is RecentGround => !!x));
      } catch { /* ohne Vorschläge weiter */ }
    })();
    return () => { alive = false; };
  }, [services, groupId, examId, enabled]);
  return list;
}

export function GroundWorkspace(p: Props) {
  const w = useWebT();
  const ta = useAddressSearchT();
  const api = useRef<GroundMapApi | null>(null);
  const onReady = useCallback((a: GroundMapApi) => { api.current = a; }, []);
  const [layer, setLayer] = useState<TileSource>(() => defaultTileSource(p.outline[0] ?? p.fields[0]?.polygon[0] ?? null));
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [places, setPlaces] = useState<Place[]>([]);
  const [searching, setSearching] = useState(false);
  const [searched, setSearched] = useState<'none' | 'ch' | 'full'>('none');
  const [osmUsed, setOsmUsed] = useState(false);
  const searchRef = useRef<{ focus: () => void } | null>(null);
  const empty = p.outline.length === 0;
  const recent = useRecentGrounds(p.groupId, p.examId, p.editable);
  const steps = useMemo(() => groundSteps({ outline: p.outline, fields: p.fields, barriers: p.barriers, access: p.access }, p.starts),
    [p.outline, p.fields, p.barriers, p.access, p.starts]);

  // Beim Tippen nur swisstopo (erlaubt), kurz verzögert; Enter sucht zusätzlich ausserhalb der Schweiz.
  const run = useCallback(async (q: string, full: boolean, signal?: AbortSignal) => {
    setSearching(true);
    const res = await searchPlaces(q, { full, lang: i18n.language || 'de', signal });
    if (signal?.aborted) return;
    setPlaces(res); setSearching(false); setSearched(full ? 'full' : 'ch');
    if (full) setOsmUsed(res.some(x => x.source === 'osm'));
  }, []);
  useEffect(() => {
    if (query.trim().length < MIN_QUERY) return;
    const ctrl = new AbortController();
    const timer = setTimeout(() => { void run(query, false, ctrl.signal); }, 300);
    return () => { clearTimeout(timer); ctrl.abort(); };
  }, [query, run]);

  const go = (pt: GeoPoint, zoom = 17) => {
    api.current?.flyTo(pt, zoom);
    if (defaultTileSource(pt) !== defaultTileSource(null) && layer !== 'deMap') setLayer('deMap');
    else if (defaultTileSource(pt) === 'chImage' && layer === 'deMap') setLayer('chImage');
  };
  const pick = (pl: Place) => { go({ lat: pl.lat, lng: pl.lng }); setOpen(false); setQuery(pl.label); if (p.editable && empty) p.onMode('outline'); };
  const pickRecent = (r: RecentGround) => { setOpen(false); go(r.outline[0], 17); };
  const myPlace = async () => { setOpen(false); const ok = await api.current?.locate(); if (ok && p.editable && empty) p.onMode('outline'); };

  // Tastatur: ⌘Z / ⇧⌘Z, Löschtaste, Esc, ⌘K und Buchstaben für die Werkzeuge.
  const keys = useRef(p);
  useEffect(() => { keys.current = p; });
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined' || typeof window.addEventListener !== 'function') return;
    const onKey = (e: KeyboardEvent) => {
      const q = keys.current;
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === 'k') { e.preventDefault(); setOpen(true); searchRef.current?.focus(); return; }
      if (typing(e.target)) { if (e.key === 'Escape') { setOpen(false); (e.target as HTMLElement).blur?.(); } return; }
      if (!q.editable) return;
      if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); if (e.shiftKey) q.onRedo(); else q.onUndo(); return; }
      if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); q.onRedo(); return; }
      if ((e.key === 'Backspace' || e.key === 'Delete') && q.activePoint !== null && q.onRemovePoint) { e.preventDefault(); q.onRemovePoint(q.activePoint); return; }
      if (e.key === 'Escape') {
        if (q.activePoint !== null) q.onPointSelect?.(null);
        else if (q.mode === 'barrier' && q.pendingCount) q.onFinishBarrier();
        else if (q.mode !== 'select') q.onMode('select');
        return;
      }
      if (mod || e.altKey) return;
      const tool = TOOLS.find(t => t.key === e.key.toLowerCase());
      if (tool) q.onMode(tool.mode);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const ha = p.outline.length >= 3 ? areaM2(p.outline) / 10_000 : 0;
  const hint = !p.editable ? null : w(p.mode === 'select' ? 'gHintSelect' : p.mode === 'barrier' ? 'gHintBarrier' : p.mode === 'access' ? 'gHintAccess' : 'gHintOutline');
  const drawing = p.editable && ((p.mode === 'outline' && p.outline.length > 0) || (p.mode === 'barrier' && p.pendingCount > 0));
  const status = p.dirty ? 'unsaved' : empty ? 'nothing' : 'saved';

  const overlay = (
    <>
      <View style={[s.glass, s.search]}>
        <View style={s.searchRow}>
          <Ionicons name="search" size={18} color={open ? C.trackPrimary : C.muted} />
          <TextInput ref={searchRef as never} style={s.searchInput} value={query} placeholder={w('gsSearch')} placeholderTextColor={C.muted}
            onChangeText={v => {
              setQuery(v); setOpen(true);
              if (v.trim().length < MIN_QUERY) { setPlaces([]); setSearched('none'); setOsmUsed(false); }
            }} onFocus={() => setOpen(true)} accessibilityLabel={w('gsSearch')}
            onSubmitEditing={() => { void run(query, true); }} returnKeyType="search" testID="ground-search" />
          <Text style={s.kbd}>⌘ K</Text>
        </View>
        {open ? (
          <View style={s.results}>
            {places.length ? <Text style={s.resLabel}>{w('gsSuggest')}</Text> : null}
            {places.map(pl => (
              <Pressable key={pl.id} accessibilityRole="button" style={hover(s.res)} onPress={() => pick(pl)} testID={`ground-place-${pl.id}`}>
                <Ionicons name="location" size={16} color={C.trackPrimary} />
                <View style={s.flex}><Text style={s.resText} numberOfLines={1}>{pl.label}</Text>{pl.detail ? <Text style={s.resSub} numberOfLines={1}>{pl.detail}</Text> : null}</View>
              </Pressable>
            ))}
            {searching ? <Text style={s.resHint}>{w('gsSearching')}</Text> : null}
            {!searching && searched !== 'none' && !places.length ? <Text style={s.resHint}>{w('gsNoHit')}</Text> : null}
            {!searching && searched === 'ch' && places.length ? <Text style={s.resHint}>{w('gsSearchMore')}</Text> : null}
            {recent.length ? <Text style={s.resLabel}>{w('gsRecent')}</Text> : null}
            {recent.map(r => (
              <Pressable key={r.examId} accessibilityRole="button" style={hover(s.res)} onPress={() => pickRecent(r)}>
                <View style={s.square} />
                <View style={s.flex}><Text style={s.resText} numberOfLines={1}>{r.title}</Text><Text style={s.resSub}>{`${formatExamDate(r.examDate)} · ${w('gsFieldsDone', { n: r.fieldCount })}`}</Text></View>
              </Pressable>
            ))}
            <Pressable accessibilityRole="button" style={hover(s.res)} onPress={() => { void myPlace(); }}>
              <Ionicons name="locate" size={16} color={C.white} />
              <View style={s.flex}><Text style={s.resText}>{w('gsMyPlace')}</Text><Text style={s.resSub}>{w('gsMyPlaceSub')}</Text></View>
            </Pressable>
            {osmUsed ? <Text style={s.resHint}>{w('gsOsm')}</Text> : null}
            {places.some(x => x.source === 'geoapify') ? <Text style={s.resHint}>{ta('srcGeoapify')}</Text> : null}
          </View>
        ) : null}
      </View>

      {p.editable ? (
        <View style={[s.glass, s.tools]} accessibilityRole="toolbar">
          {TOOLS.map(tl => {
            const on = p.mode === tl.mode;
            return (
              <Pressable key={tl.mode} accessibilityRole="button" accessibilityLabel={w(tl.label)} accessibilityState={{ selected: on }}
                style={hover(s.tool, on ? s.toolOn : null)} onPress={() => p.onMode(tl.mode)} testID={`ground-tool-${tl.mode}`}>
                <Ionicons name={tl.icon} size={21} color={on ? '#002B22' : C.white} />
                {on ? <Text style={s.tip}>{w(tl.label)}</Text> : null}
              </Pressable>
            );
          })}
          <View style={s.sep} />
          <Pressable accessibilityRole="button" accessibilityLabel={w('gtUndo')} disabled={!p.canUndo} style={hover(s.tool)} onPress={p.onUndo} testID="ground-tool-undo">
            <Ionicons name="arrow-undo-outline" size={21} color={p.canUndo ? C.white : C.muted} />
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel={w('gtRedo')} disabled={!p.canRedo} style={hover(s.tool)} onPress={p.onRedo} testID="ground-tool-redo">
            <Ionicons name="arrow-redo-outline" size={21} color={p.canRedo ? C.white : C.muted} />
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel={w('gtClear')} disabled={empty && !p.fields.length} style={hover(s.tool)} onPress={p.onClear} testID="ground-tool-clear">
            <Ionicons name="trash-outline" size={21} color={empty && !p.fields.length ? C.muted : C.white} />
          </Pressable>
        </View>
      ) : null}

      <View style={[s.glass, s.layers]}>
        {LAYERS.map(l => (
          <Pressable key={l.src} accessibilityRole="button" accessibilityState={{ selected: layer === l.src }} style={[s.layer, layer === l.src ? s.layerOn : null]} onPress={() => setLayer(l.src)}>
            <Text style={[s.layerText, layer === l.src ? { color: C.white } : null]}>{w(l.label)}</Text>
          </Pressable>
        ))}
      </View>

      <View style={[s.glass, s.zoom]}>
        <Pressable accessibilityRole="button" accessibilityLabel={w('gZoomIn')} style={hover(s.zoomBtn)} onPress={() => api.current?.zoomIn()}><Ionicons name="add" size={20} color={C.white} /></Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel={w('gZoomOut')} style={hover(s.zoomBtn)} onPress={() => api.current?.zoomOut()}><Ionicons name="remove" size={20} color={C.white} /></Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel={w('gLocate')} style={hover(s.zoomBtn)} onPress={() => { void myPlace(); }}><Ionicons name="locate" size={18} color={C.white} /></Pressable>
        {!empty ? <Pressable accessibilityRole="button" accessibilityLabel={w('gFit')} style={hover(s.zoomBtn)} onPress={() => api.current?.fit()}><Ionicons name="scan-outline" size={18} color={C.white} /></Pressable> : null}
      </View>

      {empty && p.editable && !open ? (
        <View style={[s.glass, s.empty]} testID="ground-empty">
          <Text style={s.emptyTitle}>{w('gEmptyTitle')}</Text>
          <Text style={s.emptyBody}>{w('gEmptyBody')}</Text>
          <View style={s.emptyRow}>
            <Pressable accessibilityRole="button" style={hover(s.btnGhost)} onPress={() => { void myPlace(); }}><Text style={s.btnGhostText}>{w('gsMyPlace')}</Text></Pressable>
            {recent[0] ? (
              <Pressable accessibilityRole="button" style={s.btn} onPress={() => { p.onAdopt(recent[0]); go(recent[0].outline[0]); }} testID="ground-adopt">
                <Text style={s.btnText}>{w('gAdopt')}</Text>
              </Pressable>
            ) : null}
          </View>
          {recent[0] ? <Text style={[s.emptyBody, { marginTop: 8, fontSize: 12 }]}>{w('gAdoptSub', { title: recent[0].title, n: recent[0].fieldCount })}</Text> : null}
        </View>
      ) : null}

      {!empty || hint ? (
        <View style={[s.glass, s.status]} testID="ground-status">
          {p.outline.length >= 3 ? <Text style={s.statusText}>{`${w('gArea')} `}<Text style={s.statusStrong}>{`${fmt(ha, 2)} ha`}</Text></Text> : null}
          {p.outline.length ? <Text style={s.statusText}>{`${p.outline.length} ${w('gCorners')}`}</Text> : null}
          {p.outline.length >= 2 ? <Text style={s.statusText}>{`${w('gPerimeter')} ${fmt(perimeterM(p.outline))} m`}</Text> : null}
          {hint ? <Text style={s.statusHint}>{hint}</Text> : null}
          {drawing ? (
            <Pressable accessibilityRole="button" style={s.doneBtn} onPress={() => (p.mode === 'barrier' ? p.onFinishBarrier() : p.onMode('select'))} testID="ground-done">
              <Text style={s.btnText}>{w('gDone')}</Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}
    </>
  );

  const stepText = (st: Step) => {
    switch (st.key) {
      case 'outline': return st.state === 'done' ? w('gsOutlineDone', { ha: fmt(st.ha ?? 0, 2), n: st.n ?? 0 }) : w('gsOutlineSub');
      case 'terrain': return st.state === 'done' ? w('gsTerrainDone', { n: st.n ?? 0 }) : st.state === 'optional' ? w('gsTerrainOpt') : w('gsTerrainSub');
      case 'fields': return st.state === 'done' ? ((st.of ?? 0) > (st.n ?? 0) ? w('gsFieldsMore', { n: st.n ?? 0, of: st.of ?? 0 }) : w('gsFieldsDone', { n: st.n ?? 0 })) : w('gsFieldsSub');
      case 'sketch': return (st.of ?? 0) > 0 ? w('gsSketchDone', { n: st.n ?? 0, of: st.of ?? 0 }) : w('gsSketchSub');
      default: return (st.of ?? 0) > 0 ? w('gsAssignDone', { n: st.n ?? 0, of: st.of ?? 0 }) : w('gsAssignSub');
    }
  };
  const stepTitle: Record<Step['key'], WebKey> = { outline: 'gsOutline', terrain: 'gsTerrain', fields: 'gsFields', sketch: 'gsSketch', assign: 'gsAssign' };
  const stepMode: Partial<Record<Step['key'], WorkMode>> = { outline: 'outline', terrain: 'barrier' };

  return (
    <View style={s.root}>
      <View style={s.bar}>
        <View style={s.flex}>
          <Text style={s.title} numberOfLines={1}>{p.title}</Text>
          <Text style={s.sub} numberOfLines={1}>{p.subtitle}</Text>
        </View>
        {p.top}
        {p.editable ? (
          <>
            <View style={s.saved}><View style={[s.dot, { backgroundColor: status === 'unsaved' ? C.warning : status === 'saved' ? C.trackPrimary : C.muted }]} />
              <Text style={[s.savedText, status === 'unsaved' ? { color: C.warning } : null]}>{w(status === 'unsaved' ? 'gUnsaved' : status === 'saved' ? 'gSaved' : 'gNothing')}</Text></View>
            <Pressable accessibilityRole="button" disabled={!p.canUndo} style={hover(s.btnGhost)} onPress={p.onUndo} testID="ground-undo">
              <Text style={[s.btnGhostText, !p.canUndo ? { color: C.muted } : null]}>{`↶ ${w('gUndoBtn')}`}</Text>
            </Pressable>
            <Pressable accessibilityRole="button" disabled={!p.dirty || p.busy} style={[s.btn, !p.dirty || p.busy ? s.btnOff : null]} onPress={p.onSave} testID="ground-save">
              <Text style={s.btnText}>{w('gSave')}</Text>
            </Pressable>
          </>
        ) : null}
      </View>
      <View style={s.body}>
        <View style={s.mapCol}>
          <GroundMap {...p.mapProps} fill overlay={overlay} drawCursor={p.editable && p.mode !== 'select'} baseLayer={layer} onReady={onReady}
            activePoint={p.activePoint} onPointSelect={p.onPointSelect} onRemove={p.onRemovePoint} onInsert={p.onInsertPoint} />
        </View>
        <ScrollView style={s.side} contentContainerStyle={s.sideContent} keyboardShouldPersistTaps="handled">
          {p.editable ? (
            <>
              <Text style={s.h}>{w('gHowTo')}</Text>
              {steps.map((st, i) => {
                const m = stepMode[st.key];
                return (
                  <Pressable key={st.key} accessibilityRole={m ? 'button' : undefined} disabled={!m} onPress={() => { if (m) p.onMode(m); }}
                    style={[s.step, st.state === 'current' ? s.stepCur : null]} testID={`ground-step-${st.key}`}>
                    <View style={[s.num, st.state === 'done' ? s.numDone : st.state === 'current' ? s.numCur : null]}>
                      {st.state === 'done' ? <Ionicons name="checkmark" size={15} color="#002B22" /> : <Text style={[s.numText, st.state === 'current' ? { color: C.trackPrimary } : null]}>{String(i + 1)}</Text>}
                    </View>
                    <View style={s.flex}><Text style={s.stepTitle}>{w(stepTitle[st.key])}</Text><Text style={s.stepSub}>{stepText(st)}</Text></View>
                  </Pressable>
                );
              })}
            </>
          ) : null}
          {p.side}
          {p.editable ? (
            <View style={s.card}>
              <Text style={s.h}>{w('gKeys')}</Text>
              {([['⌘ Z', 'gKeyUndo'], ['⇧ ⌘ Z', 'gKeyRedo'], ['⌫', 'gKeyDelete'], ['Esc', 'gKeyEsc'], ['⌘ K', 'gKeySearch']] as const).map(([k, l]) => (
                <View key={k} style={s.keyRow}><Text style={s.kbd}>{k}</Text><Text style={s.keyText}>{w(l)}</Text></View>
              ))}
            </View>
          ) : null}
        </ScrollView>
      </View>
    </View>
  );
}

const GLASS = 'rgba(14,18,20,0.82)';
const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.bg },
  flex: { flex: 1, minWidth: 0 },
  bar: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 20, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: C.border },
  title: { color: C.white, fontSize: 17, fontWeight: '800' },
  sub: { color: C.muted, fontSize: 13, marginTop: 2 },
  saved: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  savedText: { color: C.muted, fontSize: 13 },
  btn: { paddingVertical: 9, paddingHorizontal: 16, borderRadius: 10, backgroundColor: C.trackPrimary, alignItems: 'center', justifyContent: 'center' },
  btnOff: { opacity: 0.45 },
  btnText: { color: '#002B22', fontWeight: '800', fontSize: 13 },
  btnGhost: { paddingVertical: 9, paddingHorizontal: 14, borderRadius: 10, backgroundColor: C.card, borderWidth: 1, borderColor: C.border },
  btnGhostText: { color: C.white, fontWeight: '700', fontSize: 13 },
  hovered: { backgroundColor: 'rgba(255,255,255,0.08)' },
  body: { flex: 1, flexDirection: 'row', minHeight: 0 },
  mapCol: { flex: 1, minWidth: 0 },
  side: { width: 400, flexGrow: 0, borderLeftWidth: 1, borderLeftColor: C.border },
  sideContent: { padding: 16, gap: 12, paddingBottom: 40 },
  h: { color: C.muted, fontSize: 11, fontWeight: '700', letterSpacing: 0.8, marginBottom: 2 },
  step: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderRadius: 12, backgroundColor: C.card, borderWidth: 1, borderColor: C.border },
  stepCur: { borderColor: C.trackPrimary, backgroundColor: 'rgba(0,255,204,0.06)' },
  num: { width: 26, height: 26, borderRadius: 13, backgroundColor: C.cardAlt, alignItems: 'center', justifyContent: 'center' },
  numDone: { backgroundColor: C.trackPrimary },
  numCur: { backgroundColor: 'rgba(0,255,204,0.15)', borderWidth: 1, borderColor: C.trackPrimary },
  numText: { color: C.muted, fontWeight: '800', fontSize: 12 },
  stepTitle: { color: C.white, fontSize: 14, fontWeight: '600' },
  stepSub: { color: C.muted, fontSize: 12, marginTop: 2 },
  card: { backgroundColor: C.card, borderRadius: 12, borderWidth: 1, borderColor: C.border, padding: 14, gap: 6 },
  keyRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  keyText: { color: C.muted, fontSize: 12 },
  kbd: { color: C.muted, fontSize: 11, borderWidth: 1, borderColor: C.border, borderRadius: 5, paddingHorizontal: 6, paddingVertical: 1, minWidth: 44, textAlign: 'center' },
  glass: { position: 'absolute', backgroundColor: GLASS, borderRadius: 14, borderWidth: 1, borderColor: 'rgba(255,255,255,0.09)', zIndex: 10,
    // @ts-expect-error nur im Browser: Milchglas
    backdropFilter: 'blur(14px)' },
  search: { top: 16, left: 16, width: 420, zIndex: 15 },
  searchRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingVertical: 10 },
  searchInput: { flex: 1, color: C.white, fontSize: 14, paddingVertical: 2,
    // @ts-expect-error nur im Browser: kein Fokusrahmen im Glasfeld
    outlineStyle: 'none' },
  results: { borderTopWidth: 1, borderTopColor: 'rgba(255,255,255,0.08)', padding: 6 },
  resLabel: { color: C.muted, fontSize: 10, letterSpacing: 1, paddingHorizontal: 10, paddingTop: 8, paddingBottom: 4 },
  res: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8, paddingHorizontal: 10, borderRadius: 9 },
  resText: { color: C.white, fontSize: 13 },
  resSub: { color: C.muted, fontSize: 12, marginTop: 1 },
  resHint: { color: C.muted, fontSize: 12, paddingHorizontal: 10, paddingVertical: 6 },
  square: { width: 14, height: 14, borderRadius: 3, backgroundColor: 'rgba(0,255,204,0.35)', borderWidth: 1, borderColor: C.trackPrimary },
  tools: { top: 84, left: 16, padding: 6, gap: 4 },
  tool: { width: 44, height: 44, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  toolOn: { backgroundColor: C.trackPrimary },
  tip: { position: 'absolute', left: 54, backgroundColor: '#000', color: C.white, fontSize: 12, paddingHorizontal: 8, paddingVertical: 5, borderRadius: 7,
    // @ts-expect-error nur im Browser
    whiteSpace: 'nowrap' },
  sep: { height: 1, backgroundColor: 'rgba(255,255,255,0.1)', marginHorizontal: 6, marginVertical: 2 },
  layers: { top: 16, right: 16, flexDirection: 'row', padding: 4, gap: 4 },
  layer: { paddingVertical: 7, paddingHorizontal: 10, borderRadius: 9 },
  layerOn: { backgroundColor: 'rgba(255,255,255,0.14)' },
  layerText: { color: C.muted, fontSize: 12, fontWeight: '600' },
  zoom: { right: 16, bottom: 72, padding: 4 },
  zoomBtn: { width: 38, height: 38, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
  empty: { left: '50%', top: '55%', width: 440, marginLeft: -220, padding: 22, alignItems: 'center' },
  emptyTitle: { color: C.white, fontSize: 18, fontWeight: '800', marginBottom: 8, textAlign: 'center' },
  emptyBody: { color: '#A9B5BA', fontSize: 13, lineHeight: 19, textAlign: 'center' },
  emptyRow: { flexDirection: 'row', gap: 8, marginTop: 16 },
  status: { bottom: 16, left: 16, right: 76, flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 16, paddingVertical: 9, paddingHorizontal: 16, alignSelf: 'center' },
  statusText: { color: C.white, fontSize: 13 },
  statusStrong: { color: C.trackPrimary, fontWeight: '800' },
  statusHint: { color: C.muted, fontSize: 12, flex: 1, minWidth: 160 },
  doneBtn: { paddingVertical: 6, paddingHorizontal: 14, borderRadius: 9, backgroundColor: C.trackPrimary },
});
