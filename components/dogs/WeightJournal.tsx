import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, TouchableOpacity, useWindowDimensions, View } from 'react-native';
import Svg, { Circle, Line, Path, Text as SvgText } from 'react-native-svg';
import { Ionicons } from '@expo/vector-icons';
import { C } from '@/constants/colors';
import { useT, type TranslationKey } from '@/i18n';
import { formatDate, formatNumber } from '@/i18n/format';
import { fromISODate } from '@/features/dogs/dateInput';
import { journalMeasurements, previousMeasurements, strongWeightLoss, weightChart, weightDay, weightPeriodChange, weightSeries, weightTrendLine, type WeightMeasurement, type WeightPeriod } from '@/features/dogs/weightJournal';
import { WeightLossNotice } from '@/components/dogs/WeightLossNotice';
import type { DogHealthEntryRow } from '@/services/dogHub';

const PERIODS: { value: WeightPeriod; label: TranslationKey }[] = [
  { value: 'month', label: 'weightJournal.month' }, { value: 'quarter', label: 'weightJournal.quarter' },
  { value: 'year', label: 'weightJournal.year' }, { value: 'all', label: 'journal.period.all' },
];

export function WeightJournal({ entries, profileWeight, isOwner, onAdd, onEdit, dogName, lossPlanned, onLossPlanned, onVet }: {
  entries: DogHealthEntryRow[]; profileWeight: number | null; isOwner: boolean;
  onAdd: () => void; onEdit: (entry: WeightMeasurement) => void;
  dogName: string; lossPlanned: boolean; onLossPlanned: (planned: boolean) => void; onVet: () => void;
}) {
  const { t, locale } = useT();
  const { fontScale } = useWindowDimensions();
  const [period, setPeriod] = useState<WeightPeriod>('quarter');
  const [all, setAll] = useState(false);
  const [width, setWidth] = useState(280);
  const [selected, setSelected] = useState<string | null>(null);
  const measurements = useMemo(() => journalMeasurements(entries), [entries]);
  const series = weightSeries(measurements, period);
  const scale = Math.max(1, Math.min(fontScale, 2));
  const height = 200 + (scale - 1) * 90;
  const chart = weightChart(series, width, height, scale);
  const latest = measurements.at(-1), previous = measurements.at(-2);
  const current = latest?.weight_kg ?? (typeof profileWeight === 'number' && Number.isFinite(profileWeight) ? profileWeight : null);
  const number = (value: number) => formatNumber(value, { minimumFractionDigits: 1, maximumFractionDigits: 3 }, locale);
  const date = (value: string, short = false) => {
    const local = fromISODate(value);
    return local && weightDay(value) !== null ? formatDate(local, { day: 'numeric', month: short ? 'short' : 'long', ...(short ? {} : { year: 'numeric' }) }, locale) : value;
  };
  const rows = measurements.slice().reverse();
  const firstPoint = series[0], lastPoint = series.at(-1);
  const graphLabel = firstPoint && lastPoint ? t('weightJournal.chartSummary', {
    count: series.length, firstDate: date(firstPoint.entry.entry_date), firstWeight: number(firstPoint.entry.weight_kg),
    lastDate: date(lastPoint.entry.entry_date), lastWeight: number(lastPoint.entry.weight_kg),
  }) : t('weightJournal.noPeriod');
  const signed = (value: number, digits = 3) => `${value < 0 ? '−' : value > 0 ? '+' : ''}${formatNumber(Math.abs(value), { minimumFractionDigits: 1, maximumFractionDigits: digits }, locale)}`;
  const arrow = (value: number) => value > 0 ? '↗' : value < 0 ? '↘' : '→';
  // Veränderung im gewählten Zeitraum (erste bis letzte Messung). Mit weniger als zwei
  // Messtagen im Zeitraum bleibt die bisherige Anzeige «zur vorherigen Messung».
  const periodChange = weightPeriodChange(series);
  const delta = latest && previous ? latest.weight_kg - previous.weight_kg : null;
  const deltaText = delta === null ? null : `${signed(delta)} kg`;
  const periodLabel = periodChange ? (period === 'all' ? t('weightJournal.in.all', { date: date(periodChange.from.entry_date, true) }) : t(`weightJournal.in.${period}`)) : '';
  const percentText = periodChange?.percent != null ? `${signed(periodChange.percent, 1)}\u00a0%` : null;
  const previousById = useMemo(() => previousMeasurements(measurements), [measurements]);
  const trendLine = chart ? weightTrendLine(chart.points) : null;
  const selectedPoint = chart?.points.find(point => point.entry.id === selected) ?? null;
  const selectedPrevious = selectedPoint ? previousById.get(selectedPoint.entry.id) : undefined;
  const loss = strongWeightLoss(measurements);

  return <View style={s.journal}>
    <View style={s.current}>
      <View style={s.summary}>
        {current === null ? <Text style={s.empty}>{t('health.uxNoWeight')}</Text> : <Text style={s.value}>{number(current)} <Text style={s.unit}>kg</Text></Text>}
        <Text style={s.caption}>{latest ? date(latest.entry_date) : current !== null ? t('weightJournal.profileValue') : t('weightJournal.noMeasurements')}</Text>
      </View>
      {periodChange ? <View style={s.change} accessible accessibilityLabel={t('weightJournal.changeA11y', { value: signed(periodChange.delta), percent: percentText ? signed(periodChange.percent!, 1) : '—', period: periodLabel })}>
        <Text style={s.delta}>{arrow(periodChange.delta)} {signed(periodChange.delta)} kg{percentText ? ` · ${percentText}` : ''}</Text>
        <Text style={s.caption}>{periodLabel}</Text>
        {periodChange.perMonth !== null ? <Text style={s.caption}>{t('weightJournal.perMonth', { value: signed(periodChange.perMonth, 1) })}</Text> : null}
      </View> : deltaText && previous ? <View style={s.change}><Text style={s.delta}>{deltaText}</Text><Text style={s.caption}>{t('weightJournal.since', { date: date(previous.entry_date, true) })}</Text></View> : null}
    </View>
    {loss ? <WeightLossNotice loss={loss} dogName={dogName} isOwner={isOwner} planned={lossPlanned} onPlanned={onLossPlanned} onVet={onVet} /> : null}
    <View style={s.periods} accessibilityRole="tablist">
      {PERIODS.map(item => <TouchableOpacity key={item.value} accessibilityRole="tab" accessibilityLabel={t(item.label)} accessibilityState={{ selected: period === item.value }} onPress={() => setPeriod(item.value)} style={[s.period, fontScale > 1.4 && s.largePeriod, period === item.value && s.selected]}>
        <Text style={[s.periodText, period === item.value && s.selectedText]}>{t(item.label)}</Text>
      </TouchableOpacity>)}
    </View>
    <View onLayout={event => { const next = event.nativeEvent.layout.width; if (next > 0 && next !== width) setWidth(next); }}>
      {chart ? <View><View accessible accessibilityRole="image" accessibilityLabel={graphLabel}>
        <Svg width="100%" height={height} viewBox={`0 0 ${width} ${height}`} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          {chart.ticks.map((tick, index) => <ViewlessTick key={index} {...tick} left={chart.left} right={chart.right} fontSize={11 * scale} label={number(tick.value)} />)}
          {trendLine ? <Line {...trendLine} stroke={C.trackText} strokeOpacity={0.45} strokeWidth={1.5} strokeDasharray="6 5" /> : null}
          {chart.points.length > 1 ? <Path d={chart.path} fill="none" stroke={C.trackPrimary} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" /> : null}
          {chart.points.map(point => <Circle key={point.entry.id} cx={point.x} cy={point.y} r={3} fill={C.trackPrimary} />)}
          {selectedPoint ? <Circle cx={selectedPoint.x} cy={selectedPoint.y} r={6} fill="none" stroke={C.trackPrimary} strokeWidth={2} /> : null}
          {chart.points.length ? <SvgText x={chart.left} y={height - 5} fill={C.trackTextSec} fontSize={11 * scale}>{date(chart.points[0].entry.entry_date, true)}</SvgText> : null}
          {chart.points.length > 1 && firstPoint?.day !== lastPoint?.day ? <SvgText x={chart.right} y={height - 5} textAnchor="end" fill={C.trackTextSec} fontSize={11 * scale}>{date(chart.points[chart.points.length - 1].entry.entry_date, true)}</SvgText> : null}
        </Svg></View>
        {chart.points.map(point => <Pressable key={`hit-${point.entry.id}`} onPress={() => setSelected(current => current === point.entry.id ? null : point.entry.id)} accessibilityRole="button"
          accessibilityLabel={t('weightJournal.pointA11y', { date: date(point.entry.entry_date), weight: number(point.entry.weight_kg), change: previousById.get(point.entry.id) ? signed(point.entry.weight_kg - previousById.get(point.entry.id)!.weight_kg) : '—' })}
          style={[s.hit, { left: `${(point.x - 22) / width * 100}%`, top: point.y - 22 }]} />)}
        {selectedPoint ? <View pointerEvents="none" style={[s.tip, { left: `${Math.min(Math.max(selectedPoint.x - 70, 0), width - 140) / width * 100}%`, top: selectedPoint.y + (selectedPoint.y > height / 2 ? -62 : 12) }]}>
          <Text style={s.tipValue}>{number(selectedPoint.entry.weight_kg)} kg</Text>
          <Text style={s.tipCaption}>{date(selectedPoint.entry.entry_date, true)}{selectedPrevious ? ` · ${signed(selectedPoint.entry.weight_kg - selectedPrevious.weight_kg)} kg` : ''}</Text>
        </View> : null}
      </View> : <Text style={s.chartEmpty}>{t(measurements.length ? 'weightJournal.noPeriod' : 'weightJournal.noMeasurements')}</Text>}
    </View>
    <Text style={s.caption}>{t('weightJournal.chartUnit')}{trendLine ? ` · – – ${t('weightJournal.trendLine')}` : ''}{chart && chart.points.length > 1 ? ` · ${t('weightJournal.pointHint')}` : ''}</Text>
    <View style={s.historyHeader}>
      <Text accessibilityRole="header" style={s.historyTitle}>{t('weightJournal.measurements')}</Text>
      {rows.length > 3 ? <TouchableOpacity accessibilityRole="button" onPress={() => setAll(value => !value)} style={s.textButton}><Text style={s.link}>{t(all ? 'health.uxShowLess' : 'weightJournal.showAll', { count: rows.length })}</Text></TouchableOpacity> : null}
    </View>
    {(all ? rows : rows.slice(0, 3)).map(entry => {
      const before = previousById.get(entry.id);
      const change = before ? entry.weight_kg - before.weight_kg : null;
      const content = <><View style={s.rowCopy}><Text style={s.date}>{date(entry.entry_date)}</Text>{isOwner && entry.note ? <Text style={s.caption}>{entry.note}</Text> : null}</View><View style={s.rowValue}><Text style={s.measurement}>{number(entry.weight_kg)} kg</Text><Text style={s.rowChange}>{change === null ? t('weightJournal.firstMeasurement') : `${arrow(change)} ${signed(change)}`}</Text>{isOwner ? <Ionicons name="chevron-forward" size={16} color={C.trackTextSec} /> : null}</View></>;
      return isOwner ? <TouchableOpacity key={entry.id} style={s.row} accessibilityRole="button" accessibilityLabel={t('weightJournal.editMeasurement', { date: date(entry.entry_date), weight: number(entry.weight_kg) })} onPress={() => onEdit(entry)}>{content}</TouchableOpacity> : <View key={entry.id} style={s.row}>{content}</View>;
    })}
    {!rows.length ? <Text style={s.emptyHistory}>{t('weightJournal.noMeasurements')}</Text> : null}
    {isOwner ? <TouchableOpacity accessibilityRole="button" style={s.add} onPress={onAdd}><Text style={s.addText}>{t('weightJournal.add')}</Text></TouchableOpacity> : null}
  </View>;
}

function ViewlessTick({ y, left, right, fontSize, label }: { y: number; value: number; left: number; right: number; fontSize: number; label: string }) {
  return <><Line x1={left} y1={y} x2={right} y2={y} stroke={C.borderLight} strokeWidth={1} /><SvgText x={left - 7} y={y + 4} textAnchor="end" fill={C.trackTextSec} fontSize={fontSize}>{label}</SvgText></>;
}

const s = StyleSheet.create({
  journal: { paddingHorizontal: 8, paddingTop: 16, gap: 10 },
  current: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'flex-end', gap: 12, marginBottom: 10 },
  summary: { flexShrink: 1 }, value: { color: C.trackText, fontSize: 38, fontWeight: '600', fontVariant: ['tabular-nums'] },
  unit: { fontSize: 20, fontWeight: '400' }, caption: { color: C.trackTextSec, fontSize: 13, lineHeight: 20 },
  change: { alignItems: 'flex-end', flexShrink: 1 }, delta: { color: C.trackText, fontSize: 16, fontVariant: ['tabular-nums'] },
  periods: { flexDirection: 'row', flexWrap: 'wrap', borderBottomWidth: 1, borderColor: C.borderLight },
  period: { width: '25%', minHeight: 48, paddingHorizontal: 3, paddingVertical: 12, alignItems: 'center', justifyContent: 'center', borderBottomWidth: 2, borderBottomColor: 'transparent' },
  largePeriod: { width: '50%' }, selected: { borderBottomColor: C.trackPrimary },
  periodText: { color: C.trackTextSec, fontSize: 13, textAlign: 'center' }, selectedText: { color: C.trackText, fontWeight: '600' },
  chartEmpty: { color: C.trackTextSec, fontSize: 15, paddingVertical: 54, textAlign: 'center' },
  historyHeader: { borderTopWidth: 1, borderColor: C.borderLight, marginTop: 14, paddingTop: 8, flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  historyTitle: { color: C.trackText, fontSize: 16, fontWeight: '600' }, textButton: { minHeight: 44, justifyContent: 'center' },
  link: { color: C.trackPrimary, fontSize: 14 }, row: { minHeight: 64, paddingVertical: 14, borderBottomWidth: 1, borderColor: C.borderLight, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  rowCopy: { flexShrink: 1 }, date: { color: C.trackText, fontSize: 15 }, rowValue: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  measurement: { color: C.trackText, fontSize: 16, fontVariant: ['tabular-nums'] },
  rowChange: { color: C.trackTextSec, fontSize: 13, minWidth: 64, textAlign: 'right', fontVariant: ['tabular-nums'] },
  hit: { position: 'absolute', width: 44, height: 44, marginLeft: 0 },
  tip: { position: 'absolute', width: 140, backgroundColor: C.trackCardAlt, borderRadius: 10, borderWidth: 1, borderColor: C.borderLight, paddingHorizontal: 10, paddingVertical: 6 },
  tipValue: { color: C.trackText, fontSize: 14, fontWeight: '700', fontVariant: ['tabular-nums'] },
  tipCaption: { color: C.trackTextSec, fontSize: 12, fontVariant: ['tabular-nums'] },
  empty: { color: C.trackText, fontSize: 20 }, emptyHistory: { color: C.trackTextSec, fontSize: 15, paddingVertical: 16 },
  add: { minHeight: 50, marginTop: 16, borderRadius: 11, backgroundColor: C.trackPrimary, padding: 14, alignItems: 'center', justifyContent: 'center' },
  addText: { color: C.accentText, fontSize: 16, fontWeight: '600', textAlign: 'center' },
});
