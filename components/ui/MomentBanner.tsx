import { useEffect, useRef, type ComponentProps } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, { FadeInUp, FadeOutUp } from 'react-native-reanimated';
import { Ionicons } from '@expo/vector-icons';
import { Glass } from '@/components/ui/Glass';
import { useReduceMotion } from '@/hooks/useReduceMotion';

// ──────────────────────────────────────────────────────────────────────────
// Kurzes Glas-Banner oben auf Live-Screens (z. B. «Kilometer 3 · 4:58 /km»).
// Verschwindet nach `durationMs` von selbst (onDone). Allgemein: Texte, Symbol
// und Farbe vom Aufrufer; Screenreader liest es höflich vor.
// ──────────────────────────────────────────────────────────────────────────

export function MomentBanner({ title, detail, top, onDone, icon = 'flag', accent = '#00FFCC', durationMs = 6000, testID }: {
  title: string;
  detail?: string | null;
  top: number;
  onDone: () => void;
  icon?: ComponentProps<typeof Ionicons>['name'];
  accent?: string;
  durationMs?: number;
  testID?: string;
}) {
  const reduceMotion = useReduceMotion();
  // Rückruf über eine Ref: ein neuer Rückruf bei jedem Rendern darf den Zeitgeber nicht neu starten.
  const doneRef = useRef(onDone);
  useEffect(() => { doneRef.current = onDone; }, [onDone]);
  useEffect(() => { const id = setTimeout(() => doneRef.current(), durationMs); return () => clearTimeout(id); }, [durationMs, title]);
  return (
    <Animated.View entering={reduceMotion ? undefined : FadeInUp.duration(260)} exiting={reduceMotion ? undefined : FadeOutUp.duration(200)}
      style={[s.banner, { top }]} accessibilityLiveRegion="polite" accessibilityRole="alert" testID={testID}>
      <Glass style={StyleSheet.absoluteFill} tintColor={`${accent}38`} fallbackStyle={[s.fallback, { borderColor: `${accent}59` }]} />
      <View style={[s.icon, { backgroundColor: accent }]}><Ionicons name={icon} size={18} color="#04110F" /></View>
      <View style={{ flex: 1 }}>
        <Text style={s.title}>{title}</Text>
        {detail ? <Text style={s.detail}>{detail}</Text> : null}
      </View>
    </Animated.View>
  );
}

const s = StyleSheet.create({
  banner: { position: 'absolute', left: 12, right: 12, borderRadius: 26, overflow: 'hidden', flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 12, zIndex: 20 },
  fallback: { backgroundColor: 'rgba(8,38,33,0.94)', borderWidth: 1, borderRadius: 26 },
  icon: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  title: { color: '#fff', fontSize: 15.5, fontWeight: '800' },
  detail: { color: '#c9f5ea', fontSize: 12.5, marginTop: 2 },
});
