import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, TouchableOpacity, useWindowDimensions, View } from 'react-native';
import Svg, { Circle, Line, Path, Rect, Text as SvgText } from 'react-native-svg';
import { bodyConditionGroup, comfortStatus, trainingWeeks } from '@/features/dogs/bodyCondition';
import type { BodyConditionScore, WeightBodyData } from '@/services/weightBodyService';
import { Ionicons } from '@expo/vector-icons';
import { C } from '@/constants/colors';
import { useT, type TranslationKey } from '@/i18n';
import { formatDate, formatNumber } from '@/i18n/format';
import { fromISODate } from '@/features/dogs/dateInput';
import { journalMeasurements, previousMeasurements, strongWeightLoss, weightChart, weightDay, weightPeriodChange, weightSeries, weightTrendLine, type WeightMeasurement, type WeightPeriod } from '@/features/dogs/weightJournal';
import { WeightLossNotice } from '@/components/dogs/WeightLossNotice';
import { PUPPY_SIZE_RANGES, PUPPY_SOURCE, PUPPY_STUDY_BREED_KG, hasPuppyCurve, puppyCurveRelevant, puppyGrowthBand, puppyGrowthStatus, type PuppySex } from '@/features/dogs/puppyGrowth';
import type { DogHealthEntryRow } from '@/services/dogHub';

const PERIODS: { value: WeightPeriod; label: TranslationKey }[] = [
  { value: 'month', label: 'weightJournal.month' }, { value: 'quarter', label: 'weightJournal.quarter' },
  { value: 'year', label: 'weightJournal.year' }, { value: 'all', label: 'journal.period.all' },
];

