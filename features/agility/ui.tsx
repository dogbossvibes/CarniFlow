import { useEffect } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Svg, { Circle, Line, Polyline, Text as SvgText } from 'react-native-svg';
import { useVideoPlayer, VideoView } from 'expo-video';
import { C } from '@/constants/colors';
import { useSignedUrl } from '@/hooks/useSignedUrl';
import { tapHaptic } from '@/lib/haptics';
import { useAgilityT } from './i18n';
import {
  RUN_MODES, bestRun, formatRunTime, formatTenths, isClean, type AgilityRun, type FaultSpotCount, type RunMode, type WeekBest,
} from './model';

// Bausteine der Agility-Ansichten (Läufe-Liste, Kennzahlen, Bestzeit-Verlauf, Fehlerorte).

export const FAULT_RED = '#FF6B6B';
export const REFUSAL_ORANGE = '#FFB547';
export const WEAVE_BLUE = '#7E97B8';
const BAR = '#FF8A6B';

/** «Wippe», «Tunnel (Verweigerung)», «Slalom-Fehler»: kurz genug für eine Zeile. */
export function useHotspotLabel() {
  const t = useAgilityT();
  return (h: Pick<FaultSpotCount, 'spot' | 'kind'>) => (h.kind === 'weave' ? t('weave')
    : h.kind === 'refusal' ? t('spotRefusal', { spot: t(`spot.${h.spot}`) }) : t(`spot.${h.spot}`));
}

/** Kurze Beschreibung eines Laufs: «1 Fehler · Wippe» oder «fehlerfrei · Bestzeit». */
export function useRunDetail() {
  const t = useAgilityT();
  return (run: AgilityRun, isBest: boolean): { text: string; clean: boolean } => {
    if (run.disqualified) return { text: t('dq'), clean: false };
    if (isClean(run)) return { text: isBest ? t('cleanBest') : t('clean'), clean: true };
    const parts: string[] = [];
    if (run.faults) parts.push(t('faultsN', { count: run.faults }));
    if (run.refusals) parts.push(t('refusalsN', { count: run.refusals }));
    if (run.weaveFaults) parts.push(t('weaveN', { count: run.weaveFaults }));
    const spots = [...new Set(run.marks.map(m => m.spot).filter(Boolean))].slice(0, 2).map(s => t(`spot.${s}`));
    return { text: [parts.join(', '), ...spots].join(' · '), clean: false };
  };
}

interface RunsCardProps {
  runs: readonly AgilityRun[];
  locale: string;
  onPressRun?: (run: AgilityRun, index: number) => void;
  testID?: string;
}

