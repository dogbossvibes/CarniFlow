import { useEffect, useRef } from 'react';
import { AccessibilityInfo, Modal, Platform, Pressable, StyleSheet, Switch, Text, TouchableOpacity, View } from 'react-native';
import Animated, { Easing, cancelAnimation, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { Ionicons } from '@expo/vector-icons';
import { useT, type TranslationKey } from '@/i18n';
import { FIELD_COMMAND_HINT_KEYS, type FieldVoiceMode } from '@/features/voice/services/fieldVoiceCommands';
import { END_CONFIRM_MS } from '@/features/voice/services/fieldVoiceController';
import { HoldToConfirmPill } from '@/components/ui/HoldToConfirmPill';
import { useHeadGestureAnswer, useHeadGestureSetup } from '@/features/voice/hooks/useHeadGestures';

// Gemeinsame Anzeige der Sprachsteuerung (Mockup sprachsteuerung/mockup.png, 12.12.2026):
//   • VoiceControlCard – Schalter vor dem Start, mit den Befehlen für genau diese Aufnahme.
//   • VoiceEndConfirm  – Rückfrage nach «Ende»/«Stopp»: «Ja» sagen ODER «Beenden» HALTEN (Review #560:
//     ein einzelner Tipp darf nie beenden; mit «Tippen statt Halten»/Bedienungshilfe gilt die
//     bestehende Bestätigungs-Rückfrage von useHoldAction). Bei Taschen-Sperre/Regenmodus zeigen
//     die Screens die Rückfrage gar nicht (setEndBlocked).
//   • VoiceMicButton   – runder Mikrofon-Knopf während der Aufnahme (an/aus).
//   • HeadGestureRow   – Kopfgesten (Mockup kopfgesten/mockup.png): in der Karte, wenn die
//     Sprachsteuerung an ist und der Build das Modul hat. In der Rückfrage: zweimal nicken = Ja,
//     Kopf schütteln = Weitermachen. Ohne Modul (heutige Builds) unsichtbar.
// Reine Anzeige: geschaltet und beendet wird vom Screen mit denselben Funktionen wie die Tasten.

const ACC = '#00FFCC';

export function VoiceControlCard({ mode, value, onChange, offline, available = true, testID = 'voice-control-card' }: {
  mode: FieldVoiceMode;
  value: boolean;
  onChange: (on: boolean) => void;
  /** true/false sobald bekannt (nach dem ersten Einschalten), sonst null. */
  offline?: boolean | null;
  /** false: App-Build ohne Spracherkennung → Karte nicht zeigen. */
  available?: boolean;
  testID?: string;
}) {
  const { t, locale } = useT();
  if (!available) return null;
  const sub = offline === true ? t('voiceField.offline') : offline === false ? t('voiceField.online') : t('voiceCard.sub');
  return (
    <View style={[s.card, value && s.cardOn]} testID={testID}>
      <View style={s.row}>
        <View style={s.icon}><Ionicons name={value ? 'mic' : 'mic-outline'} size={20} color={ACC} /></View>
        <View style={{ flex: 1 }}>
          <Text style={s.title}>{t('voiceField.toggle')}</Text>
          <Text style={s.sub}>{sub}</Text>
        </View>
        <Switch value={value} onValueChange={onChange} accessibilityLabel={t('voiceField.toggle')} testID={`${testID}-switch`}
          trackColor={{ false: '#2A2A2A', true: ACC }} thumbColor="#FFFFFF" />
      </View>
      <Text style={s.lbl}>{t(locale === 'de' || locale === 'gsw' ? 'voiceCard.say' : 'voiceCard.sayGerman')}</Text>
      <View style={s.cmds}>
        {FIELD_COMMAND_HINT_KEYS[mode].map(k => <Text key={k} style={s.cmd}>{t(k as TranslationKey)}</Text>)}
      </View>
      <Text style={s.note}>{t('voiceCard.note')}</Text>
      {value ? <HeadGestureRow /> : null}
    </View>
  );
}

/** Schalter «Kopfgesten» unter der Sprachsteuerung. Nur sichtbar, wenn Build + Gerät es können. */
export function HeadGestureRow({ testID = 'head-gesture-row' }: { testID?: string }) {
  const { t } = useT();
  const head = useHeadGestureSetup();
  const ios = Platform.OS === 'ios';
  // Android: nur zeigen, wenn wirklich ein Kopf-Sensor gefunden wurde (oder schon eingeschaltet).
  if (!head.supported || (!ios && head.connected !== true && !head.wanted)) return null;
  const denied = head.authorization === 'denied' || head.authorization === 'restricted';
  const sub = denied ? t('headGestures.denied')
    : head.connected === true ? t(ios ? 'headGestures.subAirpods' : 'headGestures.subEarbuds')
    : t(ios ? 'headGestures.connectAirpods' : 'headGestures.connectEarbuds');
  return (
    <View style={[s.headCard, head.wanted && s.headCardOn]} testID={testID}>
      <View style={s.row}>
        <View style={s.icon}><Ionicons name="headset-outline" size={20} color={ACC} /></View>
        <View style={{ flex: 1 }}>
          <Text style={s.title}>{t('headGestures.title')}</Text>
          <Text style={[s.sub, denied && s.subWarn]}>{sub}</Text>
        </View>
        <Switch value={head.wanted} onValueChange={on => { void head.setWanted(on); }} accessibilityLabel={t('headGestures.title')}
          testID={`${testID}-switch`} trackColor={{ false: '#2A2A2A', true: ACC }} thumbColor="#FFFFFF" />
      </View>
      {head.wanted ? (
        <>
          <View style={s.gestRow}>
            <View style={s.gest}><Ionicons name="swap-vertical" size={18} color={ACC} /><Text style={s.gestText}>{t('headGestures.nod')}</Text></View>
            <View style={s.gest}><Ionicons name="swap-horizontal" size={18} color={ACC} /><Text style={s.gestText}>{t('headGestures.shake')}</Text></View>
          </View>
          <Text style={s.note}>{t('headGestures.note')}</Text>
        </>
      ) : null}
    </View>
  );
}

export function VoiceEndConfirm({ visible, title, onConfirm, onCancel, durationMs = END_CONFIRM_MS }: {
  visible: boolean;
  title: string;
  onConfirm: () => void;
  onCancel: () => void;
  durationMs?: number;
}) {
  const { t } = useT();
  const progress = useSharedValue(1);
  const cancelRef = useRef(onCancel);
  useEffect(() => { cancelRef.current = onCancel; }, [onCancel]);
  // Nur auslösen, solange die Rückfrage offen ist (z. B. Bestätigungsdialog von «Tippen statt Halten»
  // erst nach Ablauf der 5 s bestätigt): sonst läuft die Aufnahme weiter.
  const visibleRef = useRef(visible);
  useEffect(() => { visibleRef.current = visible; }, [visible]);
  const confirm = () => { if (visibleRef.current) onConfirm(); };
  // Kopfgesten: nur während die Rückfrage offen ist. Nicken (2×) = Beenden, Schütteln = Weitermachen.
  const head = useHeadGestureAnswer({ open: visible, onYes: confirm, onNo: () => { if (visibleRef.current) cancelRef.current(); } });
  useEffect(() => {
    if (!visible) return;
    progress.value = 1;
    progress.value = withTiming(0, { duration: durationMs, easing: Easing.linear });
    AccessibilityInfo.announceForAccessibility?.(title);
    const id = setTimeout(() => cancelRef.current(), durationMs);
    return () => { clearTimeout(id); cancelAnimation(progress); };
  }, [visible, durationMs, progress, title]);
  const bar = useAnimatedStyle(() => ({ width: `${progress.value * 100}%` }));
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onCancel} statusBarTranslucent>
      <View style={s.dim} testID="voice-end-confirm">
        <View style={s.dialog} accessibilityViewIsModal>
          <Text style={s.dTitle} accessibilityRole="header">{title}</Text>
          <Text style={s.dBody}>{t(head.active ? 'voiceEnd.bodyHead' : 'voiceEnd.body')}</Text>
          <View style={s.track}><Animated.View style={[s.fill, bar]} /></View>
          <View style={s.holdRow}>
            <HoldToConfirmPill label={t('voiceEnd.confirm')} onConfirm={confirm} testID="voice-end-confirm-yes" />
          </View>
          <TouchableOpacity accessibilityRole="button" testID="voice-end-confirm-no" style={s.secondary} onPress={onCancel}>
            <Text style={s.secondaryText}>{t('voiceEnd.cancel')}</Text>
          </TouchableOpacity>
          {head.active ? (
            <View style={[s.headHint, head.partial && s.headHintOn]} accessibilityLiveRegion="polite" testID="voice-end-head-hint">
              <View style={s.nod}><Ionicons name="swap-vertical" size={20} color={ACC} /></View>
              {head.partial ? (
                <Text style={s.headHintText}><Text style={s.headHintStrong}>{t('voiceEnd.headPartialTitle')}</Text>{'\n'}{t('voiceEnd.headPartial')}</Text>
              ) : (
                <Text style={s.headHintText}>{t('voiceEnd.headListening')}</Text>
              )}
            </View>
          ) : null}
        </View>
      </View>
    </Modal>
  );
}

