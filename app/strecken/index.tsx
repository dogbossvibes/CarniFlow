import { HelpButton } from '@/components/help/HelpButton';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Alert, KeyboardAvoidingView, ScrollView, StyleSheet, Switch, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, usePreventRemove, useRouter } from 'expo-router';
import * as Crypto from 'expo-crypto';
import { C } from '@/constants/colors';
import { useT } from '@/i18n';
import { useSession } from '@/hooks/useSession';
import { useCapabilities } from '@/hooks/useCapabilities';
import { NEWBIE_ROUTE_PLANS_PER_MONTH } from '@/features/subscription/plans';
import { hapticSuccess, hapticTap } from '@/features/tracking/utils/haptics';
import { formatKm, formatPace } from '@/features/zughund/ui';
import { closingM, editRoute, estimateMin, routeLengthM, RoutePlanError, WALK_KMH, type RouteEdit, type RouteEditAction, type RoutePlan, type RouteShape } from '@/features/route-plans/model';
import { newRoutePlansThisMonth, removeRoutePlan, saveRoutePlan, setPickedRoutePlan } from '@/features/route-plans/storage';
import { RouteDrawMap } from '@/features/route-plans/RouteDrawMap';
import { RoutePlanRow, useRoutePlans } from '@/features/route-plans/RoutePlanPicker';
import { useOwnPace } from '@/features/route-plans/usePace';
import { useRoutePlansT } from '@/features/route-plans/i18n';
import { KEYBOARD_AVOIDING_BEHAVIOR } from '@/lib/safeAreaEdges';

// «Strecken»: geplante Strecken ansehen, neu zeichnen, bearbeiten, löschen.
// Parameter: new=1 öffnet direkt eine neue Strecke; edit=<id> öffnet direkt eine bestehende
// zum Bearbeiten; pick=<zughund|gassi> gibt die getippte bzw. gespeicherte Strecke an den
// Start-Bildschirm zurück; ctx=gassi schätzt die Zeit zu Fuss. Direkt geöffnet (new/edit)
// führen Speichern, Löschen und Zurück wieder zum aufrufenden Bildschirm.

interface Draft { id: string; name: string; shape: RouteShape; edit: RouteEdit; isNew: boolean }
const emptyEdit = (points: RoutePlan['points'] = []): RouteEdit => ({ points: [...points], undo: [], selected: null });
const newDraft = (): Draft => ({ id: Crypto.randomUUID(), name: '', shape: 'line', edit: emptyEdit(), isNew: true });

