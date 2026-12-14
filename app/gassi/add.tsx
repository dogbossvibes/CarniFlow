import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { C } from '@/constants/colors';
import { useT } from '@/i18n';
import { formatDate } from '@/i18n/format';
import { useSession } from '@/hooks/useSession';
import { useDogs } from '@/hooks/useDogs';
import { DateField } from '@/components/ui/DateField';
import { syncNow } from '@/features/sync/services/syncEngine';
import { hapticTap } from '@/features/tracking/utils/haptics';
import * as Crypto from 'expo-crypto';
import { useGassiT, type GassiKey } from '@/features/gassi/i18n';
import {
  buildManualWalk, countMarks, formatMinutes, MANUAL_LIMITS, missingDogIds, parseKmInput, toggleDogSelection, weekStartMs, type ManualWalkError,
} from '@/features/gassi/model';
import { loadManualWalk, saveManualWalk } from '@/features/gassi/repository';
import { refreshGassiWeek } from '@/features/gassi/useGassiWeek';
import { KEYBOARD_AVOIDING_BEHAVIOR, STACK_SCREEN_EDGES } from '@/lib/safeAreaEdges';

// Spaziergang nachtragen (13.12.2026, Mockup gassi-modus/nachtragen/): Hunde, Tag, Start,
// Dauer, freiwillig Strecke, Pipi/Kot und Notiz. Ohne GPS und ohne Route, gekennzeichnet als
// «nachgetragen». Zählt fürs Wochenziel und die Ringe, nicht für die Gassi-km-Abzeichen.
// Mit ?id=… wird ein eigener Nachtrag bearbeitet (nie ein aufgezeichneter Spaziergang).

const ERR_KEY: Record<ManualWalkError, GassiKey> = {
  noDog: 'errNoDog', future: 'errFuture', tooOld: 'errTooOld', duration: 'errDuration', endFuture: 'errEndFuture', km: 'errKm',
};

const D = MANUAL_LIMITS.durationMin;

/** Startvorschlag: jetzt minus Standarddauer, auf 5 Minuten abgerundet. */
function defaultStart(nowMs: number): Date {
  const d = new Date(nowMs - D.start * 60_000);
  d.setSeconds(0, 0);
  d.setMinutes(d.getMinutes() - (d.getMinutes() % 5));
  return d;
}

function combine(day: Date, time: Date): number {
  return new Date(day.getFullYear(), day.getMonth(), day.getDate(), time.getHours(), time.getMinutes(), 0, 0).getTime();
}