export function VoiceMicButton({ listening, onPress, testID = 'voice-control-toggle' }: { listening: boolean; onPress: () => void; testID?: string }) {
  const { t } = useT();
  return (
    <Pressable testID={testID} accessibilityRole="switch" accessibilityState={{ checked: listening }}
      accessibilityLabel={t(listening ? 'voiceField.toggleOff' : 'voiceField.toggleOn')} onPress={onPress}
      style={[s.mic, listening && s.micOn]} hitSlop={4}>
      <Ionicons name={listening ? 'mic' : 'mic-outline'} size={19} color={listening ? ACC : '#FFFFFF'} />
    </Pressable>
  );
}

/** «Hört zu · offline» – kleiner Hinweis während der Aufnahme. */
export function VoiceListeningPill({ offline, style }: { offline: boolean | null; style?: object }) {
  const { t } = useT();
  return (
    <View style={[s.pill, style]} accessibilityLiveRegion="polite" testID="voice-control-status">
      <View style={s.dot} />
      <Text style={s.pillText}>{`${t('voiceField.listening')}${offline === true ? ' · offline' : ''}`}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  card: { marginTop: 16, borderRadius: 18, borderWidth: 1, borderColor: 'rgba(255,255,255,0.09)', backgroundColor: 'rgba(255,255,255,0.05)', padding: 14 },
  cardOn: { borderColor: 'rgba(0,255,204,0.45)', backgroundColor: 'rgba(0,255,204,0.06)' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  icon: { width: 40, height: 40, borderRadius: 13, backgroundColor: 'rgba(0,255,204,0.13)', alignItems: 'center', justifyContent: 'center' },
  title: { color: '#FFFFFF', fontSize: 15, fontWeight: '800' },
  sub: { color: '#9fe9d6', fontSize: 12, marginTop: 2 },
  lbl: { color: '#93a5a0', fontSize: 10.5, fontWeight: '800', letterSpacing: 1.2, textTransform: 'uppercase', marginTop: 12, marginBottom: 8 },
  cmds: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  cmd: { color: '#bffff0', fontSize: 12.5, fontWeight: '700', paddingHorizontal: 10, paddingVertical: 6, borderRadius: 10, overflow: 'hidden',
    backgroundColor: 'rgba(0,255,204,0.12)', borderWidth: 1, borderColor: 'rgba(0,255,204,0.35)' },
  note: { color: '#93a5a0', fontSize: 11.5, lineHeight: 16, marginTop: 10 },
  headCard: { marginTop: 12, borderRadius: 16, borderWidth: 1, borderColor: 'rgba(255,255,255,0.09)', backgroundColor: 'rgba(255,255,255,0.04)', padding: 12 },
  headCardOn: { borderColor: 'rgba(0,255,204,0.35)' },
  subWarn: { color: '#f5c542' },
  gestRow: { flexDirection: 'row', gap: 8, marginTop: 10 },
  gest: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, borderRadius: 12, paddingVertical: 9, paddingHorizontal: 6,
    backgroundColor: 'rgba(255,255,255,0.05)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.1)' },
  gestText: { color: '#d8e6e2', fontSize: 12.5, fontWeight: '700', flexShrink: 1 },
  headHint: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 12, padding: 11, borderRadius: 14,
    backgroundColor: 'rgba(255,255,255,0.05)', borderWidth: 1, borderStyle: 'dashed', borderColor: 'rgba(255,255,255,0.18)' },
  headHintOn: { backgroundColor: 'rgba(0,255,204,0.08)', borderColor: 'rgba(0,255,204,0.45)' },
  nod: { width: 38, height: 38, borderRadius: 19, borderWidth: 2, borderColor: ACC, alignItems: 'center', justifyContent: 'center' },
  headHintText: { flex: 1, color: '#cfeee6', fontSize: 12.5, lineHeight: 17 },
  headHintStrong: { color: ACC, fontWeight: '800' },
  dim: { flex: 1, backgroundColor: 'rgba(0,0,0,0.66)', justifyContent: 'center', paddingHorizontal: 18 },
  dialog: { borderRadius: 26, padding: 22, backgroundColor: '#152020', borderWidth: 1, borderColor: 'rgba(255,255,255,0.18)' },
  dTitle: { color: '#FFFFFF', fontSize: 21, fontWeight: '800', marginBottom: 6 },
  dBody: { color: '#b8c8c3', fontSize: 14, lineHeight: 20, marginBottom: 16 },
  track: { height: 5, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.12)', marginBottom: 18, overflow: 'hidden' },
  fill: { height: 5, borderRadius: 3, backgroundColor: ACC },
  holdRow: { flexDirection: 'row', marginBottom: 10 },
  secondary: { minHeight: 54, borderRadius: 16, backgroundColor: 'rgba(255,255,255,0.09)', alignItems: 'center', justifyContent: 'center' },
  secondaryText: { color: '#FFFFFF', fontSize: 16, fontWeight: '800' },
  mic: { width: 46, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center',
    backgroundColor: 'rgba(16,20,21,0.86)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.16)' },
  micOn: { backgroundColor: 'rgba(0,255,204,0.2)', borderColor: ACC },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 7, paddingHorizontal: 12, paddingVertical: 7, borderRadius: 999,
    backgroundColor: 'rgba(0,0,0,0.85)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.14)', alignSelf: 'flex-start' },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: ACC },
  pillText: { color: '#FFFFFF', fontSize: 12.5, fontWeight: '700' },
});
