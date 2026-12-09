import type { ReactNode } from 'react';
import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Glass } from '@/components/ui/Glass';
import { FT } from '@/constants/colors';

// ──────────────────────────────────────────────────────────────────────────
// Kleine Glas-Bausteine für die Live-Ansicht der Fährte (legen/suchen).
// Echtes Liquid Glass ab iOS 26, sonst eine matte dunkle Fläche (Android,
// älteres iOS), die über Satellitenkarten lesbar bleibt. Reine Darstellung.
// ──────────────────────────────────────────────────────────────────────────

/** Höhe der Glas-Kopfzeile unter der Statusleiste. */
export const LIVE_TOP_BAR_H = 54;

/** Glas als Hintergrund eines Elements (Eltern brauchen overflow: hidden + Radius). */
export function GlassFill({ radius, tint, active }: { radius: number; tint?: string; active?: boolean }) {
  return (
    <Glass
      style={[StyleSheet.absoluteFill, { borderRadius: radius }]}
      tintColor={active ? 'rgba(0,255,204,0.55)' : tint ?? 'rgba(8,12,13,0.35)'}
      fallbackStyle={[s.fallback, { borderRadius: radius }, active ? s.fallbackActive : null]}
    />
  );
}

/** Abdunklung oben, damit Statusleiste und Glas-Chips über hellen Karten lesbar bleiben. */
export function LiveTopScrim({ height }: { height: number }) {
  return (
    <LinearGradient pointerEvents="none" colors={['rgba(0,0,0,0.62)', 'rgba(0,0,0,0)']}
      style={{ position: 'absolute', left: 0, right: 0, top: 0, height, zIndex: 35 }} />
  );
}

/** Glas-Pille (z. B. LIVE, Wind, Hund). */
export function GlassPill({ children, style, tint }: { children: ReactNode; style?: StyleProp<ViewStyle>; tint?: string }) {
  return (
    <View style={[s.pill, style]}>
      <GlassFill radius={999} tint={tint} />
      {children}
    </View>
  );
}

/** Wert-Kachel im Glas-Panel. */
export function LiveTile({ label, value, unit, labelColor, warn, flex = 1 }: {
  label: string; value: string; unit?: string; labelColor?: string; warn?: boolean; flex?: number;
}) {
  return (
    <View style={[s.tile, { flex }]}>
      <Text style={[s.tileLabel, labelColor ? { color: labelColor } : null]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>{label}</Text>
      <Text style={[s.tileValue, warn ? { color: FT.warn } : null]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>
        {value}{unit ? <Text style={s.unit}> {unit}</Text> : null}
      </Text>
    </View>
  );
}

const s = StyleSheet.create({
  fallback: { backgroundColor: 'rgba(13,17,18,0.86)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)' },
  fallbackActive: { backgroundColor: FT.acc, borderColor: FT.acc },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 7, paddingHorizontal: 12, paddingVertical: 7, borderRadius: 999, overflow: 'hidden' },
  tile: { backgroundColor: 'rgba(255,255,255,0.07)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.07)', borderRadius: 15, paddingHorizontal: 10, paddingVertical: 7 },
  tileLabel: { fontSize: 9.5, fontWeight: '800', letterSpacing: 1.1, textTransform: 'uppercase', color: 'rgba(255,255,255,0.56)' },
  tileValue: { fontSize: 19, fontWeight: '900', color: FT.text, fontVariant: ['tabular-nums'], marginTop: 1 },
  unit: { fontSize: 11, fontWeight: '700', color: 'rgba(255,255,255,0.6)' },
});
