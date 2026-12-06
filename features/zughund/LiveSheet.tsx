import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated';
import { Ionicons } from '@expo/vector-icons';
import { GlassDetentSheet } from '@/components/ui/GlassDetentSheet';
import { HoldToConfirmPill } from '@/components/ui/HoldToConfirmPill';
import type { SheetDetent } from '@/components/ui/sheetDetents';
import { useReduceMotion } from '@/hooks/useReduceMotion';
import { PACE_BAND_COLORS } from './live';

// ──────────────────────────────────────────────────────────────────────────
// Inhalt des Live-Panels eines Zughund-Laufs. Panel, Halten-Pille und Banner
// sind allgemeine Bausteine (components/ui), hier nur die Lauf-Werte.
// Reine Darstellung; alle Werte kommen fertig formatiert vom Screen.
// ──────────────────────────────────────────────────────────────────────────

const ACCENT = '#00FFCC';

export interface LiveSheetValues {
  km: string;
  clock: string;
  rate: string;          // aktuelles Tempo (min/km) bzw. km/h
  avgRate: string;
  rateLabel: string;
  avgRateLabel: string;
  rateUnit: string;      // «/km» oder «km/h»
  climb: string;
}

export interface LiveSheetLabels {
  distance: string; time: string; climb: string; pause: string; resume: string; paused: string;
  holdToEnd: string; more: string; less: string; splits: string; bands: string; kmRunning: string;
}

export function LiveSheet({
  detent, onDetent, values, labels, splits, nextKm, info, warning, paused, onTogglePause, onEnd, bottomInset, onHeight,
}: {
  detent: SheetDetent;
  onDetent: (d: SheetDetent) => void;
  values: LiveSheetValues;
  labels: LiveSheetLabels;
  splits: readonly { km: number; text: string; share: number; best: boolean }[];
  nextKm: number;
  info: string | null;
  warning: string | null;
  paused: boolean;
  onTogglePause: () => void;
  onEnd: () => void;
  bottomInset: number;
  onHeight: (h: number) => void;
}) {
  const reduceMotion = useReduceMotion();
  return (
    <GlassDetentSheet detent={detent} onDetent={onDetent} moreLabel={labels.more} lessLabel={labels.less}
      bottomInset={bottomInset} onHeight={onHeight} testID={`zughund-sheet-${detent}`}>
      {detent === 'small' ? (
        <View style={s.smallRow}>
          <SmallValue label={labels.distance} value={values.km} testID="zughund-live-km" />
          <SmallValue label={values.rateLabel} value={values.rate} />
          <SmallValue label={labels.time} value={values.clock} />
          <PauseButton paused={paused} onPress={onTogglePause} labels={labels} size={54} />
        </View>
      ) : (
        <>
          {paused && <Animated.Text entering={FadeIn} exiting={FadeOut} style={s.pausedTag}>{labels.paused}</Animated.Text>}
          <View style={s.heroRow}>
            <View style={{ flex: 1 }}>
              <Text style={s.lbl}>{labels.distance}</Text>
              <Text style={s.hero} testID="zughund-live-km" accessibilityLabel={`${values.km} km`} adjustsFontSizeToFit numberOfLines={1}>
                {values.km}<Text style={s.heroUnit}> km</Text>
              </Text>
            </View>
            <View style={{ alignItems: 'flex-end' }}>
              <Text style={s.lbl}>{labels.time}</Text>
              <Text style={s.clock}>{values.clock}</Text>
            </View>
          </View>
          <View style={s.tiles}>
            <Tile label={values.rateLabel} value={values.rate} unit={values.rateUnit} />
            <Tile label={values.avgRateLabel} value={values.avgRate} unit={values.rateUnit} />
            <Tile label={labels.climb} value={values.climb} unit="m" />
          </View>

          {detent === 'large' && (
            <Animated.View entering={reduceMotion ? undefined : FadeIn.duration(200)} exiting={reduceMotion ? undefined : FadeOut.duration(120)} style={s.more}>
              {splits.length > 0 && <Text style={[s.lbl, { marginBottom: 8 }]}>{labels.splits}</Text>}
              {splits.map(sp => (
                <View key={sp.km} style={s.splitRow}>
                  <Text style={s.splitKm}>km {sp.km}</Text>
                  <View style={s.splitTrack}>
                    <View style={[s.splitBar, { width: `${Math.round(sp.share * 100)}%`, backgroundColor: sp.best ? PACE_BAND_COLORS.fast : ACCENT }]} />
                  </View>
                  <Text style={[s.splitVal, sp.best && { color: PACE_BAND_COLORS.fast }]}>{sp.text}</Text>
                </View>
              ))}
              <Text style={s.running}>{labels.kmRunning.replace('{km}', String(nextKm))}</Text>
              <View style={s.legend}>
                {(['easy', 'steady', 'fast'] as const).map(b => <View key={b} style={[s.legendDot, { backgroundColor: PACE_BAND_COLORS[b] }]} />)}
                <Text style={s.legendText}>{labels.bands}</Text>
              </View>
              {info ? <Text style={s.info}>{info}</Text> : null}
            </Animated.View>
          )}
          {warning ? <Text style={s.warn}>{warning}</Text> : null}

          <View style={s.controls}>
            <PauseButton paused={paused} onPress={onTogglePause} labels={labels} size={62} />
            <HoldToConfirmPill label={labels.holdToEnd} onConfirm={onEnd} testID="zughund-hold-end" />
          </View>
        </>
      )}
    </GlassDetentSheet>
  );
}

