import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { Redirect, useIsFocused, useRouter } from 'expo-router';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { C } from '@/constants/colors';
import { AnimatedPressable } from '@/components/ui/AnimatedPressable';
import { DogIcon } from '@/components/ui/DogIcon';
import { disciplineColor } from '@/constants/disciplines';
import { useActiveTraining, updateExercise, removeExercise, pauseUnit, resumeUnit, elapsedMs, setGoalMinutes, resetUnit, retryActiveTrainingLoad } from '@/stores/activeTraining';
import { tapHaptic, haptic } from '@/lib/haptics';
import { useSession } from '@/hooks/useSession';
import { useT, type TranslationKey } from '@/i18n';
import { useVoiceSession } from '@/features/voice/hooks/useVoiceSession';
import { trainingVoiceStep } from '@/features/voice/services/runVoiceBridge';
import type { FieldVoiceEffect } from '@/features/voice/services/fieldVoiceController';
import { speakVoiceFeedback } from '@/features/voice/services/voiceFeedback';
import { speechLanguage } from '@/features/tracking/hooks/useTrackVoiceGuidance';
import { VoiceControlCard, VoiceEndConfirm, VoiceListeningPill, VoiceMicButton } from '@/features/voice/components/FieldVoiceUi';
import { bottomPaddingAboveSystemBar } from '@/lib/safeAreaEdges';

function formatTime(sec: number): string {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}

function Stars({ value, onChange }: { value: number | null; onChange: (n: number) => void }) {
  return (
    <View style={s.starsRow}>
      {[1, 2, 3, 4, 5].map(n => (
        <TouchableOpacity key={n} onPress={() => { tapHaptic(); onChange(n); }} hitSlop={6}>
          <Ionicons
            name={value != null && n <= value ? 'star' : 'star-outline'}
            size={18}
            color={value != null && n <= value ? C.star : C.subtle}
          />
        </TouchableOpacity>
      ))}
    </View>
  );
}