export function RunsCard({ runs, locale, onPressRun, testID }: RunsCardProps) {
  const t = useAgilityT();
  const detail = useRunDetail();
  const best = bestRun(runs);
  const clean = runs.filter(isClean).length;
  return (
    <View style={s.card} testID={testID}>
      <View style={s.cardHead}>
        <Text style={s.cardTitle}>{t('runsTitle')}</Text>
        <Text style={s.muted}>{t('runsMeta', { runs: runs.length, clean })}</Text>
      </View>
      {runs.map((r, i) => {
        const isBest = best?.id === r.id;
        const d = detail(r, isBest);
        return (
          <TouchableOpacity key={r.id} accessibilityRole={onPressRun ? 'button' : undefined} disabled={!onPressRun}
            accessibilityLabel={`${t('resultTitle', { n: i + 1 })}, ${formatRunTime(r.timeMs, locale)} ${t('sec')}, ${d.text}`}
            onPress={() => onPressRun?.(r, i)} style={[s.run, i > 0 && s.runBorder]} activeOpacity={0.7}>
            <View style={[s.rn, isBest && s.rnBest]}><Text style={[s.rnTxt, isBest && { color: C.accent }]}>{i + 1}</Text></View>
            <Text style={s.rt}>{formatRunTime(r.timeMs, locale)}</Text>
            <Text style={[s.rf, d.clean && s.ok]} numberOfLines={2}>{d.text}</Text>
            {r.videoUrl ? (
              <View style={s.vid} accessibilityLabel={t('hasVideo')}><Ionicons name="play" size={14} color={C.white} /></View>
            ) : <View style={[s.vid, s.vidEmpty]} />}
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

export function KpiRow({ items }: { items: { value: string; label: string; accent?: boolean }[] }) {
  return (
    <View style={s.kpis}>
      {items.map(k => (
        <View key={k.label} style={s.kpi}>
          <Text style={[s.kpiValue, k.accent && { color: C.accent }]} numberOfLines={1} adjustsFontSizeToFit>{k.value}</Text>
          <Text style={s.kpiLabel}>{k.label}</Text>
        </View>
      ))}
    </View>
  );
}

/** Bestzeit je Woche als Linie. Schnellere Zeit = tiefer (wie im Mockup: die Linie fällt, wenn der Hund schneller wird). */
export function WeekChart({ weeks, locale, width = 300 }: { weeks: readonly WeekBest[]; locale: string; width?: number }) {
  const t = useAgilityT();
  if (weeks.length === 0) return null;
  const h = 130; const top = 26; const bottom = 100; const pad = 24;
  const vals = weeks.map(w => w.bestMs);
  const max = Math.max(...vals); const min = Math.min(...vals);
  const x = (i: number) => (weeks.length === 1 ? width / 2 : pad + (i * (width - 2 * pad)) / (weeks.length - 1));
  const y = (v: number) => (max === min ? (top + bottom) / 2 : top + ((max - v) / (max - min)) * (bottom - top));
  const pts = weeks.map((w, i) => `${x(i)},${y(w.bestMs)}`).join(' ');
  return (
    <Svg width={width} height={h} accessibilityLabel={t('bestPerWeek')}>
      <Line x1={0} y1={bottom + 8} x2={width} y2={bottom + 8} stroke="#23252a" />
      {weeks.length > 1 && <Polyline points={pts} fill="none" stroke={C.accent} strokeWidth={3} strokeLinejoin="round" />}
      {weeks.map((w, i) => (
        <Circle key={w.weekStart} cx={x(i)} cy={y(w.bestMs)} r={i === weeks.length - 1 ? 6 : 5} fill={C.accent} />
      ))}
      {weeks.map((w, i) => (
        <SvgText key={`v${w.weekStart}`} x={x(i)} y={y(w.bestMs) - 11} fill="#c9cdd3" fontSize={11} textAnchor="middle">
          {formatTenths(w.bestMs, locale)}
        </SvgText>
      ))}
      {weeks.map((w, i) => (
        <SvgText key={`k${w.weekStart}`} x={x(i)} y={h - 4} fill={C.textMuted} fontSize={11} textAnchor="middle">{t('weekShort', { n: w.week })}</SvgText>
      ))}
    </Svg>
  );
}

export function HotspotBars({ hotspots }: { hotspots: readonly FaultSpotCount[] }) {
  const label = useHotspotLabel();
  const max = Math.max(1, ...hotspots.map(h => h.count));
  return (
    <View style={{ gap: 12, marginTop: 8 }}>
      {hotspots.map(h => (
        <View key={`${h.spot}:${h.kind}`} accessible accessibilityLabel={`${label(h)}: ${h.count}`}>
          <Text style={s.barLabel}>{label(h)}</Text>
          <View style={s.bar}>
            <View style={s.barTrack}><View style={[s.barFill, { width: `${Math.max(6, (h.count / max) * 100)}%` }]} /></View>
            <Text style={s.barValue}>{h.count}</Text>
          </View>
        </View>
      ))}
    </View>
  );
}

/** Video eines Laufs abspielen (privater Speicher → signierte URL). */
export function RunVideo({ url }: { url: string }) {
  const signed = useSignedUrl(url);
  const player = useVideoPlayer(signed, p => { p.loop = false; });
  useEffect(() => { if (signed) player.replace(signed); }, [signed, player]);
  return <VideoView player={player} style={s.video} contentFit="contain" nativeControls />;
}

export function ModeChips({ mode, onChange }: { mode: RunMode; onChange: (m: RunMode) => void }) {
  const t = useAgilityT();
  return (
    <View style={s.chips} accessibilityRole="radiogroup">
      {RUN_MODES.map(m => (
        <TouchableOpacity key={m} accessibilityRole="radio" accessibilityState={{ checked: m === mode }}
          style={[s.chip, m === mode && s.chipOn]} onPress={() => { tapHaptic(); onChange(m); }}>
          <Text style={[s.chipTxt, m === mode && s.chipTxtOn]}>{t(`mode.${m}`)}</Text>
        </TouchableOpacity>
      ))}
    </View>
  );
}

export const agilityStyles = StyleSheet.create({
  card: { backgroundColor: C.card, borderRadius: 18, borderWidth: 1, borderColor: C.border, padding: 14, marginBottom: 12 },
  cardTitle: { color: C.white, fontSize: 16, fontWeight: '800' },
  muted: { color: C.textMuted, fontSize: 13 },
});

const s = StyleSheet.create({
  ...agilityStyles,
  cardHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 },
  run: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 11, minHeight: 52 },
  runBorder: { borderTopWidth: 1, borderTopColor: C.border },
  rn: { width: 30, height: 30, borderRadius: 10, backgroundColor: C.cardAlt, alignItems: 'center', justifyContent: 'center' },
  rnBest: { backgroundColor: C.accentDim },
  rnTxt: { color: C.textMuted, fontWeight: '800', fontSize: 14 },
  rt: { color: C.white, fontSize: 20, fontWeight: '800', fontVariant: ['tabular-nums'], minWidth: 76 },
  rf: { flex: 1, color: '#c9cdd3', fontSize: 13 },
  ok: { color: C.accent, fontWeight: '700' },
  vid: { width: 40, height: 28, borderRadius: 7, backgroundColor: '#2d3440', alignItems: 'center', justifyContent: 'center' },
  vidEmpty: { backgroundColor: 'transparent' },
  kpis: { flexDirection: 'row', gap: 8, marginBottom: 12 },
  kpi: { flex: 1, backgroundColor: C.card, borderRadius: 16, borderWidth: 1, borderColor: C.border, paddingVertical: 12, paddingHorizontal: 10 },
  kpiValue: { color: C.white, fontSize: 22, fontWeight: '800' },
  kpiLabel: { color: C.textMuted, fontSize: 12, marginTop: 2 },
  bar: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  barLabel: { color: '#d6d9de', fontSize: 14, marginBottom: 4 },
  barTrack: { flex: 1, height: 10, borderRadius: 6, backgroundColor: C.cardAlt, overflow: 'hidden' },
  barFill: { height: '100%', borderRadius: 6, backgroundColor: BAR },
  barValue: { width: 28, textAlign: 'right', color: C.textMuted, fontSize: 13 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { minHeight: 40, justifyContent: 'center', paddingHorizontal: 12, borderRadius: 999, borderWidth: 1, borderColor: C.borderLight, backgroundColor: C.cardAlt },
  chipOn: { backgroundColor: C.accentDim, borderColor: C.accent },
  chipTxt: { color: '#d6d9de', fontSize: 14 },
  chipTxtOn: { color: C.accent, fontWeight: '700' },
  video: { width: '100%', aspectRatio: 16 / 9, borderRadius: 14, backgroundColor: '#000' },
});