export default function RoutePlansScreen() {
  const t = useRoutePlansT();
  const { locale } = useT();
  const comma = locale !== 'en';
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ new?: string; edit?: string; pick?: string; ctx?: string }>();
  const { session } = useSession();
  const uid = session?.user?.id ?? null;
  const [refresh, setRefresh] = useState(0);
  const { plans, loaded } = useRoutePlans(uid, refresh);
  const pick = params.pick === 'zughund' || params.pick === 'gassi' ? params.pick : null;
  const walking = params.ctx === 'gassi' || pick === 'gassi';
  const own = useOwnPace(uid, !walking);
  const pace = walking ? null : own;
  const paceSec = pace?.paceSecPerKm ?? null;

  const [draft, setDraft] = useState<Draft | null>(() => (params.new === '1' ? newDraft() : null));
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [allowLeave, setAllowLeave] = useState(false);
  const [sheetH, setSheetH] = useState(330);
  // Direkt geöffnet (new=1 oder edit=<id>): Zurück/Speichern verlassen den Bildschirm.
  const [direct, setDirect] = useState(params.new === '1');
  const [editHandled, setEditHandled] = useState(!params.edit);

  // Newbie: höchstens NEWBIE_ROUTE_PLANS_PER_MONTH neue Strecken pro Monat (Entscheid 2026-12-15).
  // Bestehende Strecken bleiben wählbar und bearbeitbar. Solange das Abo noch lädt: kein Limit
  // anzeigen; das Speichern prüft trotzdem (saveRoutePlan, monthlyNewLimit).
  const { isPro, loading: capLoading } = useCapabilities();
  const monthlyNewLimit = !capLoading && !isPro ? NEWBIE_ROUTE_PLANS_PER_MONTH : undefined;
  const [usedThisMonth, setUsedThisMonth] = useState<number | null>(null);
  useEffect(() => {
    let alive = true;
    void newRoutePlansThisMonth(uid).then(n => { if (alive) setUsedThisMonth(n); }).catch(() => { if (alive) setUsedThisMonth(0); });
    return () => { alive = false; };
  }, [uid, refresh]);
  const newLeft = monthlyNewLimit != null && usedThisMonth != null ? Math.max(0, monthlyNewLimit - usedThisMonth) : null;
  // leaveOnClose: der Bildschirm wurde nur für eine neue Strecke geöffnet (new=1) und wird
  // danach verlassen; «Active ansehen» ersetzt ihn dann durch die Abo-Seite.
  const showMonthLimit = useCallback((leaveOnClose = false) => {
    Alert.alert(t('monthLimitTitle'), t('monthLimitBody', { max: NEWBIE_ROUTE_PLANS_PER_MONTH }), [
      { text: t('cancel'), style: 'cancel', onPress: leaveOnClose ? () => { setAllowLeave(true); setTimeout(() => router.back(), 0); } : undefined },
      { text: t('seeActive'), onPress: () => { if (leaveOnClose) { setAllowLeave(true); router.replace('/premium' as never); } else router.push('/premium' as never); } },
    ], { cancelable: !leaveOnClose });
  }, [t, router]);

  const openNew = useCallback(() => {
    if (newLeft === 0) { showMonthLimit(); return; }
    setDraft(newDraft()); setDirty(false);
  }, [newLeft, showMonthLimit]);

  const openPlan = useCallback((p: RoutePlan) => { setDraft({ id: p.id, name: p.name, shape: p.shape, edit: emptyEdit(p.points), isNew: false }); setDirty(false); }, []);
  // edit=<id>: sobald die Liste geladen ist, diese Strecke einmal öffnen (Zustand während des
  // Renderns angleichen, ohne Effekt). Gibt es sie nicht mehr (z. B. inzwischen gelöscht),
  // bleibt die Liste sichtbar.
  if (!editHandled && loaded) {
    setEditHandled(true);
    const p = plans.find(x => x.id === params.edit);
    if (p) { openPlan(p); setDirect(true); }
  }
  // Direkt mit new=1 geöffnet, aber kein Kontingent mehr: Hinweis zeigen, bevor gezeichnet wird.
  const blockedNew = direct && !!draft?.isNew && !dirty && newLeft === 0;
  useEffect(() => {
    if (!blockedNew) return;
    showMonthLimit(true);
  }, [blockedNew, showMonthLimit]);
  const dispatch = useCallback((a: RouteEditAction) => {
    if (a.type !== 'select') hapticTap();
    setDraft(d => (d ? { ...d, edit: editRoute(d.edit, a) } : d));
    if (a.type !== 'select') setDirty(true);
  }, []);

  // Direkt geöffnet (new=1 / edit=<id>): Zurück verlässt den Bildschirm; sonst zurück zur Liste.
  const leaveEditor = useCallback(() => {
    if (direct) { setAllowLeave(true); setTimeout(() => router.back(), 0); return; }
    setDraft(null); setDirty(false);
  }, [direct, router]);
  const close = () => {
    if (!dirty) { leaveEditor(); return; }
    Alert.alert(t('unsaved'), t('discardQuestion'), [
      { text: t('cancel'), style: 'cancel' },
      { text: t('discard'), style: 'destructive', onPress: leaveEditor },
    ]);
  };
  usePreventRemove(!!draft && dirty && !allowLeave, useCallback(() => { close(); // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dirty, draft]));

  const save = async () => {
    if (!draft || !uid || busy) return;
    setBusy(true);
    try {
      const saved = await saveRoutePlan(uid, { id: draft.id, name: draft.name, shape: draft.shape, points: draft.edit.points, updatedAt: 0 }, Date.now(), { monthlyNewLimit });
      hapticSuccess();
      // Neue oder direkt geöffnete Strecke an den Start-Bildschirm zurückgeben (bleibt gewählt).
      if (pick && (draft.isNew || direct)) setPickedRoutePlan(pick, saved.id, true);
      setDirty(false);
      setRefresh(n => n + 1);
      if (direct) { setAllowLeave(true); setTimeout(() => router.back(), 0); } else { setDraft(null); }
    } catch (e) {
      const code = e instanceof RoutePlanError ? e.message : 'STORAGE';
      if (code === 'MONTH_LIMIT') { showMonthLimit(); return; }
      Alert.alert(code === 'NAME' ? t('errName') : code === 'SHORT' || code === 'POINTS' ? t('errShort') : code === 'LIMIT' ? t('errLimit') : t('errStorage'));
    } finally { setBusy(false); }
  };
  const remove = () => {
    if (!draft || !uid) return;
    Alert.alert(t('delete'), t('deleteQuestion', { name: draft.name }), [
      { text: t('cancel'), style: 'cancel' },
      { text: t('delete'), style: 'destructive', onPress: () => { void removeRoutePlan(uid, draft.id).then(() => { setDirty(false); setRefresh(n => n + 1); if (direct) { setAllowLeave(true); setTimeout(() => router.back(), 0); } else setDraft(null); }).catch(() => Alert.alert(t('errStorage'))); } },
    ]);
  };

  const lengthM = useMemo(() => (draft ? routeLengthM(draft.edit.points, draft.shape) : 0), [draft]);

  // ── Zeichnen ──────────────────────────────────────────────────────────────
  if (draft) {
    const pts = draft.edit.points;
    const est = paceSec ? estimateMin(lengthM, paceSec) : estimateMin(lengthM, 3600 / WALK_KMH);
    const setShape = (shape: RouteShape) => { setDraft(d => (d ? { ...d, shape } : d)); setDirty(true); };
    return (
      <View style={st.liveRoot} testID="route-editor">
        <StatusBar style="light" />
        <RouteDrawMap points={pts} shape={draft.shape} selected={draft.edit.selected} dispatch={dispatch} t={t}
          topInset={insets.top + 120} bottomInset={sheetH} />
        <View style={[st.topCard, { top: insets.top + 8 }]}>
          <TouchableOpacity accessibilityRole="button" accessibilityLabel={t('back')} onPress={close} style={st.backBtn} hitSlop={8}>
            <Ionicons name="chevron-back" size={22} color="#fff" />
          </TouchableOpacity>
          <View style={{ flex: 1 }}>
            <Text style={st.lbl} numberOfLines={1}>{t('planned')}</Text>
            <View style={st.heroRow}>
              <Text style={st.hero} testID="route-length" accessibilityLabel={`${t('planned')} ${formatKm(lengthM, comma)} km`}>
                {formatKm(lengthM, comma)}<Text style={st.heroUnit}> km</Text>
              </Text>
              {lengthM > 0 && (
                <View style={{ alignItems: 'flex-end', flex: 1, paddingBottom: 4 }}>
                  <Text style={st.estMain} numberOfLines={1}>{t('estimateMin', { min: est })}</Text>
                  <Text style={st.estSub} numberOfLines={2}>{paceSec && pace ? t('estimateOwnSub', { pace: formatPace(paceSec), n: pace.runs }) : t('estimateWalkSub')}</Text>
                </View>
              )}
            </View>
          </View>
        </View>
        <KeyboardAvoidingView behavior={KEYBOARD_AVOIDING_BEHAVIOR} style={st.sheetWrap} pointerEvents="box-none">
          <View style={[st.sheet, { paddingBottom: insets.bottom + 14 }]} onLayout={e => setSheetH(e.nativeEvent.layout.height)}>
            {pts.length < 2 ? <Text style={st.intro}>{t('intro')}</Text> : null}
            {!draft.isNew ? (
              <View style={st.linked} testID="route-linked-edit">
                <Ionicons name="link" size={14} color="#9fb3ad" style={{ marginTop: 1 }} />
                <Text style={st.linkedText}>{t('linkedEdit')}</Text>
              </View>
            ) : null}
            <View style={st.btnRow}>
              <SmallBtn icon="arrow-undo" label={t('undo')} disabled={!draft.edit.undo.length} onPress={() => dispatch({ type: 'undo' })} />
              <SmallBtn icon="close" label={t('removePoint')} disabled={!pts.length} onPress={() => dispatch({ type: 'remove' })} testID="route-remove-point" />
            </View>
            <View style={st.toggleRow}>
              <Text style={st.toggleLabel}>{`↻ ${t('loop')} `}<Text style={st.muted}>{pts.length >= 2 ? t('loopExtra', { km: formatKm(closingM(pts), comma) }) : ''}</Text></Text>
              <Switch testID="route-loop" value={draft.shape === 'loop'} onValueChange={v => setShape(v ? 'loop' : 'line')} accessibilityLabel={t('loop')} />
            </View>
            <View style={st.toggleRow}>
              <Text style={st.toggleLabel}>{`⇄ ${t('outBack')} `}<Text style={st.muted}>{t('outBackExtra')}</Text></Text>
              <Switch testID="route-outback" value={draft.shape === 'outBack'} onValueChange={v => setShape(v ? 'outBack' : 'line')} accessibilityLabel={t('outBack')} />
            </View>
            <TextInput testID="route-name" style={st.input} value={draft.name} placeholder={t('namePlaceholder')} placeholderTextColor={C.textPlaceholder}
              accessibilityLabel={t('name')} maxLength={60} returnKeyType="done"
              onChangeText={v => { setDraft(d => (d ? { ...d, name: v } : d)); setDirty(true); }} />
            <TouchableOpacity testID="route-save" accessibilityRole="button" disabled={busy} onPress={() => { void save(); }} style={[st.primary, busy && { opacity: 0.6 }]}>
              {busy ? <ActivityIndicator color={C.accentText} /> : <Text style={st.primaryText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>{t(direct && pick === 'gassi' ? 'saveBackGassi' : direct && pick ? 'saveBack' : 'save')}</Text>}
            </TouchableOpacity>
            {!draft.isNew && (
              <TouchableOpacity accessibilityRole="button" onPress={remove} style={st.deleteBtn}><Text style={st.deleteText}>{t('delete')}</Text></TouchableOpacity>
            )}
            <Text style={st.foot}>{pts.length >= 200 ? t('maxPoints') : t('footnote')}</Text>
          </View>
        </KeyboardAvoidingView>
      </View>
    );
  }

  // Direkt zum Bearbeiten geöffnet: Liste nicht kurz aufblitzen lassen, solange sie lädt.
  if (!editHandled) return <View style={st.safe} testID="route-edit-loading" />;

  // ── Liste ─────────────────────────────────────────────────────────────────
  return (
    <SafeAreaView style={st.safe} edges={['top', 'bottom']}>
      <View style={st.header}>
        <TouchableOpacity accessibilityRole="button" accessibilityLabel={t('back')} onPress={() => router.back()} style={st.iconBtn}>
          <Ionicons name="chevron-back" size={22} color={C.white} />
        </TouchableOpacity>
        <View style={{ flex: 1, alignItems: 'center' }}>
          <Text style={st.title}>{t('title')}</Text>
          <Text style={st.sub}>{t('listSub')}</Text>
        </View>
        <View style={st.iconBtn}><HelpButton topicId="route_plans" autoShow tint={C.white} /></View>
      </View>
      <ScrollView contentContainerStyle={st.content}>
        <TouchableOpacity testID="route-new" accessibilityRole="button" style={st.primary} onPress={openNew}>
          <Ionicons name="add" size={20} color={C.accentText} />
          <Text style={st.primaryText}>{t('newRoute')}</Text>
        </TouchableOpacity>
        {newLeft != null ? <Text style={st.quota} testID="route-newbie-left">{t('newbieLeft', { n: newLeft, max: NEWBIE_ROUTE_PLANS_PER_MONTH })}</Text> : null}
        {!loaded ? <ActivityIndicator color={C.accent} style={{ marginTop: 24 }} /> : null}
        {loaded && !plans.length ? <Text style={st.empty}>{t('empty')}</Text> : null}
        <View style={{ gap: 8, marginTop: 16 }}>
          {plans.map(p => (
            <RoutePlanRow key={p.id} plan={p} active={false} t={t} comma={comma} paceSecPerKm={paceSec}
              onPress={() => { if (pick) { setPickedRoutePlan(pick, p.id); router.back(); } else openPlan(p); }}
              onEdit={pick ? () => openPlan(p) : undefined} testID={`route-row-${p.id}`} />
          ))}
        </View>
        {loaded && plans.length > 0 ? <Text style={st.foot}>{t('footnote')}</Text> : null}
      </ScrollView>
    </SafeAreaView>
  );
}

function SmallBtn({ icon, label, onPress, disabled, testID }: { icon: keyof typeof Ionicons.glyphMap; label: string; onPress: () => void; disabled?: boolean; testID?: string }) {
  return (
    <TouchableOpacity testID={testID} accessibilityRole="button" accessibilityState={{ disabled: !!disabled }} disabled={disabled} onPress={onPress}
      style={[st.smallBtn, disabled && { opacity: 0.4 }]}>
      <Ionicons name={icon} size={16} color="#fff" />
      <Text style={st.smallBtnText} numberOfLines={1}>{label}</Text>
    </TouchableOpacity>
  );
}

const st = StyleSheet.create({
  safe: { flex: 1, backgroundColor: C.bg },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingVertical: 6 },
  iconBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  title: { color: C.white, fontSize: 17, fontWeight: '800' },
  sub: { color: C.textMuted, fontSize: 12, textAlign: 'center' },
  content: { paddingHorizontal: 18, paddingBottom: 60, paddingTop: 8 },
  empty: { color: C.textMuted, fontSize: 14, lineHeight: 20, marginTop: 20, textAlign: 'center' },
  liveRoot: { flex: 1, backgroundColor: '#0b1214' },
  topCard: { position: 'absolute', left: 12, right: 12, flexDirection: 'row', alignItems: 'center', gap: 8, padding: 12, borderRadius: 22, backgroundColor: 'rgba(12,16,17,0.84)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.16)' },
  backBtn: { width: 36, height: 44, alignItems: 'center', justifyContent: 'center' },
  lbl: { color: '#93a5a0', fontSize: 10.5, fontWeight: '800', letterSpacing: 1.3, textTransform: 'uppercase' },
  heroRow: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', gap: 10 },
  hero: { flexShrink: 0, color: '#fff', fontSize: 36, fontWeight: '800', fontVariant: ['tabular-nums'] },
  heroUnit: { color: '#a9bbb6', fontSize: 15, fontWeight: '700' },
  estMain: { color: '#fff', fontSize: 18, fontWeight: '800' },
  estSub: { color: '#8fa29d', fontSize: 11.5, marginTop: 2, textAlign: 'right' },
  sheetWrap: { position: 'absolute', left: 0, right: 0, bottom: 0 },
  sheet: { borderTopLeftRadius: 28, borderTopRightRadius: 28, backgroundColor: 'rgba(14,18,19,0.95)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.14)', paddingHorizontal: 18, paddingTop: 14 },
  intro: { color: '#cfe0db', fontSize: 13, lineHeight: 18, marginBottom: 10 },
  linked: { flexDirection: 'row', gap: 6, alignItems: 'flex-start', marginBottom: 10 },
  linkedText: { flex: 1, color: '#9fb3ad', fontSize: 12, lineHeight: 17 },
  btnRow: { flexDirection: 'row', gap: 8, marginBottom: 4 },
  smallBtn: { flex: 1, minHeight: 44, borderRadius: 999, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, backgroundColor: 'rgba(255,255,255,0.09)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.14)', paddingHorizontal: 10 },
  smallBtnText: { color: '#fff', fontSize: 13, fontWeight: '700', flexShrink: 1 },
  toggleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 48, borderBottomWidth: 1, borderBottomColor: 'rgba(255,255,255,0.07)' },
  toggleLabel: { color: '#fff', fontSize: 15, fontWeight: '600', flex: 1 },
  muted: { color: '#8fa29d', fontWeight: '500' },
  input: { minHeight: 46, borderRadius: 12, borderWidth: 1, borderColor: C.border, backgroundColor: C.input, color: C.white, paddingHorizontal: 12, marginTop: 12, fontSize: 15 },
  primary: { minHeight: 54, borderRadius: 16, backgroundColor: C.accent, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 8, marginTop: 12 },
  primaryText: { color: C.accentText, fontSize: 16, fontWeight: '900' },
  deleteBtn: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  deleteText: { color: '#ff7b7b', fontSize: 14, fontWeight: '700' },
  foot: { color: '#7f928d', fontSize: 11.5, textAlign: 'center', marginTop: 8 },
  quota: { color: C.muted, fontSize: 12.5, textAlign: 'center', marginTop: 10 },
});