export default function LiveScreen() {
  const router = useRouter();
  const { t, locale } = useT();
  // Der Zurück-Knopf liegt absolut: ohne Inset rutscht er unter die Statusleiste
  // und lässt sich dort nicht antippen.
  const insets = useSafeAreaInsets();
  const active = useActiveTraining();
  const { session } = useSession();
  const owner = session?.user.id;

  // eslint-disable-next-line react-hooks/purity -- vorbestehend seit Production 2f7a1e7f; Logik bewusst unverändert
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  const elapsed = Math.floor(elapsedMs(active, now) / 1000);
  const running = !active.paused;

  // ── Sprachsteuerung im Training (14.12.2026, Spec claude/SPRACHSTEUERUNG_SPEC.md, Etappe E2) ──
  // Freihändig: einmal einschalten (pro Gerät gemerkt), dann hört ANYVO zu, solange dieses Training
  // offen und im Vordergrund ist. «Pause»/«Weiter» rufen dieselben Funktionen wie die Taste
  // (pauseUnit/resumeUnit), «Training beenden» öffnet nur die Rückfrage, erst «Ja» beendet (wie die Taste).
  // Erkannter Text wird nicht gespeichert.
  const focused = useIsFocused();
  const liveRef = useRef({ paused: active.paused, owner, elapsed });
  useEffect(() => { liveRef.current = { paused: active.paused, owner, elapsed }; });
  // Gleiche Wirkung wie die Taste «Training beenden» (beenden unten), mit der aktuellen Dauer.
  const finishFromVoice = useCallback(() => {
    haptic.medium();
    router.push({ pathname: '/unit/summary', params: { duration: String(liveRef.current.elapsed) } });
  }, [router]);
  const setAskingEndRef = useRef<(v: boolean) => void>(() => undefined);
  const speak = useCallback((key: TranslationKey) => { speakVoiceFeedback(t(key), speechLanguage(locale)); }, [t, locale]);
  const onVoiceEffect = useCallback((effect: FieldVoiceEffect) => {
    const cur = liveRef.current;
    const step = trainingVoiceStep(effect);
    switch (step.run) {
      case 'pause': if (!cur.paused) { tapHaptic(); pauseUnit(cur.owner); } speak('voiceField.trainingPaused'); return;
      case 'resume': if (cur.paused) { tapHaptic(); resumeUnit(cur.owner); } speak('voiceField.trainingResumed'); return;
      case 'ask_end': setAskingEndRef.current(true); haptic.medium(); speak(step.speakKey as TranslationKey); return;
      case 'end_cancelled': setAskingEndRef.current(false); speak(step.speakKey as TranslationKey); return;
      case 'finish': setAskingEndRef.current(false); finishFromVoice(); return;
      default: return;
    }
  }, [speak, finishFromVoice]);
  const voiceActive = focused && !!active.unitId && !active.hydrating && !active.hydrationError && !active.summaryDraft?.pending;
  const voice = useVoiceSession('training', voiceActive, onVoiceEffect);
  useEffect(() => { setAskingEndRef.current = voice.setAskingEnd; });
  // Bildschirm wach halten, solange zugehört wird (bei gesperrtem Bildschirm hört die Erkennung nicht).
  useEffect(() => {
    if (!voiceActive || !voice.listening) return;
    void activateKeepAwakeAsync('training-voice').catch(() => {});
    return () => { deactivateKeepAwake('training-voice'); };
  }, [voiceActive, voice.listening]);
  useEffect(() => {
    // Mikrofon verweigert: Wunsch «an» vergessen, sonst käme die Meldung bei jeder Rückkehr wieder.
    if (voice.status === 'denied') { voice.setWanted(false); Alert.alert(t('voiceField.denied')); }
    else if (voice.status === 'error' && voice.wanted) Alert.alert(t('voiceField.failed'));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- nur beim Wechsel des Status melden
  }, [voice.status]);
  /** Schalter in der Karte: an = einschalten und merken, aus = ausschalten und merken. */
  const setVoiceWanted = (on: boolean) => {
    tapHaptic();
    if (on !== voice.listening) voice.toggle();
    else voice.setWanted(on);
  };

  // Kein aktives Training → zurück zum Start.
  if (active.hydrating) return <ActivityIndicator />;
  if (active.hydrationError) return <TouchableOpacity accessibilityRole="button" onPress={() => { if (owner) retryActiveTrainingLoad(owner); }}><Text>{t('trainingDoc.draftError')}</Text></TouchableOpacity>;
  if (active.summaryDraft?.pending) return <Redirect href="/unit/summary" />;
  if (!active.unitId) return <Redirect href="/unit/start" />;

  const beenden = () => {
    haptic.medium();   // Training stoppen
    router.push({ pathname: '/unit/summary', params: { duration: String(elapsed) } });
  };

  const handleCancel = () => {
    tapHaptic();
    Alert.alert(t('training.cancelRunningTitle'), t('training.cancelRunningBody'), [
      { text: t('training.keepTraining'), style: 'cancel' },
      { text: t('training.discard'), style: 'destructive', onPress: () => { if (resetUnit(owner) === false) return; router.replace('/(tabs)/training' as never); } },
    ]);
  };

  return (
    <View style={s.root}>
      <SafeAreaView edges={['top']} style={s.flex}>
        {/* Zurück / Abbrechen */}
        <TouchableOpacity style={[s.cancelBtn, { top: insets.top + 8 }]} onPress={handleCancel} hitSlop={8} activeOpacity={0.8} accessibilityRole="button" accessibilityLabel={t('common.back')}>
          <Ionicons name="chevron-back" size={22} color={C.white} />
        </TouchableOpacity>
        {voice.available ? (
          <View style={[s.micWrap, { top: insets.top + 4 }]}>
            <VoiceMicButton listening={voice.listening} onPress={() => { tapHaptic(); voice.toggle(); }} testID="training-voice-toggle" />
          </View>
        ) : null}

        {/* Timer-Kopf */}
        <View style={s.timerWrap}>
          <Text style={s.timerLabel}>{running ? t('training.runningUpper') : t('training.pausedUpper')}</Text>
          <Text style={s.timer}>{formatTime(elapsed)}</Text>
          <View style={s.dogChip}>
            <DogIcon size={13} color={C.accent} />
            <Text style={s.dogChipTxt}>{active.dogName ?? t('dogs.dogFallback')}</Text>
          </View>
          {voice.status === 'listening' ? <VoiceListeningPill offline={voice.offline} style={{ alignSelf: 'center' }} /> : null}

          <View style={s.zielRow}>
            <Text style={s.zielLabel}>{t('training.goal')}</Text>
            {[30, 45, 60, 90].map(min => {
              const aktiv = active.goalMinutes === min;
              return (
                <TouchableOpacity
                  key={min}
                  style={[s.zielChip, aktiv && s.zielChipOn]}
                  onPress={() => { tapHaptic(); setGoalMinutes(min, owner); }}
                  activeOpacity={0.8}
                >
                  <Text style={[s.zielChipTxt, aktiv && s.zielChipTxtOn]}>{min}</Text>
                </TouchableOpacity>
              );
            })}
            <Text style={s.zielUnit}>{t('training.minutesShort')}</Text>
          </View>
        </View>

        <ScrollView style={s.scroll} contentContainerStyle={s.content} showsVerticalScrollIndicator={false}>
          <View style={s.voiceCardWrap}>
            <VoiceControlCard mode="training" value={voice.wanted && voice.status !== 'denied' && voice.status !== 'error'} onChange={setVoiceWanted}
              offline={voice.offline} available={voice.available} testID="training-voice-card" />
          </View>
          <Text style={s.sectionLabel}>{t('training.exercisesCount', { count: active.exercises.length })}</Text>

          {active.exercises.map((ex, i) => {
            const accent = disciplineColor(ex.discipline);
            return (
              <View key={`${ex.exercise_name}-${i}`} style={s.exCard}>
                <View style={s.exTop}>
                  <View style={[s.exDot, { backgroundColor: accent }]} />
                  <View style={s.flex}>
                    <Text style={s.exName}>{ex.exercise_name}</Text>
                    <Text style={s.exDisc}>{ex.discipline}</Text>
                  </View>
                  <TouchableOpacity onPress={() => { tapHaptic(); removeExercise(i, owner); }} hitSlop={8}>
                    <Ionicons name="close-circle" size={22} color={C.subtle} />
                  </TouchableOpacity>
                </View>
                <Stars value={ex.rating} onChange={n => updateExercise(i, { rating: n }, owner)} />
              </View>
            );
          })}

          {/* + Übung hinzufügen */}
          <AnimatedPressable style={s.addBtn} scale={0.97} onPress={() => { tapHaptic(); router.push('/unit/start'); }}>
            <Ionicons name="add" size={20} color={C.accent} />
            <Text style={s.addTxt}>{t('training.addExercise')}</Text>
          </AnimatedPressable>

          <View style={{ height: 24 }} />
        </ScrollView>

        {/* Bottom Action Bar */}
        <View style={[s.bar, { paddingBottom: bottomPaddingAboveSystemBar(28, insets.bottom) }]}>
          <AnimatedPressable
            style={s.pauseBtn}
            scale={0.95}
            onPress={() => { tapHaptic(); if (active.paused) resumeUnit(owner); else pauseUnit(owner); }}
          >
            <Ionicons name={running ? 'pause' : 'play'} size={22} color={C.white} />
            <Text style={s.pauseTxt}>{running ? t('timer.pause') : t('timer.resume')}</Text>
          </AnimatedPressable>

          <AnimatedPressable style={s.endBtn} scale={0.97} onPress={beenden}>
            <LinearGradient colors={['#00FFCC', '#00FFCC']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={StyleSheet.absoluteFill} />
            <Ionicons name="flag" size={20} color={C.accentText} />
            <Text style={s.endTxt}>{t('training.endTraining')}</Text>
          </AnimatedPressable>
        </View>
      </SafeAreaView>
      <VoiceEndConfirm visible={voice.askingEnd} title={t('voiceEnd.title.training')}
        onConfirm={() => { voice.closeEndAsk(); beenden(); }}
        onCancel={voice.closeEndAsk} />
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.bg },
  flex: { flex: 1 },

  cancelBtn:  { position: 'absolute', top: 8, left: 16, zIndex: 10, width: 38, height: 38, borderRadius: 12, backgroundColor: C.cardAlt, borderWidth: 1, borderColor: C.border, alignItems: 'center', justifyContent: 'center' },
  micWrap:    { position: 'absolute', right: 16, zIndex: 10 },
  voiceCardWrap: { marginTop: -16, marginBottom: 18 },
  timerWrap:  { alignItems: 'center', paddingTop: 18, paddingBottom: 18, gap: 8, borderBottomWidth: 1, borderBottomColor: C.border },
  timerLabel: { fontSize: 11, color: C.accent, fontWeight: '800', letterSpacing: 2 },
  timer:      { fontSize: 64, color: C.white, fontWeight: '900', letterSpacing: -2, fontVariant: ['tabular-nums'] },
  dogChip:    { flexDirection: 'row', alignItems: 'center', gap: 7, backgroundColor: C.card, borderRadius: 20, borderWidth: 1, borderColor: C.border, paddingHorizontal: 14, paddingVertical: 7 },
  dogChipTxt: { fontSize: 13, color: C.white, fontWeight: '700' },

  zielRow:    { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 10 },
  zielLabel:  { fontSize: 10, color: C.muted, fontWeight: '700', letterSpacing: 1, marginRight: 2 },
  zielChip:   { minWidth: 34, alignItems: 'center', backgroundColor: C.card, borderRadius: 9, borderWidth: 1, borderColor: C.border, paddingHorizontal: 8, paddingVertical: 5 },
  zielChipOn: { borderColor: C.accent, backgroundColor: C.accentDim },
  zielChipTxt:   { fontSize: 13, color: C.muted, fontWeight: '700' },
  zielChipTxtOn: { color: C.accent },
  zielUnit:   { fontSize: 11, color: C.muted, fontWeight: '600', marginLeft: 2 },

  scroll:  { flex: 1 },
  content: { paddingHorizontal: 20, paddingTop: 18 },

  sectionLabel: { fontSize: 10, color: C.muted, fontWeight: '700', letterSpacing: 1.5, marginBottom: 12 },

  exCard: { backgroundColor: C.card, borderRadius: 20, borderWidth: 1, borderColor: C.border, padding: 16, marginBottom: 10, gap: 12 },
  exTop:  { flexDirection: 'row', alignItems: 'center', gap: 12 },
  exDot:  { width: 10, height: 10, borderRadius: 5 },
  exName: { fontSize: 15, color: C.white, fontWeight: '700' },
  exDisc: { fontSize: 12, color: C.muted, fontWeight: '500', marginTop: 1 },

  addBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, backgroundColor: C.card, borderRadius: 20, borderWidth: 1, borderColor: C.border, borderStyle: 'dashed', paddingVertical: 16, marginTop: 4 },
  addTxt: { fontSize: 14, color: C.accent, fontWeight: '700' },

  bar:      { flexDirection: 'row', gap: 12, paddingHorizontal: 20, paddingTop: 12, paddingBottom: 28, borderTopWidth: 1, borderTopColor: C.border, backgroundColor: C.bg },
  pauseBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, width: 120, height: 56, borderRadius: 18, backgroundColor: C.cardAlt, borderWidth: 1, borderColor: C.border },
  pauseTxt: { fontSize: 15, color: C.white, fontWeight: '700' },
  endBtn:   { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, height: 56, borderRadius: 18, overflow: 'hidden' },
  endTxt:   { fontSize: 16, color: C.accentText, fontWeight: '900', letterSpacing: 0.3 },

  starsRow: { flexDirection: 'row', gap: 8 },
});