function SmallValue({ label, value, testID }: { label: string; value: string; testID?: string }) {
  return (
    <View style={{ flex: 1 }}>
      <Text style={s.lbl} numberOfLines={1}>{label}</Text>
      <Text style={s.smallVal} testID={testID} numberOfLines={1} adjustsFontSizeToFit>{value}</Text>
    </View>
  );
}

function Tile({ label, value, unit }: { label: string; value: string; unit: string }) {
  return (
    <View style={s.tile}>
      <Text style={s.lbl} numberOfLines={1}>{label}</Text>
      <Text style={s.tileVal} numberOfLines={1} adjustsFontSizeToFit>
        {value}{value !== '–' ? <Text style={s.tileUnit}> {unit}</Text> : null}
      </Text>
    </View>
  );
}

function PauseButton({ paused, onPress, labels, size }: { paused: boolean; onPress: () => void; labels: LiveSheetLabels; size: number }) {
  return (
    <TouchableOpacity accessibilityRole="button" accessibilityLabel={paused ? labels.resume : labels.pause} onPress={onPress} activeOpacity={0.8}
      style={[s.pause, { width: size, height: size, borderRadius: size / 2 }, paused && s.pauseResume]} testID="zughund-pause">
      <Ionicons name={paused ? 'play' : 'pause'} size={size > 56 ? 24 : 21} color="#04110F" />
    </TouchableOpacity>
  );
}

const s = StyleSheet.create({
  lbl: { color: '#93a5a0', fontSize: 10.5, fontWeight: '800', letterSpacing: 1.2, textTransform: 'uppercase' },
  smallRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingBottom: 2 },
  smallVal: { color: '#fff', fontSize: 26, fontWeight: '800', fontVariant: ['tabular-nums'] },
  pausedTag: { color: '#FFB800', fontSize: 13, fontWeight: '800', marginBottom: 2 },
  heroRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 10 },
  hero: { color: '#fff', fontSize: 64, lineHeight: 68, fontWeight: '800', letterSpacing: -1, fontVariant: ['tabular-nums'] },
  heroUnit: { color: '#a9bbb6', fontSize: 24, fontWeight: '700', letterSpacing: 0 },
  clock: { color: '#fff', fontSize: 30, fontWeight: '800', fontVariant: ['tabular-nums'] },
  tiles: { flexDirection: 'row', gap: 7, marginTop: 12 },
  tile: { flex: 1, backgroundColor: 'rgba(255,255,255,0.07)', borderRadius: 16, borderWidth: 1, borderColor: 'rgba(255,255,255,0.06)', paddingHorizontal: 11, paddingVertical: 9 },
  tileVal: { color: '#fff', fontSize: 21, fontWeight: '800', marginTop: 2, fontVariant: ['tabular-nums'] },
  tileUnit: { color: '#a9bbb6', fontSize: 11, fontWeight: '700' },
  more: { marginTop: 14 },
  splitRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 7 },
  splitKm: { color: '#a9bbb6', fontSize: 13.5, width: 40 },
  splitTrack: { flex: 1, height: 10, borderRadius: 5, backgroundColor: 'rgba(255,255,255,0.07)', overflow: 'hidden' },
  splitBar: { height: '100%', borderRadius: 5 },
  splitVal: { color: '#fff', fontSize: 14, fontWeight: '800', width: 44, textAlign: 'right', fontVariant: ['tabular-nums'] },
  running: { color: '#7d8a87', fontSize: 12.5, marginTop: 2 },
  legend: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 10 },
  legendDot: { width: 10, height: 10, borderRadius: 5 },
  legendText: { color: '#a9bbb6', fontSize: 12, marginLeft: 4, flex: 1 },
  info: { color: '#cfe0db', fontSize: 13, marginTop: 10, lineHeight: 18 },
  warn: { color: '#FFB800', fontSize: 12.5, marginTop: 10, lineHeight: 17 },
  controls: { flexDirection: 'row', gap: 10, marginTop: 14 },
  pause: { backgroundColor: ACCENT, alignItems: 'center', justifyContent: 'center' },
  pauseResume: { backgroundColor: '#FFB800' },
});
