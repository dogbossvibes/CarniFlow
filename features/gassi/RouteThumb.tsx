import { memo, useMemo, useState } from 'react';
import { StyleSheet, Text, useWindowDimensions, View, type StyleProp, type ViewStyle } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';
import type { HomeZone } from '@/features/home-zone/zones';
import type { RouteTuple, WalkMark } from './model';
import { planThumb } from './thumb';

// Kleine Routen-Vorschau im Rückblick: zeigt genau das, was gespeichert wird
// (Heimzone bereits ausgeschnitten). Reine Darstellung, ohne Kartenkacheln und ohne Netz.

const ACCENT = '#00FFCC';
const HEIGHT = 150;

export const RouteThumb = memo(function RouteThumb({ route, zones, marks, homeLabel, style }: {
  route: readonly (readonly RouteTuple[])[];
  zones: readonly HomeZone[];
  marks: readonly WalkMark[];
  homeLabel: string;
  style?: StyleProp<ViewStyle>;
}) {
  // Bis zur ersten Messung: Bildschirmbreite minus Rand (kein leeres Feld beim ersten Bild).
  const { width: windowW } = useWindowDimensions();
  const [measured, setWidth] = useState(0);
  const width = measured || Math.max(0, windowW - 36);
  const plan = useMemo(() => planThumb(route, zones, marks, width, HEIGHT), [route, zones, marks, width]);
  return (
    <View style={[s.box, style]} onLayout={e => setWidth(e.nativeEvent.layout.width)}
      accessible accessibilityRole="image" accessibilityLabel={plan.zones.length ? homeLabel : undefined}>
      {width > 0 && (
        <Svg width={width} height={HEIGHT}>
          {plan.zones.map((z, i) => (
            <Circle key={`z${i}`} cx={z.cx} cy={z.cy} r={Math.max(6, z.r)} fill="rgba(255,255,255,0.06)"
              stroke="rgba(255,255,255,0.35)" strokeWidth={1.5} strokeDasharray="5 4" />
          ))}
          {plan.paths.map((d, i) => (
            <Path key={`o${i}`} d={d} stroke="rgba(4,17,15,0.7)" strokeWidth={7} fill="none" strokeLinecap="round" strokeLinejoin="round" />
          ))}
          {plan.paths.map((d, i) => (
            <Path key={`p${i}`} d={d} stroke={ACCENT} strokeWidth={4} fill="none" strokeLinecap="round" strokeLinejoin="round" />
          ))}
          {plan.marks.map((m, i) => (
            <Circle key={`m${i}`} cx={m.x} cy={m.y} r={5} fill={m.kind === 'pee' ? '#7cc7ff' : '#c08a5b'} stroke="#0b0f10" strokeWidth={1.5} />
          ))}
          {plan.start && <Circle cx={plan.start.x} cy={plan.start.y} r={5} fill="#fff" stroke="#0b0f10" strokeWidth={2} />}
          {plan.end && <Circle cx={plan.end.x} cy={plan.end.y} r={6} fill={ACCENT} stroke="#0b0f10" strokeWidth={2} />}
        </Svg>
      )}
      {plan.zones.length > 0 && (
        <View style={s.chip} pointerEvents="none"><Text style={s.chipText}>{`🏠 ${homeLabel}`}</Text></View>
      )}
    </View>
  );
});

const s = StyleSheet.create({
  box: { height: HEIGHT, borderRadius: 18, overflow: 'hidden', backgroundColor: '#10201d', borderWidth: 1, borderColor: '#1f3a35' },
  chip: { position: 'absolute', left: 10, top: 10, backgroundColor: 'rgba(12,16,17,0.82)', borderRadius: 999, paddingHorizontal: 10, paddingVertical: 5 },
  chipText: { color: '#fff', fontSize: 11.5, fontWeight: '700' },
  mini: { borderRadius: 12, overflow: 'hidden', backgroundColor: '#10201d', borderWidth: 1, borderColor: '#1f3a35' },
});

/** Ganz kleine Vorschau für die Liste (54 × 54). Ohne Karte, ohne Netz, nur Anzeige. */
export const MiniRouteThumb = memo(function MiniRouteThumb({ route, size = 54 }: { route: readonly (readonly RouteTuple[])[]; size?: number }) {
  const plan = useMemo(() => planThumb(route, [], [], size, size, 8), [route, size]);
  return (
    <View style={[s.mini, { width: size, height: size }]} accessible={false}>
      <Svg width={size} height={size}>
        {plan.paths.map((d, i) => (
          <Path key={i} d={d} stroke={ACCENT} strokeWidth={2.5} fill="none" strokeLinecap="round" strokeLinejoin="round" />
        ))}
      </Svg>
    </View>
  );
});
