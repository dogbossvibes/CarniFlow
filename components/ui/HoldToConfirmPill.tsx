import { useCallback, useRef, type ComponentProps } from 'react';
import { Pressable, StyleSheet, Text } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { Ionicons } from '@expo/vector-icons';
import { haptic } from '@/lib/haptics';
import { useHoldAction } from '@/features/tracking/hooks/useHoldAction';

// ──────────────────────────────────────────────────────────────────────────
// «Halten zum …»: breite Pille, die sich beim Halten von links füllt.
// Vibration beim Ansetzen und beim Auslösen. Kurzes Tippen löst nie aus;
// loslassen vor Ablauf setzt zurück. Allgemein: Text, Symbol und Dauer vom
// Aufrufer. Auslösen genau einmal pro Einbau.
// ──────────────────────────────────────────────────────────────────────────

export const HOLD_TO_CONFIRM_MS = 1500;

export function HoldToConfirmPill({ label, onConfirm, icon = 'stop', durationMs = HOLD_TO_CONFIRM_MS, testID, color = '#FF5A6A', textColor = '#FFC0C6' }: {
  label: string;
  onConfirm: () => void;
  icon?: ComponentProps<typeof Ionicons>['name'];
  durationMs?: number;
  testID?: string;
  color?: string;
  textColor?: string;
}) {
  const progress = useSharedValue(0);
  const done = useRef(false);
  const complete = useCallback(() => {
    if (done.current) return;
    done.current = true;
    haptic.success();
    onConfirm();
  }, [onConfirm]);
  const hold = useHoldAction(complete, durationMs, { confirmTitle: label });
  const fill = useAnimatedStyle(() => ({ width: `${progress.value * 100}%` }));
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} testID={testID}
      onPress={hold.onPress}
      accessibilityActions={hold.accessibilityActions}
      onAccessibilityAction={hold.onAccessibilityAction}
      onPressIn={() => { haptic.selection(); progress.value = withTiming(1, { duration: durationMs, easing: Easing.linear }); hold.onPressIn(); }}
      onPressOut={() => { progress.value = withTiming(0, { duration: 160 }); hold.onPressOut(); }}
      style={[s.pill, { borderColor: `${color}80`, backgroundColor: `${color}24` }]}>
      <Animated.View pointerEvents="none" style={[s.fill, { backgroundColor: `${color}8C` }, fill]} />
      <Ionicons name={icon} size={15} color={textColor} />
      <Text style={[s.text, { color: textColor }]} numberOfLines={1}>{label}</Text>
    </Pressable>
  );
}

const s = StyleSheet.create({
  pill: { flex: 1, minHeight: 62, borderRadius: 31, borderWidth: 1, overflow: 'hidden', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 14 },
  fill: { position: 'absolute', left: 0, top: 0, bottom: 0 },
  text: { fontSize: 15, fontWeight: '800' },
});
