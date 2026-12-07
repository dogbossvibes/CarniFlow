import { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Alert, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { C } from '@/constants/colors';
import { useT } from '@/i18n';
import { useSession } from '@/hooks/useSession';
import { useDogs } from '@/hooks/useDogs';
import { TrackingMap } from '@/features/tracking/components/TrackingMap';
import { localDayKey } from '@/features/dogs/dateInput';
import { syncNow } from '@/features/sync/services/syncEngine';
import { listZughundRuns, loadZughundDetail, toLoadRuns, type ZughundDetail } from '@/features/zughund/history';
import {
  checkIssues, dogLoad, fastestSplit, gearLabelKey, liveMode, needsHealthEntry, paceSecPerKm, showsSpeed, speedKmh, type DogCheck, type DogLoad,
} from '@/features/zughund/model';
import { addCheckToHealthRecord } from '@/features/zughund/health';
import { setLocalZughundChecks } from '@/features/zughund/localRepository';
import { useZughundT, type ZughundKey } from '@/features/zughund/i18n';
import { formatClock, formatKm, formatOneDecimal, formatPace, Metric, ZUGHUND_ACCENT as ACCENT } from '@/features/zughund/ui';

// Auswertung eines Zughund-Laufs: Karte, Kennzahlen, Splits, Belastung je Hund
// (letzte 7 Tage gegenüber den 4 Wochen davor) und Hundecheck. Schreibt nur auf
// ausdrücklichen Tipp: einen Eintrag in die Gesundheitsakte nachholen.
export default function ZughundDetailScreen() {
  const t = useZughundT();
  const { locale } = useT();
  const comma = locale !== 'en';
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const runId = typeof id === 'string' ? id : null;
  const { session } = useSession();
  const { dogs } = useDogs();
  const uid = session?.user?.id ?? null;
  const [detail, setDetail] = useState<ZughundDetail | null | undefined>(undefined);
  const [loads, setLoads] = useState<Record<string, DogLoad>>({});
  const [busyDog, setBusyDog] = useState<string | null>(null);

  useEffect(() => {
    if (!uid || !runId) return;
    let alive = true;
    void loadZughundDetail(uid, runId).then(d => { if (alive) setDetail(d); });
    return () => { alive = false; };
  }, [uid, runId]);

  useEffect(() => {
    if (!uid || !detail) return;
    let alive = true;
    void listZughundRuns(uid).then(list => {
      if (!alive) return;
      const lr = toLoadRuns(list);
      const ref = detail.startedAt ? Date.parse(detail.startedAt) + 60_000 : Date.now();
      const out: Record<string, DogLoad> = {};
      for (const dogId of detail.data.dogIds) out[dogId] = dogLoad(lr, dogId, Number.isFinite(ref) ? ref : Date.now());
      setLoads(out);
    });
    return () => { alive = false; };
  }, [uid, detail]);

  const d = detail?.data ?? null;
  const route = useMemo(() => (d ? d.route.map(p => ({ lat: p[0], lng: p[1] })) : []), [d]);
  const dogName = useCallback((dogId: string) => dogs.find(x => x.id === dogId)?.name ?? '—', [dogs]);
  const speedMode = d ? showsSpeed(d.discipline) : false;
  const fastest = d ? fastestSplit(d.splitsS) : null;
  const maxSplit = d?.splitsS.length ? Math.max(...d.splitsS) : 0;
  const minSplit = d?.splitsS.length ? Math.min(...d.splitsS) : 0;

  const retryHealth = useCallback(async (check: DogCheck) => {
    if (!detail || !d || detail.source !== 'local') return;
    setBusyDog(check.dogId);
    const disc = t(`disc.${d.discipline}` as ZughundKey);
    const started = detail.startedAt ?? new Date().toISOString();
    const day = localDayKey(started) ?? started.slice(0, 10);
    const note = t('issueNote', { disc, date: new Date(started).toLocaleDateString(), km: formatKm(d.distanceM, comma) });
    const newId = await addCheckToHealthRecord(check, { title: issue => t(`issue.${issue}` as ZughundKey, { disc }), note }, day);
    if (!newId) { setBusyDog(null); Alert.alert(t('healthFailed')); return; }
    const checks = d.checks.map(c => (c.dogId === check.dogId ? { ...c, healthConditionId: newId } : c));
    await setLocalZughundChecks(detail.id, checks).catch(() => false);
    setDetail({ ...detail, data: { ...d, checks } });
    setBusyDog(null);
    void syncNow().catch(() => {});
  }, [detail, d, t, comma]);

  return (
    <SafeAreaView style={s.safe} edges={['top', 'bottom']}>
      <View style={s.header}>
        <TouchableOpacity accessibilityRole="button" accessibilityLabel={t('back')} onPress={() => (router.canGoBack() ? router.back() : router.replace('/zughund' as never))} style={s.iconBtn}>
          <Ionicons name="chevron-back" size={22} color={C.white} />
        </TouchableOpacity>
        <View style={{ flex: 1, alignItems: 'center' }}>
          <Text style={s.title} numberOfLines={1}>{d ? `${t(`disc.${d.discipline}` as ZughundKey)} · ${formatKm(d.distanceM, comma)} km` : t('overviewTitle')}</Text>
          {d && <Text style={s.sub} numberOfLines={1}>{[detail?.startedAt ? new Date(detail.startedAt).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) : null, d.dogIds.map(dogName).join(', ')].filter(Boolean).join(' · ')}</Text>}
        </View>
        {d ? (
          <TouchableOpacity testID="zughund-detail-share" accessibilityRole="button" accessibilityLabel={t('share')}
            onPress={() => router.push(`/zughund/share/${detail?.id}` as never)} style={s.iconBtn}>
            <Ionicons name="share-outline" size={22} color={C.white} />
          </TouchableOpacity>
        ) : <View style={s.iconBtn} />}
      </View>
      {detail === undefined ? <ActivityIndicator style={{ marginTop: 60 }} color={ACCENT} /> : !d ? (
        <Text style={[s.meta, { margin: 24 }]}>{t('notFound')}</Text>
      ) : (
        <ScrollView contentContainerStyle={s.content}>
          <View style={s.map}>
            {route.length > 1
              ? <TrackingMap layPoints={[]} runPoints={route} currentPosition={null} follow={false} hideControls fitToPoints={route} />
              : <Text style={[s.meta, { margin: 16 }]}>{t('noRoute')}</Text>}
          </View>

          <View style={s.row3} testID="zughund-detail-stats">
            <Metric label={t('time')} value={formatClock(d.durationS)} />
            <Metric label={speedMode ? t('avgSpeed') : t('avgPace')}
              value={speedMode ? formatOneDecimal(speedKmh(d.distanceM, d.durationS), comma) : formatPace(paceSecPerKm(d.distanceM, d.durationS))} />
            {speedMode && d.maxSpeedKmh != null
              ? <Metric label={t('maxSpeed')} value={formatOneDecimal(d.maxSpeedKmh, comma)} />
              : <Metric label={t('fastestKm')} value={fastest != null ? (speedMode ? formatOneDecimal(3600 / d.splitsS[fastest], comma) : formatPace(d.splitsS[fastest])) : '–'} />}
          </View>
          <View style={s.row3}>
            {liveMode(d.discipline) === 'trek' && d.pauseCount != null
              ? <Metric label={t('pauses')} value={t('pausesValue', { n: d.pauseCount, min: Math.round((d.pauseS ?? 0) / 60) })} />
              : <Metric label={t('moving')} value={formatClock(d.movingS)} />}
            <Metric label={t('elevation')} value={d.elevationGainM != null ? `+${d.elevationGainM}` : '–'} />
            <Metric label={t('weather')} value={d.heat?.tempC != null ? `${Math.round(d.heat.tempC)} °C` : '–'} />
          </View>

          {d.splitsS.length > 0 && (
            <View style={s.card}>
              <Text style={s.cardLabel}>{t('splits')}</Text>
              <View style={s.bars} accessible accessibilityLabel={d.splitsS.map((x, i) => `km ${i + 1}: ${formatPace(x)}`).join(', ')}>
                {d.splitsS.map((x, i) => {
                  // Schneller = höher. Spanne auf 35–100 % abbilden, damit Unterschiede sichtbar bleiben.
                  const h = maxSplit === minSplit ? 70 : 35 + 65 * ((maxSplit - x) / (maxSplit - minSplit));
                  return (
                    <View key={i} style={s.barCol}>
                      <View style={[s.bar, { height: `${h}%` }, i === fastest && { backgroundColor: C.accent }]} />
                      <Text style={[s.barLabel, i === fastest && { color: C.accent }]}>{formatPace(x)}</Text>
                    </View>
                  );
                })}
              </View>
            </View>
          )}

          {d.dogIds.map(dogId => {
            const l = loads[dogId];
            if (!l) return null;
            const pct = l.changePct != null ? `${l.changePct > 0 ? '+' : ''}${l.changePct} %` : null;
            const ratio = l.avgKm ? Math.min(1, l.weekKm / (l.avgKm * 2)) : null;
            return (
              <View key={dogId} style={s.card}>
                <Text style={s.cardLabel}>{t('loadOf', { name: dogName(dogId) })}</Text>
                <View style={s.loadHead}>
                  <Text style={s.loadValue}>{`${formatOneDecimal(l.weekKm, comma)} km`}</Text>
                  {l.avgKm != null && <Text style={s.meta}>{t('loadAvg', { km: formatOneDecimal(l.avgKm, comma) })}</Text>}
                </View>
                {ratio != null && (
                  <View style={s.loadTrack}>
                    <View style={[s.loadFill, { width: `${ratio * 100}%` }, l.level === 'high' && { backgroundColor: C.warning }]} />
                    <View style={s.loadMark} />
                  </View>
                )}
                <Text style={[s.meta, l.level === 'high' && { color: C.warning }]}>
                  {pct == null ? t('loadFirst') : l.level === 'high' ? t('loadHigh', { pct }) : t('loadOk', { pct })}
                </Text>
              </View>
            );
          })}

          {d.checks.some(c => c.paws || c.pads || c.breath || c.gait || c.drive || c.note) && (
            <View style={s.card}>
              <Text style={s.cardLabel}>{t('checkCard')}</Text>
              {d.checks.map(c => {
                const parts = [
                  c.paws ? `${t('paws')}: ${t(`paws.${c.paws}` as ZughundKey)}` : null,
                  c.pads ? `${t('pads')}: ${t(`pads.${c.pads}` as ZughundKey)}` : null,
                  c.breath ? `${t('breath')}: ${t(`breath.${c.breath}` as ZughundKey)}` : null,
                  c.gait ? `${t('gait')}: ${t(`gait.${c.gait}` as ZughundKey)}` : null,
                  c.drive ? `${t('drive')}: ${t(`drive.${c.drive}` as ZughundKey)}` : null,
                ].filter(Boolean);
                const issues = checkIssues(c).length > 0;
                return (
                  <View key={c.dogId} style={s.checkBlock}>
                    <Text style={s.itemTitle}>{dogName(c.dogId)}</Text>
                    {parts.length > 0 && <Text style={s.meta}>{parts.join(' · ')}</Text>}
                    {c.note ? <Text style={s.meta}>{c.note}</Text> : null}
                    {issues && (c.healthConditionId ? (
                      <TouchableOpacity accessibilityRole="button" style={s.healthRow} onPress={() => router.push(`/dog-health-record/${c.dogId}` as never)}>
                        <Text style={s.healthText}>{`🐾 ${t('healthSaved')}`}</Text>
                        <Text style={s.link}>{`${t('open')} ›`}</Text>
                      </TouchableOpacity>
                    ) : needsHealthEntry(c) && detail?.source === 'local' ? (
                      <TouchableOpacity accessibilityRole="button" style={s.healthRow} disabled={busyDog === c.dogId} onPress={() => { void retryHealth(c); }}>
                        <Text style={s.healthText}>{t('healthToggle')}</Text>
                        {busyDog === c.dogId ? <ActivityIndicator color={C.accent} /> : <Text style={s.link}>{t('healthRetry')}</Text>}
                      </TouchableOpacity>
                    ) : null)}
                  </View>
                );
              })}
            </View>
          )}

          {(d.gear.length > 0 || d.surfaces.length > 0 || d.technique) && (
            <Text style={[s.meta, { marginTop: 14 }]} testID="zughund-detail-gear">
              {[
                ...(d.technique ? [`${t('technique')}: ${t(`technique.${d.technique}` as ZughundKey)}`] : []),
                ...d.gear.map(g => t(gearLabelKey(g, d.discipline) as ZughundKey)),
                ...d.surfaces.map(x => t(`surface.${x}` as ZughundKey)),
              ].join(' · ')}
            </Text>
          )}
          {detail?.source === 'remote' && <Text style={s.meta}>{t('fromServer')}</Text>}
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: C.bg },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingVertical: 6 },
  title: { color: C.white, fontSize: 17, fontWeight: '800' },
  sub: { color: C.textMuted, fontSize: 12 },
  iconBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  content: { paddingHorizontal: 18, paddingBottom: 40 },
  map: { height: 260, borderRadius: 20, overflow: 'hidden', borderWidth: 1, borderColor: C.border, backgroundColor: C.card, marginBottom: 8 },
  row3: { flexDirection: 'row', gap: 8, marginTop: 8 },
  card: { backgroundColor: C.card, borderRadius: 18, borderWidth: 1, borderColor: C.border, padding: 14, marginTop: 12 },
  cardLabel: { color: C.muted, fontSize: 11, fontWeight: '800', letterSpacing: 1.2, textTransform: 'uppercase', marginBottom: 8 },
  bars: { flexDirection: 'row', alignItems: 'flex-end', gap: 6, height: 120 },
  barCol: { flex: 1, height: '100%', justifyContent: 'flex-end', alignItems: 'center' },
  bar: { width: '100%', borderTopLeftRadius: 6, borderTopRightRadius: 6, borderBottomLeftRadius: 2, borderBottomRightRadius: 2, backgroundColor: '#3d5a48' },
  barLabel: { color: C.textMuted, fontSize: 10, marginTop: 4 },
  loadHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' },
  loadValue: { color: C.white, fontSize: 18, fontWeight: '800' },
  loadTrack: { height: 10, borderRadius: 5, backgroundColor: '#1d1d1d', marginTop: 10, marginBottom: 4, overflow: 'visible' },
  loadFill: { height: 10, borderRadius: 5, backgroundColor: ACCENT },
  loadMark: { position: 'absolute', left: '50%', top: -4, bottom: -4, width: 2, backgroundColor: C.white },
  meta: { color: C.textMuted, fontSize: 13, marginTop: 4, lineHeight: 18 },
  checkBlock: { paddingVertical: 6 },
  itemTitle: { color: C.white, fontSize: 15, fontWeight: '700' },
  healthRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', minHeight: 44, marginTop: 6, borderRadius: 12, backgroundColor: C.cardAlt, paddingHorizontal: 12 },
  healthText: { color: '#cfd8d4', fontSize: 13, flex: 1 },
  link: { color: C.accent, fontSize: 13, fontWeight: '700' },
});