export default function GassiAddScreen() {
  const t = useGassiT();
  const { locale } = useT();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const editId = typeof id === 'string' && id ? id : null;
  const { session } = useSession();
  const uid = session?.user?.id ?? null;
  const { dogs, loading: dogsLoading } = useDogs();
  const comma = locale !== 'en';
  const [now] = useState(() => Date.now());
  const [localId] = useState(() => editId ?? Crypto.randomUUID());   // = training_sessions.id (UUID), wie bei der Aufnahme

  const [dogIds, setDogIds] = useState<string[]>([]);
  const [savedDogIds, setSavedDogIds] = useState<string[]>([]);   // Hunde des geladenen Nachtrags (nur Bearbeiten)
  const [day, setDay] = useState<Date>(() => defaultStart(now));
  const [time, setTime] = useState<Date>(() => defaultStart(now));
  const [durationMin, setDurationMin] = useState<number>(D.start);
  const [kmText, setKmText] = useState('');
  const [pee, setPee] = useState(0);
  const [poo, setPoo] = useState(0);
  const [note, setNote] = useState('');
  const [loading, setLoading] = useState(!!editId);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const [tried, setTried] = useState(false);

  // Ohne Bearbeiten: mit dem ersten Hund vorwählen, sobald die Hunde da sind.
  const firstDog = dogs[0]?.id ?? null;
  const [prefilled, setPrefilled] = useState(false);
  if (!editId && !prefilled && firstDog) { setPrefilled(true); setDogIds([firstDog]); }

  // Nur einmal je Nachtrag laden (Text-, Router- und Kommawahl über eine Ref, damit nichts doppelt lädt).
  const env = useRef({ t, router, comma });
  useEffect(() => { env.current = { t, router, comma }; });
  useEffect(() => {
    if (!editId || !uid) return;
    let alive = true;
    const { t, router, comma } = env.current;
    void loadManualWalk(editId, uid).then(w => {
      if (!alive) return;
      if (!w) { Alert.alert(t('notEditable')); router.back(); return; }
      const start = new Date(w.startedAt);
      const m = countMarks(w.data.marks);
      setDogIds(w.data.dogIds);
      setSavedDogIds(w.data.dogIds);
      setDay(start);
      setTime(start);
      setDurationMin(Math.min(D.max, Math.max(D.min, Math.round(w.data.durationS / 60))));
      setKmText(w.data.distanceM > 0 ? String(Math.round(w.data.distanceM / 10) / 100).replace('.', comma ? ',' : '.') : '');
      setPee(m.pee);
      setPoo(m.poo);
      setNote(w.data.note ?? '');
      setLoading(false);
    }).catch(() => { if (alive) { Alert.alert(t('notEditable')); router.back(); } });
    return () => { alive = false; };
  }, [editId, uid]);

  const startMs = combine(day, time);
  const km = parseKmInput(kmText);
  const built = useMemo(
    () => buildManualWalk({ dogIds, startMs, durationMin, km, pee, poo, note }, now),
    [dogIds, startMs, durationMin, km, pee, poo, note, now],
  );
  const error = built.ok ? null : built.error;
  // Hund und Zukunft sofort zeigen, die übrigen Fehler erst nach dem ersten Speichern-Versuch.
  const showError = error && (tried || error === 'future' || error === 'endFuture' || error === 'km') ? t(ERR_KEY[error]) : null;

  const toggleDog = (dogId: string) => {
    hapticTap();
    const next = toggleDogSelection(dogIds, dogId);
    if (next.full) { Alert.alert(t('pickMax')); return; }
    setDogIds(next.ids);
  };

  // Hunde aus dem gespeicherten Nachtrag, die nicht mehr in der Hundeliste sind: als eigene
  // Chips zeigen (sichtbar, abwählbar). Erst wenn die Hundeliste geladen ist, sonst gälten alle als fehlend.
  const goneDogIds = useMemo(
    () => (dogsLoading ? [] : missingDogIds(savedDogIds, dogs.map(d => d.id))),
    [dogsLoading, savedDogIds, dogs],
  );

  const names = dogIds.map(x => dogs.find(d => d.id === x)?.name).filter(Boolean).join(', ');
  const ws = weekStartMs(startMs);
  const we = new Date(ws + 6 * 86_400_000 + 3_600_000);
  const dm: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short' };
  const range = `${formatDate(new Date(ws), dm, locale)} – ${formatDate(we, dm, locale)}`;

  const save = async () => {
    setTried(true);
    // Sperre über eine Ref: `saving` aus dem State ist beim zweiten Tipp im selben Moment noch
    // false, dann würde zweimal gespeichert und zweimal zurückgesprungen.
    if (!uid || savingRef.current) return;
    if (!built.ok) return;
    savingRef.current = true;
    setSaving(true);
    try {
      await saveManualWalk({ localId, userId: uid, title: t('manualTitle'), startedAt: built.startedAt, endedAt: built.endedAt, data: built.data, edit: !!editId });
      void syncNow().catch(() => {});
      await refreshGassiWeek(uid, true).catch(() => null);
      router.back();   // Sperre bleibt zu: der Bildschirm wird verlassen
    } catch (e) {
      savingRef.current = false;
      setSaving(false);
      // Auf einem anderen Gerät gelöscht: Nochmals versuchen hilft nicht, also eigener Text.
      Alert.alert(t(e instanceof Error && e.message === 'GASSI_DELETED_ELSEWHERE' ? 'deletedElsewhere' : 'saveFailed'));
    }
  };

  const minDay = new Date(now - (MANUAL_LIMITS.maxAgeDays - 1) * 86_400_000);
  const maxDay = new Date(now);

  return (
    <SafeAreaView style={s.safe} edges={STACK_SCREEN_EDGES}>
      <View style={s.top}>
        <TouchableOpacity onPress={() => router.back()} accessibilityRole="button" accessibilityLabel={t('back')} style={s.iconBtn}>
          <Ionicons name="chevron-back" size={24} color={C.white} />
        </TouchableOpacity>
        <Text style={s.title} accessibilityRole="header" numberOfLines={1}>{editId ? t('editManualTitle') : t('addTitle')}</Text>
        <View style={s.iconBtn} />
      </View>
      {loading ? <View style={s.center}><ActivityIndicator color={C.accent} /></View> : (
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={KEYBOARD_AVOIDING_BEHAVIOR}>
          <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
            <View style={s.card}>
              <Text style={s.lbl}>{t('whoLabel')}</Text>
              <View style={s.chips}>
                {dogs.map(d => {
                  const on = dogIds.includes(d.id);
                  return (
                    <TouchableOpacity key={d.id} onPress={() => toggleDog(d.id)} style={[s.dogChip, on && s.dogChipOn]}
                      accessibilityRole="checkbox" accessibilityState={{ checked: on }} accessibilityLabel={d.name}>
                      <Ionicons name={on ? 'checkbox' : 'square-outline'} size={20} color={on ? C.accent : C.textMuted} />
                      <Text style={[s.dogText, on && { color: C.white }]} numberOfLines={1}>{d.name}</Text>
                    </TouchableOpacity>
                  );
                })}
                {goneDogIds.map(goneId => {
                  const on = dogIds.includes(goneId);
                  return (
                    <TouchableOpacity key={goneId} onPress={() => toggleDog(goneId)} style={[s.dogChip, on && s.dogChipOn]}
                      accessibilityRole="checkbox" accessibilityState={{ checked: on }} accessibilityLabel={t('dogGone')} accessibilityHint={t('dogGoneHint')}>
                      <Ionicons name={on ? 'checkbox' : 'square-outline'} size={20} color={on ? C.accent : C.textMuted} />
                      <Text style={[s.dogText, s.dogGoneText, on && { color: C.white }]} numberOfLines={1}>{t('dogGone')}</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
              {goneDogIds.length ? <Text style={s.goneHint}>{t('dogGoneHint')}</Text> : null}
            </View>

            <View style={s.card}>
              <Text style={s.lbl}>{t('whenLabel')}</Text>
              <DateField value={day} onChange={setDay} quick="past" maximumDate={maxDay} minimumDate={minDay} style={{ marginTop: 8 }} />
              <View style={s.row2}>
                <View style={{ flex: 1 }}>
                  <Text style={s.small}>{t('startLabel')}</Text>
                  <DateField mode="time" value={time} onChange={setTime} />
                </View>
                <View style={{ flex: 1.2 }}>
                  <Text style={s.small}>{t('durationLabel')}</Text>
                  <View style={s.stepper}>
                    <TouchableOpacity style={s.stepBtn} disabled={durationMin <= D.min} onPress={() => { hapticTap(); setDurationMin(v => Math.max(D.min, v - D.step)); }}
                      accessibilityRole="button" accessibilityLabel={t('minus5')}>
                      <Ionicons name="remove" size={20} color={durationMin <= D.min ? C.textMuted : C.white} />
                    </TouchableOpacity>
                    <Text style={s.stepVal} accessibilityLiveRegion="polite">{formatMinutes(durationMin)}</Text>
                    <TouchableOpacity style={s.stepBtn} disabled={durationMin >= D.max} onPress={() => { hapticTap(); setDurationMin(v => Math.min(D.max, v + D.step)); }}
                      accessibilityRole="button" accessibilityLabel={t('plus5')}>
                      <Ionicons name="add" size={20} color={durationMin >= D.max ? C.textMuted : C.white} />
                    </TouchableOpacity>
                  </View>
                </View>
              </View>
            </View>

            <View style={s.card}>
              <Text style={s.lbl}>{t('optionalLabel')}</Text>
              <View style={s.optRow}>
                <Text style={s.optLabel}>{t('distanceLabel')}</Text>
                <View style={s.kmBox}>
                  <TextInput style={s.kmInput} value={kmText} onChangeText={v => setKmText(v.slice(0, 6))} keyboardType="decimal-pad"
                    placeholder={t('distancePlaceholder')} placeholderTextColor="#6f7f7b" accessibilityLabel={`${t('distanceLabel')} (km)`} />
                  <Text style={s.unit}>km</Text>
                </View>
              </View>
              <Counter label={`💧 ${t('pee')}`} value={pee} onChange={setPee} lessLabel={`${t('pee')} ${t('less')}`} moreLabel={`${t('pee')} ${t('more')}`} />
              <Counter label={`💩 ${t('poo')}`} value={poo} onChange={setPoo} lessLabel={`${t('poo')} ${t('less')}`} moreLabel={`${t('poo')} ${t('more')}`} />
              <TextInput style={s.note} value={note} onChangeText={setNote} maxLength={500} multiline
                placeholder={t('note')} placeholderTextColor="#6f7f7b" accessibilityLabel={t('note')} />
            </View>

            {showError ? <Text style={s.err} accessibilityRole="alert">{showError}</Text> : null}
            <TouchableOpacity style={[s.saveBtn, (saving || !built.ok) && { opacity: 0.55 }]} onPress={() => { void save(); }} disabled={saving}
              accessibilityRole="button" accessibilityState={{ disabled: saving || !built.ok }}>
              {saving ? <ActivityIndicator color={C.accentText} /> : <Text style={s.saveText}>{t('save')}</Text>}
            </TouchableOpacity>
            {names ? <Text style={s.mutedC}>{t('countsFor', { names, range })}</Text> : null}
            <Text style={s.mutedC}>{t('manualNoBadge')}</Text>
          </ScrollView>
        </KeyboardAvoidingView>
      )}
    </SafeAreaView>
  );
}

function Counter({ label, value, onChange, lessLabel, moreLabel }: {
  label: string; value: number; onChange: (n: number) => void; lessLabel: string; moreLabel: string;
}) {
  const max = MANUAL_LIMITS.marks.max;
  return (
    <View style={s.optRow}>
      <Text style={s.optLabel}>{label}</Text>
      <View style={s.counter}>
        <TouchableOpacity style={s.cBtn} disabled={value <= 0} onPress={() => { hapticTap(); onChange(Math.max(0, value - 1)); }}
          accessibilityRole="button" accessibilityLabel={lessLabel}>
          <Ionicons name="remove" size={18} color={value <= 0 ? C.textMuted : C.white} />
        </TouchableOpacity>
        <Text style={s.cVal}>{value}</Text>
        <TouchableOpacity style={s.cBtn} disabled={value >= max} onPress={() => { hapticTap(); onChange(Math.min(max, value + 1)); }}
          accessibilityRole="button" accessibilityLabel={moreLabel}>
          <Ionicons name="add" size={18} color={value >= max ? C.textMuted : C.white} />
        </TouchableOpacity>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: C.bg },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 8 },
  title: { color: C.white, fontSize: 18, fontWeight: '800', flexShrink: 1 },
  iconBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  content: { padding: 20, paddingBottom: 48, gap: 12 },
  card: { backgroundColor: C.card, borderRadius: 18, padding: 16, borderWidth: 1, borderColor: C.border },
  lbl: { color: C.textMuted, fontSize: 11, fontWeight: '800', letterSpacing: 1.2, textTransform: 'uppercase' },
  small: { color: C.textMuted, fontSize: 12, fontWeight: '700', marginBottom: 6 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10 },
  dogChip: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44, paddingHorizontal: 12, borderRadius: 12, borderWidth: 1, borderColor: C.border, maxWidth: '100%' },
  dogChipOn: { borderColor: C.accent, backgroundColor: 'rgba(0,255,204,0.06)' },
  dogText: { color: C.textMuted, fontSize: 15, fontWeight: '700', flexShrink: 1 },
  dogGoneText: { fontStyle: 'italic' },
  goneHint: { color: C.textMuted, fontSize: 12.5, lineHeight: 17, marginTop: 10 },
  row2: { flexDirection: 'row', gap: 12, marginTop: 12 },
  stepper: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 48, borderRadius: 12, backgroundColor: 'rgba(255,255,255,0.05)', paddingHorizontal: 4 },
  stepBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  stepVal: { color: C.white, fontSize: 16, fontWeight: '800', fontVariant: ['tabular-nums'] },
  optRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 52, gap: 10 },
  optLabel: { color: C.white, fontSize: 15, fontWeight: '600', flexShrink: 1 },
  kmBox: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  kmInput: { width: 104, minHeight: 44, borderRadius: 12, backgroundColor: 'rgba(255,255,255,0.05)', color: C.white, fontSize: 16, paddingHorizontal: 12, textAlign: 'right' },
  unit: { color: C.textMuted, fontSize: 14, fontWeight: '700' },
  counter: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  cBtn: { width: 44, height: 44, borderRadius: 22, backgroundColor: 'rgba(255,255,255,0.06)', alignItems: 'center', justifyContent: 'center' },
  cVal: { color: C.white, fontSize: 16, fontWeight: '800', minWidth: 28, textAlign: 'center', fontVariant: ['tabular-nums'] },
  note: { marginTop: 8, minHeight: 64, borderRadius: 12, backgroundColor: 'rgba(255,255,255,0.05)', color: C.white, fontSize: 15, padding: 12, textAlignVertical: 'top' },
  err: { color: C.warning, fontSize: 13.5, lineHeight: 19, textAlign: 'center' },
  saveBtn: { minHeight: 54, borderRadius: 27, backgroundColor: C.accent, alignItems: 'center', justifyContent: 'center' },
  saveText: { color: C.accentText, fontSize: 17, fontWeight: '800' },
  mutedC: { color: C.textMuted, fontSize: 12.5, lineHeight: 17, textAlign: 'center' },
});
