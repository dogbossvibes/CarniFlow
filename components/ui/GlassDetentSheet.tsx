import { useMemo, type ReactNode } from 'react';
import { PanResponder, StyleSheet, View, type LayoutChangeEvent, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { LinearTransition } from 'react-native-reanimated';
import { Glass } from '@/components/ui/Glass';
import { haptic } from '@/lib/haptics';
import { useReduceMotion } from '@/hooks/useReduceMotion';
import { detentAfterSwipe, detentAfterTap, type SheetDetent } from './sheetDetents';

// ──────────────────────────────────────────────────────────────────────────
// Schwebendes Glas-Panel mit drei Höhen (klein · mittel · gross) für Live-Screens
// über einer Karte. Allgemein: kennt keine Inhalte, Texte kommen vom Aufrufer.
//
// • Glas: echtes Liquid Glass ab iOS 26, sonst matte dunkle Fläche (Android,
//   älteres iOS) – über Karten zuverlässig lesbar.
// • Wischen am Griff: hoch = grösser, runter = kleiner; Tippen: mittel ↔ gross.
//   Screenreader: «anpassbar» mit erhöhen/verringern.
// • Meldet seine Höhe (onHeight), damit die Karte ihren sichtbaren Bereich anpasst.
// ──────────────────────────────────────────────────────────────────────────

export function GlassDetentSheet({
  detent, onDetent, moreLabel, lessLabel, bottomInset, onHeight, children, testID, style,
}: {
  detent: SheetDetent;
  onDetent: (d: SheetDetent) => void;
  moreLabel: string;
  lessLabel: string;
  /** Sicherer Abstand unten (Home-Indikator / Gestenleiste). */
  bottomInset: number;
  onHeight?: (h: number) => void;
  children: ReactNode;
  testID?: string;
  style?: StyleProp<ViewStyle>;
}) {
  const reduceMotion = useReduceMotion();
  // Neu erstellt, wenn sich Höhe oder Rückruf ändern (selten), damit keine Refs im Rendern nötig sind.
  const pan = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: (_e, g) => Math.abs(g.dy) > 6,
    onPanResponderRelease: (_e, g) => {
      const next = Math.abs(g.dy) < 6 ? detentAfterTap(detent) : detentAfterSwipe(detent, g.dy);
      if (next !== detent) { haptic.selection(); onDetent(next); }
    },
  }), [detent, onDetent]);

  const onLayout = (e: LayoutChangeEvent) => onHeight?.(Math.round(e.nativeEvent.layout.height));
  const expanded = detent === 'large';

  return (
    <Animated.View layout={reduceMotion ? undefined : LinearTransition.duration(240)} onLayout={onLayout} testID={testID}
      style={[s.sheet, { paddingBottom: Math.max(bottomInset, 12) + 4 }, style]}>
      <Glass style={StyleSheet.absoluteFill} glassEffectStyle="regular" tintColor="rgba(8,12,13,0.55)" fallbackStyle={s.fallback} />
      <View {...pan.panHandlers} style={s.handleZone} accessibilityRole="adjustable" accessibilityLabel={expanded ? lessLabel : moreLabel}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={e => onDetent(detentAfterSwipe(detent, e.nativeEvent.actionName === 'increment' ? -100 : 100))}>
        <View style={s.grab} />
      </View>
      {children}
    </Animated.View>
  );
}

const s = StyleSheet.create({
  sheet: { position: 'absolute', left: 8, right: 8, bottom: 8, borderRadius: 34, overflow: 'hidden', paddingHorizontal: 18, paddingTop: 2 },
  fallback: { backgroundColor: 'rgba(13,17,18,0.93)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)', borderRadius: 34 },
  handleZone: { alignSelf: 'stretch', height: 26, alignItems: 'center', justifyContent: 'center' },
  grab: { width: 40, height: 5, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.38)' },
});
