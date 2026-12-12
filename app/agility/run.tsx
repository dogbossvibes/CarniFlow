import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Platform, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useKeepAwake } from 'expo-keep-awake';
import * as ImagePicker from 'expo-image-picker';
import * as Crypto from 'expo-crypto';
import { C } from '@/constants/colors';
import { useT } from '@/i18n';
import { useSession } from '@/hooks/useSession';
import { useDogs } from '@/hooks/useDogs';
import { haptic, tapHaptic } from '@/lib/haptics';
import { uploadVideo } from '@/services/mediaService';
import { hasCameraUsage } from '@/modules/anyvo-session-activity';
import { useAgilityT } from '@/features/agility/i18n';
import {
  FAULT_SPOTS, MAX_NOTE, RUN_MODES, addFault, bestRun, clampTimeMs, formatRunTime, newRun, removeFault,
  type AgilityRun, type FaultKind, type FaultSpot, type RunMode,
} from '@/features/agility/model';
import { putRun, removeRun, useActiveAgility } from '@/features/agility/activeSession';
import { FAULT_RED, REFUSAL_ORANGE, RunVideo, WEAVE_BLUE } from '@/features/agility/ui';

type Phase = 'ready' | 'running' | 'result';

// Lauf-Stoppuhr: Start/Stopp mit einem grossen Knopf, Fehler während des Laufs
// antippen (lange drücken nimmt einen zurück). Nach «Stopp» Fehlerorte, Notiz und
// Video ergänzen und speichern. Mit ?edit=<id> wird ein gespeicherter Lauf bearbeitet.
export default function AgilityRunScreen() {
  useKeepAwake();
  const t = useAgilityT();
  const { t: tc, locale } = useT();
  const router = useRouter();
  const params = useLocalSearchParams<{ mode?: string; edit?: string }>();
  const { session } = useSession();
  const uid = session?.user?.id ?? null;
  const { dogs } = useDogs();
  const { active, loaded } = useActiveAgility(uid);

  const editing = active?.runs.find(r => r.id === params.edit) ?? null;
  const editIndex = editing && active ? active.runs.findIndex(r => r.id === editing.id) : -1;
  const startMode: RunMode = RUN_MODES.includes(params.mode as RunMode) ? params.mode as RunMode : active?.mode ?? 'course';

  const [phase, setPhase] = useState<Phase>(params.edit ? 'result' : 'ready');
  const [run, setRun] = useState<AgilityRun>(() => newRun(Crypto.randomUUID(), startMode, new Date().toISOString()));
  const [startedAtMs, setStartedAtMs] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const alive = useRef(true);
  useEffect(() => () => { alive.current = false; }, []);

  // Bearbeiten: gespeicherten Lauf übernehmen, sobald er geladen ist.
  const editLoaded = useRef(false);
  useEffect(() => {
    if (editing && !editLoaded.current) { editLoaded.current = true; setRun(editing); }
  }, [editing]);

  useEffect(() => {
    if (phase !== 'running') return;
    const id = setInterval(() => setNow(Date.now()), 47);
    return () => clearInterval(id);
  }, [phase]);

  const runNo = editIndex >= 0 ? editIndex + 1 : (active?.runs.length ?? 0) + 1;
  const dogName = dogs.find(d => d.id === active?.dogId)?.name ?? '';
  const bestToday = useMemo(() => bestRun(active?.runs ?? []), [active]);
  const elapsedMs = phase === 'running' && startedAtMs != null ? Math.max(0, now - startedAtMs) : run.timeMs;

  const leave = () => (router.canGoBack() ? router.back() : router.replace('/agility' as never));

  // Ohne laufendes Training (z. B. nach dem Abschliessen) gibt es hier nichts zu tun.
  useEffect(() => {
    if (loaded && !active) leave();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- nur bei Zustandswechsel
  }, [loaded, active]);

  const start = () => {
    haptic.medium();
    const at = Date.now();
    setStartedAtMs(at);
    setNow(at);
    setRun(r => ({ ...r, startedAt: new Date(at).toISOString() }));
    setPhase('running');
  };
  const stop = () => {
    const ms = startedAtMs != null ? Date.now() - startedAtMs : 0;
    haptic.medium();
    setRun(r => ({ ...r, timeMs: clampTimeMs(ms) }));
    setPhase('result');
  };
  const count = (kind: FaultKind) => { tapHaptic(); setRun(r => addFault(r, kind)); };
  const uncount = (kind: FaultKind) => { haptic.light(); setRun(r => removeFault(r, kind)); };

  const cancel = () => {
    if (params.edit || phase === 'ready') { leave(); return; }
    Alert.alert(t('cancelRunTitle'), t('cancelRunBody'), [
      { text: t('keep'), style: 'cancel' },
      { text: t('cancelRun'), style: 'destructive', onPress: leave },
    ]);
  };

  const save = async () => {
    if (!uid || saving) return;
    setSaving(true);
    try {
      const ok = await putRun(uid, run);
      if (!ok) throw new Error('save');
      haptic.success();
      leave();
    } catch {
      haptic.error();
      Alert.alert(tc('common.error'), t('saveError'));
    } finally { if (alive.current) setSaving(false); }
  };

  const remove = () => {
    if (!uid || !editing) return;
    Alert.alert(t('deleteRunTitle'), t('deleteRunBody', { n: runNo }), [
      { text: t('keep'), style: 'cancel' },
      { text: t('delete'), style: 'destructive', onPress: () => { void removeRun(uid, editing.id).then(leave); } },
    ]);
  };

  const addVideo = async (source: 'camera' | 'library') => {
    if (uploading) return;
    try {
      if (source === 'camera') {
        const cam = await ImagePicker.requestCameraPermissionsAsync();
        if (cam.status !== 'granted') { Alert.alert(t('addVideo'), t('videoPermission')); return; }
      } else if (Platform.OS !== 'android') {
        const lib = await ImagePicker.requestMediaLibraryPermissionsAsync();
        if (lib.status !== 'granted') { Alert.alert(t('addVideo'), t('videoPermission')); return; }
      }
      const opts: ImagePicker.ImagePickerOptions = { mediaTypes: ['videos'], quality: 0.7, videoMaxDuration: 180 };
      const result = source === 'camera' ? await ImagePicker.launchCameraAsync(opts) : await ImagePicker.launchImageLibraryAsync(opts);
      if (result.canceled || !result.assets[0]) return;
      setUploading(true);
      const { url } = await uploadVideo(result.assets[0].uri);
      if (!alive.current) return;
      setRun(r => ({ ...r, videoUrl: url }));
      tapHaptic();
    } catch {
      if (alive.current) Alert.alert(t('addVideo'), t('videoFailed'));
    } finally { if (alive.current) setUploading(false); }
  };

  const chooseVideo = () => {
    const camera = hasCameraUsage();
    if (!camera) { void addVideo('library'); return; }
    Alert.alert(t('addVideo'), undefined, [
      { text: t('recordVideo'), onPress: () => { void addVideo('camera'); } },
      { text: t('pickVideo'), onPress: () => { void addVideo('library'); } },
      { text: tc('common.cancel'), style: 'cancel' },
    ]);
  };

  const setSpot = (markIndex: number, spot: FaultSpot) => {
    tapHaptic();
    setRun(r => ({ ...r, marks: r.marks.map((m, i) => (i === markIndex ? { ...m, spot: m.spot === spot ? null : spot } : m)) }));
  };

  if (!loaded || !active) {
    return <SafeAreaView style={s.safe}><ActivityIndicator style={{ marginTop: 80 }} color={C.accent} /></SafeAreaView>;
  }

  // ── Während des Laufs / bereit ────────────────────────────────────────────
  if (phase !== 'result') {
    const running = phase === 'running';
    return (
      <SafeAreaView style={s.safe} edges={['top', 'bottom']}>
        <View style={s.header}>
          <TouchableOpacity accessibilityRole="button" accessibilityLabel={running ? t('cancelRun') : tc('common.back')} onPress={cancel} style={s.iconBtn}>
            <Ionicons name={running ? 'close' : 'chevron-back'} size={22} color={C.white} />
          </TouchableOpacity>
          <View style={s.iconBtn} />
        </View>
        <ScrollView contentContainerStyle={s.content} scrollEnabled={!running}>
          <Text style={s.eyebrow}>{t('runEyebrow', { n: runNo })}</Text>
          <Text style={s.h1}>{dogName}</Text>
          <Text style={[s.modeTag]}>{t(`mode.${run.mode}`)}</Text>

          <View style={s.timeCard} accessible accessibilityLabel={`${t('runTime')} ${formatRunTime(elapsedMs, locale ?? 'de')} ${t('sec')}`}>
            <Text style={s.muted}>{running ? t('runTime') : t('ready')}</Text>
            <Text style={s.bigTime} testID="agility-time">{formatRunTime(elapsedMs, locale ?? 'de')}</Text>
            <Text style={s.mutedCenter}>{bestToday ? t('bestToday', { time: formatRunTime(bestToday.timeMs, locale ?? 'de') }) : running ? '' : t('readyHint')}</Text>
          </View>

          <View style={s.grid}>
            <CountBtn label={t('fault')} sub={t('faultSub')} value={run.faults} color={FAULT_RED} disabled={!running}
              onPress={() => count('fault')} onLongPress={() => uncount('fault')} />
            <CountBtn label={t('refusal')} sub={t('refusalSub')} value={run.refusals} color={REFUSAL_ORANGE} disabled={!running}
              onPress={() => count('refusal')} onLongPress={() => uncount('refusal')} />
            <CountBtn label={t('weave')} sub={t('weaveSub')} value={run.weaveFaults} color={WEAVE_BLUE} disabled={!running}
              onPress={() => count('weave')} onLongPress={() => uncount('weave')} />
            <TouchableOpacity accessibilityRole="switch" accessibilityState={{ checked: run.disqualified, disabled: !running }} disabled={!running}
              style={[s.btn, run.disqualified && { borderColor: FAULT_RED }, !running && s.btnDisabled]}
              onPress={() => { tapHaptic(); setRun(r => ({ ...r, disqualified: !r.disqualified })); }}>
              <Text style={s.btnLabel}>{t('dqTitle')}</Text>
              <Text style={[s.btnValue, { fontSize: 22, color: run.disqualified ? FAULT_RED : C.textMuted }]}>{run.disqualified ? t('yes') : t('no')}</Text>
              <Text style={s.btnSub}>{t('dqSub')}</Text>
            </TouchableOpacity>
          </View>

          {running ? (
            <TouchableOpacity accessibilityRole="button" testID="agility-stop" style={s.primary} onPress={stop}>
              <Ionicons name="stop" size={18} color={C.accentText} />
              <Text style={s.primaryTxt}>{t('stopSave')}</Text>
            </TouchableOpacity>
          ) : (
            <TouchableOpacity accessibilityRole="button" testID="agility-start" style={s.primary} onPress={start}>
              <Ionicons name="play" size={18} color={C.accentText} />
              <Text style={s.primaryTxt}>{t('start')}</Text>
            </TouchableOpacity>
          )}
          <Text style={s.mutedCenter}>{t('undoHint')}</Text>
        </ScrollView>
      </SafeAreaView>
    );
  }

  // ── Nach dem Lauf / Bearbeiten ────────────────────────────────────────────
  return (
    <SafeAreaView style={s.safe} edges={['top', 'bottom']}>
      <View style={s.header}>
        <TouchableOpacity accessibilityRole="button" accessibilityLabel={tc('common.back')} onPress={cancel} style={s.iconBtn}>
          <Ionicons name="chevron-back" size={22} color={C.white} />
        </TouchableOpacity>
        <Text style={s.title}>{params.edit ? t('editRun') : t('resultTitle', { n: runNo })}</Text>
        <View style={s.iconBtn} />
      </View>
      <ScrollView contentContainerStyle={s.content} automaticallyAdjustKeyboardInsets keyboardShouldPersistTaps="handled">
        <View style={s.timeCardSmall}>
          <Text style={s.muted}>{t('runTime')}</Text>
          <Text style={s.midTime}>{formatRunTime(run.timeMs, locale ?? 'de')} {t('sec')}</Text>
          <Text style={s.muted}>{t(`mode.${run.mode}`)}</Text>
        </View>

        <View style={s.grid}>
          <Stepper label={t('fault')} value={run.faults} color={FAULT_RED} onMinus={() => uncount('fault')} onPlus={() => count('fault')} />
          <Stepper label={t('refusal')} value={run.refusals} color={REFUSAL_ORANGE} onMinus={() => uncount('refusal')} onPlus={() => count('refusal')} />
          <Stepper label={t('weave')} value={run.weaveFaults} color={WEAVE_BLUE} onMinus={() => uncount('weave')} onPlus={() => count('weave')} />
          <TouchableOpacity accessibilityRole="switch" accessibilityState={{ checked: run.disqualified }}
            style={[s.btn, run.disqualified && { borderColor: FAULT_RED }]} onPress={() => { tapHaptic(); setRun(r => ({ ...r, disqualified: !r.disqualified })); }}>
            <Text style={s.btnLabel}>{t('dqTitle')}</Text>
            <Text style={[s.btnValue, { fontSize: 22, color: run.disqualified ? FAULT_RED : C.textMuted }]}>{run.disqualified ? t('yes') : t('no')}</Text>
          </TouchableOpacity>
        </View>

        {run.marks.some(m => m.kind !== 'weave') && (
          <View style={s.card}>
            <Text style={s.cardTitle}>{t('whereFault')}</Text>
            <Text style={[s.muted, { marginBottom: 8 }]}>{t('whereFaultHint')}</Text>
            {run.marks.map((m, i) => m.kind === 'weave' ? null : (
              <View key={i} style={{ marginTop: 8 }}>
                <Text style={s.markLabel}>{`${t(`kind.${m.kind}`)} ${run.marks.slice(0, i + 1).filter(x => x.kind === m.kind).length}`}</Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingVertical: 4 }}>
                  {FAULT_SPOTS.filter(sp => sp !== 'weave' || m.kind === 'refusal').map(sp => (
                    <TouchableOpacity key={sp} accessibilityRole="radio" accessibilityState={{ checked: m.spot === sp }}
                      style={[s.chip, m.spot === sp && s.chipOn]} onPress={() => setSpot(i, sp)}>
                      <Text style={[s.chipTxt, m.spot === sp && s.chipTxtOn]}>{t(`spot.${sp}`)}</Text>
                    </TouchableOpacity>
                  ))}
                </ScrollView>
              </View>
            ))}
          </View>
        )}

        <View style={s.card}>
          <Text style={s.cardTitle}>{t('note')}</Text>
          <TextInput value={run.note ?? ''} onChangeText={v => setRun(r => ({ ...r, note: v.slice(0, MAX_NOTE) || null }))}
            placeholder={t('notePlaceholder')} placeholderTextColor={C.textPlaceholder} multiline accessibilityLabel={t('note')}
            style={s.input} maxLength={MAX_NOTE} />
        </View>

        <View style={s.card}>
          {run.videoUrl ? (
            <>
              <RunVideo url={run.videoUrl} />
              <TouchableOpacity accessibilityRole="button" style={s.linkBtn} onPress={() => setRun(r => ({ ...r, videoUrl: null }))}>
                <Text style={[s.link, { color: C.textMuted }]}>{t('removeVideo')}</Text>
              </TouchableOpacity>
            </>
          ) : (
            <TouchableOpacity accessibilityRole="button" style={s.videoBtn} onPress={chooseVideo} disabled={uploading}>
              {uploading ? <><ActivityIndicator color={C.accent} /><Text style={s.secondaryTxt}>{t('videoUploading')}</Text></>
                : <><Ionicons name="videocam-outline" size={20} color={C.white} /><Text style={s.secondaryTxt}>{t('addVideo')}</Text></>}
            </TouchableOpacity>
          )}
        </View>

        <TouchableOpacity accessibilityRole="button" testID="agility-save-run" style={s.primary} onPress={save} disabled={saving || uploading}>
          {saving ? <ActivityIndicator color={C.accentText} /> : <Text style={s.primaryTxt}>{t('saveRun')}</Text>}
        </TouchableOpacity>
        {params.edit ? (
          <TouchableOpacity accessibilityRole="button" style={s.linkBtn} onPress={remove}>
            <Text style={[s.link, { color: FAULT_RED }]}>{t('deleteRun')}</Text>
          </TouchableOpacity>
        ) : (
          <TouchableOpacity accessibilityRole="button" style={s.linkBtn} onPress={cancel}>
            <Text style={[s.link, { color: C.textMuted }]}>{t('cancelRun')}</Text>
          </TouchableOpacity>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function CountBtn({ label, sub, value, color, disabled, onPress, onLongPress }: {
  label: string; sub: string; value: number; color: string; disabled: boolean; onPress: () => void; onLongPress: () => void;
}) {
  return (
    <TouchableOpacity accessibilityRole="button" accessibilityLabel={`${label}: ${value}`} accessibilityHint={sub}
      accessibilityState={{ disabled }} disabled={disabled} delayLongPress={450}
      style={[s.btn, disabled && s.btnDisabled]} onPress={onPress} onLongPress={onLongPress} activeOpacity={0.6}>
      <Text style={s.btnLabel}>{label}</Text>
      <Text style={[s.btnValue, { color }]}>{value}</Text>
      <Text style={s.btnSub}>{sub}</Text>
    </TouchableOpacity>
  );
}

function Stepper({ label, value, color, onMinus, onPlus }: { label: string; value: number; color: string; onMinus: () => void; onPlus: () => void }) {
  return (
    <View style={s.btn}>
      <Text style={s.btnLabel}>{label}</Text>
      <View style={s.stepRow}>
        <TouchableOpacity accessibilityRole="button" accessibilityLabel={`${label} −`} style={s.stepBtn} onPress={onMinus} disabled={value <= 0}>
          <Ionicons name="remove" size={20} color={value > 0 ? C.white : C.subtle} />
        </TouchableOpacity>
        <Text style={[s.btnValue, { color, minWidth: 36, textAlign: 'center' }]}>{value}</Text>
        <TouchableOpacity accessibilityRole="button" accessibilityLabel={`${label} +`} style={s.stepBtn} onPress={onPlus}>
          <Ionicons name="add" size={20} color={C.white} />
        </TouchableOpacity>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: C.bg },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 4 },
  title: { color: C.white, fontSize: 18, fontWeight: '800' },
  iconBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  content: { paddingHorizontal: 20, paddingBottom: 40 },
  eyebrow: { color: C.accent, fontSize: 12, fontWeight: '800', letterSpacing: 1.2, textTransform: 'uppercase' },
  h1: { color: C.white, fontSize: 24, fontWeight: '800', marginTop: 4 },
  modeTag: { color: C.accent, fontSize: 13, fontWeight: '700', marginTop: 6, marginBottom: 12 },
  timeCard: { backgroundColor: C.card, borderRadius: 18, borderWidth: 1, borderColor: C.border, paddingVertical: 18, paddingHorizontal: 16, alignItems: 'center' },
  timeCardSmall: { backgroundColor: C.card, borderRadius: 18, borderWidth: 1, borderColor: C.border, paddingVertical: 14, alignItems: 'center', marginBottom: 4 },
  bigTime: { color: C.white, fontSize: 76, fontWeight: '900', letterSpacing: -2, fontVariant: ['tabular-nums'] },
  midTime: { color: C.white, fontSize: 40, fontWeight: '900', fontVariant: ['tabular-nums'], marginVertical: 2 },
  muted: { color: C.textMuted, fontSize: 13 },
  mutedCenter: { color: C.textMuted, fontSize: 13, textAlign: 'center', marginTop: 10 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginVertical: 12 },
  btn: { width: '48%', flexGrow: 1, minHeight: 108, borderRadius: 18, backgroundColor: C.cardAlt, borderWidth: 1, borderColor: C.borderLight, alignItems: 'center', justifyContent: 'center', padding: 10 },
  btnDisabled: { opacity: 0.45 },
  btnLabel: { color: C.white, fontSize: 15, fontWeight: '700' },
  btnValue: { fontSize: 30, fontWeight: '800', marginTop: 2, fontVariant: ['tabular-nums'] },
  btnSub: { color: C.textMuted, fontSize: 12, fontWeight: '600', marginTop: 2 },
  stepRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 4 },
  stepBtn: { width: 44, height: 44, borderRadius: 12, backgroundColor: C.card, borderWidth: 1, borderColor: C.border, alignItems: 'center', justifyContent: 'center' },
  primary: { minHeight: 58, borderRadius: 999, backgroundColor: C.accent, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 8, marginTop: 8 },
  primaryTxt: { color: C.accentText, fontSize: 17, fontWeight: '800' },
  secondaryTxt: { color: C.white, fontSize: 15, fontWeight: '700' },
  card: { backgroundColor: C.card, borderRadius: 18, borderWidth: 1, borderColor: C.border, padding: 14, marginBottom: 12 },
  cardTitle: { color: C.white, fontSize: 16, fontWeight: '800', marginBottom: 2 },
  markLabel: { color: '#c9cdd3', fontSize: 13, fontWeight: '700' },
  chip: { minHeight: 40, justifyContent: 'center', paddingHorizontal: 14, borderRadius: 999, borderWidth: 1, borderColor: C.borderLight, backgroundColor: C.cardAlt },
  chipOn: { backgroundColor: C.accentDim, borderColor: C.accent },
  chipTxt: { color: '#d6d9de', fontSize: 14 },
  chipTxtOn: { color: C.accent, fontWeight: '700' },
  input: { color: C.white, fontSize: 15, minHeight: 64, marginTop: 8, padding: 10, borderRadius: 12, backgroundColor: C.input, borderWidth: 1, borderColor: C.border, textAlignVertical: 'top' },
  videoBtn: { minHeight: 50, borderRadius: 14, flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center' },
  linkBtn: { minHeight: 44, alignItems: 'center', justifyContent: 'center', marginTop: 4 },
  link: { color: C.accent, fontSize: 14, fontWeight: '700' },
});
