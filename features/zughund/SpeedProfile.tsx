import { memo, useMemo, useState } from 'react';
import { StyleSheet, View, type GestureResponderEvent, type LayoutChangeEvent } from 'react-native';
import Svg, { Circle, Line, Polygon } from 'react-native-svg';
import { PACE_BAND_COLORS } from './live';
import type { ProfileSample } from './replay';

// Tempo-Verlauf über die Strecke als Fläche, eingefärbt wie die Route.
// Antippen oder Ziehen meldet die Strecke (m) an der Fingerposition. Reine Anzeige.

const H = 92;

export const SpeedProfile = memo(function SpeedProfile({ profile, cursorM, onScrub, onScrubEnd, label }: {
  profile: readonly ProfileSample[];
  cursorM: number | null;
  onScrub: (m: number) => void;
  onScrubEnd?: () => void;
  label: string;
}) {
  const [w, setW] = useState(0);
  const totalM = profile.length ? profile[profile.length - 1].toM : 0;
  const maxKmh = useMemo(() => Math.max(5, ...profile.map(p => p.kmh)) * 1.08, [profile]);
  const polys = useMemo(() => {
    if (!w || !totalM) return [];
    const x = (m: number) => (m / totalM) * w;
    const y = (v: number) => H - (v / maxKmh) * H;
    return profile.map((p, i) => {
      const prev = profile[i - 1]?.kmh ?? p.kmh;
      return { key: i, color: PACE_BAND_COLORS[p.band], points: `${x(p.fromM)},${H} ${x(p.fromM)},${y((prev + p.kmh) / 2)} ${x(p.toM)},${y(p.kmh)} ${x(p.toM)},${H}` };
    });
  }, [profile, w, totalM, maxKmh]);

  const toM = (e: GestureResponderEvent) => {
    if (!w || !totalM) return;
    const xPos = Math.max(0, Math.min(w, e.nativeEvent.locationX));
    onScrub((xPos / w) * totalM);
  };
  const cursorX = cursorM != null && w && totalM ? (Math.min(cursorM, totalM) / totalM) * w : null;
  const cursorSample = cursorM != null ? profile.find(p => cursorM <= p.toM) ?? profile[profile.length - 1] : null;

  return (
    <View
      testID="zughund-speed-profile"
      accessible
      accessibilityLabel={label}
      style={s.wrap}
      onLayout={(e: LayoutChangeEvent) => setW(e.nativeEvent.layout.width)}
      onStartShouldSetResponder={() => true}
      onMoveShouldSetResponder={() => true}
      onResponderTerminationRequest={() => false}
      onResponderGrant={toM}
      onResponderMove={toM}
      onResponderRelease={() => onScrubEnd?.()}
    >
      {w > 0 && (
        <Svg width={w} height={H} pointerEvents="none">
          {polys.map(p => <Polygon key={p.key} points={p.points} fill={p.color} fillOpacity={0.85} />)}
          {cursorX != null && (
            <>
              <Line x1={cursorX} y1={0} x2={cursorX} y2={H} stroke="#fff" strokeWidth={1.5} strokeDasharray="3 3" />
              {cursorSample && <Circle cx={cursorX} cy={H - (cursorSample.kmh / maxKmh) * H} r={4.5} fill="#fff" />}
            </>
          )}
        </Svg>
      )}
    </View>
  );
});

const s = StyleSheet.create({
  wrap: { height: H, marginTop: 10 },
});