export function WeightJournal({ entries, profileWeight, isOwner, onAdd, onEdit, dogName, lossPlanned, onLossPlanned, onVet, body, training = [], onComfort, onAddScore, onEditScore, birthDate = null, sex = null, onSizeClass }: {
  entries: DogHealthEntryRow[]; profileWeight: number | null; isOwner: boolean;
  onAdd: () => void; onEdit: (entry: WeightMeasurement) => void;
  dogName: string; lossPlanned: boolean; onLossPlanned: (planned: boolean) => void; onVet: () => void;
  /** Teil 2: Wohlfühlbereich, Körperzustand, Training. Ohne (oder nicht verfügbar) bleibt alles wie Teil 1. */
  body?: WeightBodyData; training?: { date: string; minutes: number }[];
  onComfort?: () => void; onAddScore?: () => void; onEditScore?: (score: BodyConditionScore) => void;
  /** G: Welpenkurve braucht Geburtsdatum, Geschlecht (optional) und die gewählte Endgrösse. */
  birthDate?: string | null; sex?: PuppySex; onSizeClass?: () => void;
}) {
  const { t, locale } = useT();
  const { fontScale } = useWindowDimensions();
  const [period, setPeriod] = useState<WeightPeriod>('quarter');
  const [all, setAll] = useState(false);
  const [width, setWidth] = useState(280);
  const [selected, setSelected] = useState<string | null>(null);
  const [today] = useState(() => Date.now());
  const measurements = useMemo(() => journalMeasurements(entries), [entries]);
  const series = weightSeries(measurements, period);
  const scale = Math.max(1, Math.min(fontScale, 2));
  const height = 200 + (scale - 1) * 90;
  const settings = body?.available ? body.settings : null;
  const comfortMin = settings?.comfort_min_kg ?? null, comfortMax = settings?.comfort_max_kg ?? null;
  const sizeClass = settings?.adult_size_class ?? null;
  const growthBand = series.length > 1 ? puppyGrowthBand(birthDate, sizeClass, sex, series[0].day, series[series.length - 1].day) : [];
  // Solange das Wachstumsband sichtbar ist, bleibt der (für Erwachsene gedachte) Wohlfühlbereich aus der Kurve draussen.
  const showComfortBand = growthBand.length < 2 && (comfortMin !== null || comfortMax !== null);
  const chart = weightChart(series, width, height, scale, showComfortBand ? { min: comfortMin, max: comfortMax } : null, growthBand);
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
  const kg = (value: number) => formatNumber(value, { minimumFractionDigits: 1, maximumFractionDigits: 2 }, locale);
  const rangeText = comfortMin !== null && comfortMax !== null ? `${kg(comfortMin)} – ${kg(comfortMax)}` : comfortMin !== null ? `≥ ${kg(comfortMin)}` : comfortMax !== null ? `≤ ${kg(comfortMax)}` : '';
  const comfort = comfortStatus(latest?.weight_kg ?? null, comfortMin, comfortMax);
  const scores = body?.available ? body.scores : [];
  const latestScore = scores.at(-1);
  const scoreIdeal = (score: number) => bodyConditionGroup(score) === 'ideal';
  const scoreDots = chart ? scores.flatMap(score => { const day = weightDay(score.scored_on); return day !== null && day >= chart.firstDay && day <= chart.lastDay ? [{ score, x: chart.xOfDay(day) }] : []; }) : [];
  const weeks = chart && chart.lastDay > chart.firstDay ? trainingWeeks(training, chart.firstDay, chart.lastDay) : [];
  const maxHours = Math.max(0, ...weeks.map(week => week.hours));
  const showTraining = isOwner && maxHours > 0;
  const puppyYoung = body?.available ? puppyCurveRelevant(birthDate, today) : false;
  const growthState = body?.available ? puppyGrowthStatus(birthDate, sizeClass, sex, latest) : null;
  const sizeRange = sizeClass ? PUPPY_SIZE_RANGES[sizeClass] : null;
  const whole = (value: number) => formatNumber(value, { maximumFractionDigits: 1 }, locale);
  const sizeText = sizeRange ? sizeRange.min === null ? `< ${whole(sizeRange.max!)} kg` : sizeRange.max === null ? `> ${whole(sizeRange.min)} kg` : `${whole(sizeRange.min)}–${whole(sizeRange.max)} kg` : '';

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
    {puppyYoung && (growthState || (isOwner && onSizeClass)) ? <View style={s.pills}>
      {growthState ? <View style={[s.pill, growthState === 'below' || growthState === 'above' ? s.pillWarn : s.pillOk]}><Text style={[s.pillText, growthState === 'below' || growthState === 'above' ? s.pillWarnText : s.pillOkText]}>{growthState === 'typical' ? `✓ ${t('weightJournal.growth.state.typical')}` : t(`weightJournal.growth.state.${growthState}`)}</Text></View> : null}
      {isOwner && onSizeClass ? <TouchableOpacity accessibilityRole="button" onPress={onSizeClass} style={s.textButton}><Text style={s.link}>{t(sizeClass ? 'weightJournal.growth.change' : 'weightJournal.growth.set')}</Text></TouchableOpacity> : null}
    </View> : null}
    {body?.available && (comfort || latestScore || (isOwner && !puppyYoung)) ? <View style={s.pills}>
      {comfort ? <View style={[s.pill, comfort.state === 'in' ? s.pillOk : s.pillWarn]}><Text style={[s.pillText, comfort.state === 'in' ? s.pillOkText : s.pillWarnText]}>
        {comfort.state === 'in' ? `✓ ${t('weightJournal.comfort.in', { range: rangeText })}` : t(`weightJournal.comfort.${comfort.state}`, { difference: kg(comfort.difference), range: rangeText })}
      </Text></View> : null}
      {isOwner && onComfort && !(puppyYoung && comfortMin === null && comfortMax === null) ? <TouchableOpacity accessibilityRole="button" onPress={onComfort} style={s.textButton}><Text style={s.link}>{t(comfortMin !== null || comfortMax !== null ? 'weightJournal.comfort.edit' : 'weightJournal.comfort.set')}</Text></TouchableOpacity> : null}
      {latestScore ? <View style={[s.pill, scoreIdeal(latestScore.score) ? s.pillOk : s.pillWarn]}><Text style={[s.pillText, scoreIdeal(latestScore.score) ? s.pillOkText : s.pillWarnText]}>{t('weightJournal.bcs.pill', { score: latestScore.score, date: date(latestScore.scored_on, true) })}</Text></View> : null}
    </View> : null}
    <View style={s.periods} accessibilityRole="tablist">
      {PERIODS.map(item => <TouchableOpacity key={item.value} accessibilityRole="tab" accessibilityLabel={t(item.label)} accessibilityState={{ selected: period === item.value }} onPress={() => setPeriod(item.value)} style={[s.period, fontScale > 1.4 && s.largePeriod, period === item.value && s.selected]}>
        <Text style={[s.periodText, period === item.value && s.selectedText]}>{t(item.label)}</Text>
      </TouchableOpacity>)}
    </View>
    <View onLayout={event => { const next = event.nativeEvent.layout.width; if (next > 0 && next !== width) setWidth(next); }}>
      {chart ? <View><View accessible accessibilityRole="image" accessibilityLabel={graphLabel}>
        <Svg width="100%" height={height} viewBox={`0 0 ${width} ${height}`} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          {chart.growth ? <Path d={chart.growth.area} fill={C.trackPrimary} fillOpacity={0.1} /> : null}
          {chart.growth ? [chart.growth.upper, chart.growth.lower].map((d, index) => <Path key={`growth-${index}`} d={d} fill="none" stroke={C.trackPrimary} strokeOpacity={0.35} strokeDasharray="4 4" />) : null}
          {chart.growth ? <Path d={chart.growth.median} fill="none" stroke={C.trackPrimary} strokeOpacity={0.6} strokeWidth={1.2} strokeDasharray="2 3" /> : null}
          {chart.band ? <Rect x={chart.left} y={chart.band.top} width={Math.max(0, chart.right - chart.left)} height={Math.max(0, chart.band.bottom - chart.band.top)} fill={C.trackPrimary} fillOpacity={0.1} /> : null}
          {chart.band ? [chart.band.minY, chart.band.maxY].map((y, index) => y === null ? null : <Line key={`band-${index}`} x1={chart.left} x2={chart.right} y1={y} y2={y} stroke={C.trackPrimary} strokeOpacity={0.45} strokeDasharray="4 4" />) : null}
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
    {chart && chart.band ? <Text style={s.caption}><Text style={{ color: C.trackPrimary }}>▬</Text> {t('weightJournal.comfort.legend')}</Text> : null}
    {chart && chart.growth ? <Text style={s.caption}><Text style={{ color: C.trackPrimary }}>▬</Text> {t('weightJournal.growth.legend', { size: sizeText })}, ┄ {t('weightJournal.growth.median')}{hasPuppyCurve(sizeClass) ? ` · ${t('weightJournal.growth.studyBreeds', { min: whole(PUPPY_STUDY_BREED_KG[sizeClass].min), max: whole(PUPPY_STUDY_BREED_KG[sizeClass].max) })}` : ''}</Text> : null}
    {(puppyYoung || chart?.growth) && hasPuppyCurve(sizeClass) ? <Text style={s.source}>{t('weightJournal.growth.source', { source: PUPPY_SOURCE })}</Text> : null}
    {puppyYoung && sizeClass === 'xxl' ? <Text style={s.source}>{t('weightJournal.growth.noCurve')}</Text> : null}
    {chart && scoreDots.length ? <View accessible accessibilityLabel={`${t('weightJournal.bcs.chartLabel')}: ${scoreDots.map(dot => `${date(dot.score.scored_on, true)} ${t('weightJournal.bcs.value', { score: dot.score.score })}`).join(', ')}`}>
      <Text style={s.caption}>{t('weightJournal.bcs.chartLabel')}</Text>
      <Svg width="100%" height={28} viewBox={`0 0 ${width} 28`} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <Line x1={chart.left} x2={chart.right} y1={14} y2={14} stroke={C.borderLight} strokeDasharray="2 4" />
        {scoreDots.map(dot => <Circle key={dot.score.id} cx={dot.x} cy={14} r={11} fill={scoreIdeal(dot.score.score) ? 'rgba(0,255,204,0.12)' : 'rgba(255,181,71,0.15)'} stroke={scoreIdeal(dot.score.score) ? C.trackPrimary : C.trackWarning} />)}
        {scoreDots.map(dot => <SvgText key={`t-${dot.score.id}`} x={dot.x} y={18.5} textAnchor="middle" fontSize={12} fontWeight="700" fill={scoreIdeal(dot.score.score) ? C.trackPrimary : C.trackWarning}>{dot.score.score}</SvgText>)}
      </Svg>
    </View> : null}
    {chart && showTraining ? <View accessible accessibilityLabel={t('weightJournal.training.a11y', { hours: formatNumber(weeks.reduce((sum, week) => sum + week.hours, 0), { maximumFractionDigits: 1 }, locale), weeks: weeks.length })}>
      <Text style={s.caption}>{t('weightJournal.training.label')}</Text>
      <Svg width="100%" height={48} viewBox={`0 0 ${width} 48`} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <SvgText x={chart.left - 7} y={12} textAnchor="end" fontSize={10} fill={C.trackTextSec}>{`${formatNumber(maxHours, { maximumFractionDigits: 1 }, locale)} h`}</SvgText>
        <SvgText x={chart.left - 7} y={44} textAnchor="end" fontSize={10} fill={C.trackTextSec}>0</SvgText>
        {weeks.map(week => {
          const x1 = Math.max(chart.left, chart.xOfDay(week.start)), x2 = Math.min(chart.right, chart.xOfDay(week.end + 86_400_000));
          const barHeight = week.hours / maxHours * 40;
          return x2 - x1 > 2 ? <Rect key={week.start} x={x1 + 1.5} y={44 - barHeight} width={Math.max(1, x2 - x1 - 3)} height={barHeight} rx={2} fill="#5b6470" /> : null;
        })}
      </Svg>
    </View> : null}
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
    {body?.available ? <>
      <View style={s.historyHeader}><Text accessibilityRole="header" style={s.historyTitle}>{t('weightJournal.bcs.title')}</Text></View>
      {scores.slice().reverse().slice(0, 3).map(score => {
        const group = bodyConditionGroup(score.score);
        const content = <><View style={s.rowCopy}><Text style={s.date}>{date(score.scored_on)}</Text>{isOwner && score.note ? <Text style={s.caption}>{score.note}</Text> : null}</View><View style={s.rowValue}><Text style={s.measurement}>{t('weightJournal.bcs.value', { score: score.score })}</Text>{group ? <Text style={s.rowChange}>{t(`weightJournal.bcs.group.${group}`)}</Text> : null}{isOwner ? <Ionicons name="chevron-forward" size={16} color={C.trackTextSec} /> : null}</View></>;
        return isOwner && onEditScore ? <TouchableOpacity key={score.id} style={s.row} accessibilityRole="button" onPress={() => onEditScore(score)}>{content}</TouchableOpacity> : <View key={score.id} style={s.row}>{content}</View>;
      })}
      {!scores.length ? <Text style={s.emptyHistory}>{t('weightJournal.bcs.none')}</Text> : null}
      {isOwner && onAddScore ? <TouchableOpacity accessibilityRole="button" style={s.secondaryAdd} onPress={onAddScore}><Text style={s.secondaryAddText}>{t('weightJournal.bcs.add')}</Text></TouchableOpacity> : null}
    </> : null}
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
  source: { color: C.trackTextMut, fontSize: 12, lineHeight: 17 },
  empty: { color: C.trackText, fontSize: 20 }, emptyHistory: { color: C.trackTextSec, fontSize: 15, paddingVertical: 16 },
  add: { minHeight: 50, marginTop: 16, borderRadius: 11, backgroundColor: C.trackPrimary, padding: 14, alignItems: 'center', justifyContent: 'center' },
  pills: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  pill: { borderRadius: 99, paddingHorizontal: 11, paddingVertical: 6 },
  pillOk: { backgroundColor: 'rgba(0,255,204,0.12)' }, pillWarn: { backgroundColor: 'rgba(255,181,71,0.15)' },
  pillText: { fontSize: 13, fontWeight: '700' }, pillOkText: { color: C.trackPrimary }, pillWarnText: { color: C.trackWarning },
  secondaryAdd: { minHeight: 50, marginTop: 12, borderRadius: 11, borderWidth: 1, borderColor: C.borderLight, backgroundColor: C.trackCard, padding: 14, alignItems: 'center', justifyContent: 'center' },
  secondaryAddText: { color: C.trackText, fontSize: 16, fontWeight: '600', textAlign: 'center' },
  addText: { color: C.accentText, fontSize: 16, fontWeight: '600', textAlign: 'center' },
});
