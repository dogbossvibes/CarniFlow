import { useEffect, type ComponentProps, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View, type ViewStyle } from 'react-native';
import Animated, {
  FadeInDown, FadeOut, FadeOutUp, LinearTransition, ZoomIn,
  cancelAnimation, useAnimatedStyle, useSharedValue, withRepeat, withSequence, withTiming,
} from 'react-native-reanimated';
import { Ionicons } from '@expo/vector-icons';
import { FT } from '@/constants/colors';
import { useReduceMotion } from '@/hooks/useReduceMotion';
import { GlassFill } from './LiveGlass';

// ──────────────────────────────────────────────────────────────────────────
// Hinweise oben auf den Fährten-Live-Screens (nur Anzeige).
// LiveHintStack: eine Spalte UNTER der Knopfreihe; Hinweise stapeln sich,
// statt übereinander oder unter runden Knöpfen zu liegen. Kommt ein Hinweis
// dazu oder fällt weg, rücken die anderen weich nach (Layout-Animation).
// LiveNotice: gut lesbare, fast deckende Karte mit farbiger Kante.
// Reduzierte Bewegung (System) schaltet alle Animationen ab.
// ──────────────────────────────────────────────────────────────────────────

/** Abstand des Hinweis-Stapels vom oberen Rand des Kartenrahmens (unter der Knopfreihe 64–104 pt). */
export const HINT_STACK_TOP = 112;

export function LiveHintStack({ top, children, testID }: { top: number; children: ReactNode; testID?: string }) {
  return (
    <View pointerEvents="box-none" style={[s.stack, { top }]} testID={testID}>
      {children}
    </View>
  );
}

/** Ein Eintrag im Stapel. `interactive` für Knöpfe (z. B. «Andere Fährten»). */
export function LiveHint({ children, align = 'stretch', interactive = false, testID }: {
  children: ReactNode;
  align?: ViewStyle['alignSelf'];
  interactive?: boolean;
  testID?: string;
}) {
  const reduceMotion = useReduceMotion();
  return (
    <Animated.View
      pointerEvents={interactive ? 'box-none' : 'none'}
      entering={reduceMotion ? undefined : FadeInDown.springify().damping(18).stiffness(180)}
      exiting={reduceMotion ? undefined : FadeOutUp.duration(160)}
      layout={reduceMotion ? undefined : LinearTransition.springify().damping(20).stiffness(200)}
      style={{ alignSelf: align }}
      testID={testID}
    >
      {children}
    </Animated.View>
  );
}

export type LiveNoticeTone = 'bad' | 'warn' | 'good' | 'info';

const TONE: Record<LiveNoticeTone, { bg: string; edge: string; icon: string; iconText: string }> = {
  bad:  { bg: 'rgba(30,9,12,0.92)',  edge: '#FF5D6C', icon: '#FF5D6C', iconText: '#ffffff' },
  warn: { bg: 'rgba(30,21,5,0.92)',  edge: FT.warn,   icon: FT.warn,   iconText: '#1b1203' },
  good: { bg: 'rgba(3,26,22,0.92)',  edge: FT.acc,    icon: FT.acc,    iconText: '#04110F' },
  info: { bg: 'rgba(12,16,18,0.88)', edge: 'rgba(255,255,255,0.22)', icon: 'rgba(255,255,255,0.14)', iconText: FT.acc },
};

/** Gut lesbarer Hinweis über Satellitenbild: dunkle Karte, farbige Kante, weisse Schrift. */
export function LiveNotice({ tone, icon, text, detail, pulse = false, compact = false, testID }: {
  tone: LiveNoticeTone;
  icon: ComponentProps<typeof Ionicons>['name'];
  text: string;
  detail?: string | null;
  /** Symbol pulsiert beim Erscheinen einige Male (z. B. «neben der Fährte»), dann ruhig. */
  pulse?: boolean;
  compact?: boolean;
  testID?: string;
}) {
  const c = TONE[tone];
  const reduceMotion = useReduceMotion();
  const scale = useSharedValue(1);
  useEffect(() => {
    if (!pulse || reduceMotion) { cancelAnimation(scale); scale.value = 1; return; }
    scale.value = withRepeat(withSequence(withTiming(1.14, { duration: 520 }), withTiming(1, { duration: 520 })), 6, false);
    return () => cancelAnimation(scale);
  }, [pulse, reduceMotion, scale]);
  const iconStyle = useAnimatedStyle(() => ({ transform: [{ scale: scale.value }] }));
  return (
    <View
      style={[s.notice, compact && s.noticeCompact, { backgroundColor: c.bg, borderColor: c.edge }]}
      accessibilityRole={tone === 'bad' || tone === 'warn' ? 'alert' : undefined}
      accessibilityLiveRegion="polite"
      testID={testID}
    >
      <Animated.View style={[s.icon, compact && s.iconCompact, { backgroundColor: c.icon }, iconStyle]}>
        <Ionicons name={icon} size={compact ? 14 : 16} color={c.iconText} />
      </Animated.View>
      <View style={s.body}>
        <Text style={[s.text, compact && s.textCompact]}>{text}</Text>
        {detail ? <Text style={s.detail}>{detail}</Text> : null}
      </View>
    </View>
  );
}

/**
 * Karte ⇄ Skizze als ein runder Glas-Knopf. Zeigt das Symbol der AKTUELLEN Ansicht;
 * Tippen wechselt, das Symbol blendet weich über. Screenreader nennt das Ziel.
 */
export function ViewToggleButton({ view, onToggle, mapLabel, sketchLabel, size = 36 }: {
  view: 'map' | 'sketch';
  onToggle: () => void;
  mapLabel: string;
  sketchLabel: string;
  size?: number;
}) {
  const reduceMotion = useReduceMotion();
  const isMap = view === 'map';
  return (
    <Pressable
      testID="view-toggle"
      accessibilityRole="button"
      accessibilityLabel={isMap ? sketchLabel : mapLabel}
      accessibilityState={{ selected: !isMap }}
      onPress={onToggle}
      hitSlop={8}
      style={[s.toggle, { width: size, height: size, borderRadius: size / 2 }]}
    >
      <GlassFill radius={size / 2} tint="rgba(0,255,204,0.28)" />
      <Animated.View
        key={view}
        entering={reduceMotion ? undefined : ZoomIn.springify().damping(14).stiffness(220)}
        exiting={reduceMotion ? undefined : FadeOut.duration(120)}
        style={s.toggleIcon}
      >
        <Ionicons name={isMap ? 'map' : 'analytics-outline'} size={17} color={FT.acc} />
      </Animated.View>
    </Pressable>
  );
}

const s = StyleSheet.create({
  toggle: { overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  toggleIcon: { position: 'absolute', alignItems: 'center', justifyContent: 'center' },
  stack: { position: 'absolute', left: 14, right: 14, gap: 6, zIndex: 25 },
  notice: {
    flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: 16, borderWidth: 1.5,
    paddingHorizontal: 12, paddingVertical: 10,
    shadowColor: '#000', shadowOpacity: 0.4, shadowRadius: 12, shadowOffset: { width: 0, height: 6 }, elevation: 6,
  },
  noticeCompact: { borderWidth: 1, paddingVertical: 7, borderRadius: 999 },
  icon: { width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  iconCompact: { width: 22, height: 22, borderRadius: 11 },
  body: { flexShrink: 1 },
  text: { color: '#ffffff', fontSize: 14.5, fontWeight: '800' },
  textCompact: { fontSize: 12.5 },
  detail: { color: 'rgba(255,255,255,0.72)', fontSize: 12, fontWeight: '600', marginTop: 1 },
});
