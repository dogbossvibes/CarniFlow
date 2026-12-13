import { StyleSheet, Text, View } from 'react-native';
import { formatKm } from '@/features/zughund/ui';
import type { PlannedSummary } from './model';
import { useRoutePlansT } from './i18n';

/** «Gelaufen 4,06 km | Geplant 4,34 km · Waldrunde · −0,28 km». Gezählt wird immer die echte Strecke. */
export function PlannedVsActual({ planned, actualM, comma }: { planned: PlannedSummary; actualM: number; comma: boolean }) {
  const t = useRoutePlansT();
  const diffM = actualM - planned.distanceM;
  const diff = `${diffM < 0 ? '−' : '+'}${formatKm(Math.abs(diffM), comma)}`;
  return (
    <View style={s.card} testID="planned-vs-actual">
      <View style={s.row}>
        <View style={{ flex: 1 }}>
          <Text style={s.lbl}>{t('summaryActual')}</Text>
          <Text style={s.num}>{formatKm(actualM, comma)}<Text style={s.unit}> km</Text></Text>
        </View>
        <View style={s.right}>
          <Text style={s.lbl}>{t('summaryPlanned')}</Text>
          <Text style={[s.num, { color: '#9fb3ad' }]}>{formatKm(planned.distanceM, comma)}<Text style={s.unit}> km</Text></Text>
          <Text style={s.sub} numberOfLines={2}>{t('summaryDiff', { name: planned.name, diff })}</Text>
        </View>
      </View>
      <Text style={s.hint}>{t('summaryHint')}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  card: { backgroundColor: '#111111', borderRadius: 18, borderWidth: 1, borderColor: '#1E1E1E', padding: 14, marginTop: 12 },
  row: { flexDirection: 'row', gap: 10 },
  right: { flex: 1, borderLeftWidth: 1, borderLeftColor: '#222b2e', paddingLeft: 12 },
  lbl: { color: '#93a5a0', fontSize: 10.5, fontWeight: '800', letterSpacing: 1.3, textTransform: 'uppercase' },
  num: { color: '#fff', fontSize: 26, fontWeight: '800', fontVariant: ['tabular-nums'], marginTop: 2 },
  unit: { color: '#a9bbb6', fontSize: 12, fontWeight: '700' },
  sub: { color: '#8fa29d', fontSize: 11.5, marginTop: 2 },
  hint: { color: '#7f928d', fontSize: 11.5, marginTop: 8 },
});
