import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { C } from '@/constants/colors';
import { PartnerSportTip } from '@/features/partners/components/PartnerSportTip';
import { useT } from '@/i18n';
import { useSession } from '@/hooks/useSession';
import { useDogs } from '@/hooks/useDogs';
import { useReduceMotion } from '@/hooks/useReduceMotion';
import { localDayKey } from '@/features/dogs/dateInput';
import { syncNow } from '@/features/sync/services/syncEngine';
import { listZughundRuns, loadZughundDetail, toLoadRuns, type ZughundDetail } from '@/features/zughund/history';
import {
  checkIssues, discLabelKey, displayElevationGain, distanceM, dogLoad, fastestSplit, gearLabelKey, liveMode, needsHealthEntry, paceSecPerKm, restSplit, showsSpeed, speedKmh,
  type DogCheck, type DogLoad,
} from '@/features/zughund/model';
import { kmMarkers, paceBandLines, PACE_BAND_COLORS } from '@/features/zughund/live';
import { positionAt, revealLines, routeFixes, sampleAt, speedProfile } from '@/features/zughund/replay';
import { RunMap } from '@/features/zughund/RunMap';
import { PlannedVsActual } from '@/features/route-plans/PlannedVsActual';
import { SpeedProfile } from '@/features/zughund/SpeedProfile';
import { Glass } from '@/components/ui/Glass';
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
  // Alles Folgende liest nur die gespeicherte Route (Anzeige, keine Datenänderung).
  const fixes = useMemo(() => (d ? routeFixes(d.route) : []), [d]);
  const lines = useMemo(() => paceBandLines(fixes), [fixes]);
  const kms = useMemo(() => kmMarkers(fixes), [fixes]);
  const profile = useMemo(() => speedProfile(fixes), [fixes]);
  const fitCoords = useMemo(() => fixes.map(p => ({ latitude: p.lat, longitude: p.lng })), [fixes]);
  const cumM = useMemo(() => {
    const out: number[] = [];
    let m = 0;
    fixes.forEach((p, i) => { if (i > 0) m += distanceM(fixes[i - 1], p); out.push(m); });
    return out;
  }, [fixes]);
  const climb = d ? displayElevationGain(d) : null;
  const rest = d ? restSplit(d) : null;

  // Beim Öffnen zeichnet sich die Route ein (aus bei «Bewegung reduzieren»).
  const reduceMotion = useReduceMotion();
  const [reveal, setReveal] = useState(0);
  useEffect(() => {
    if (!lines.length || reduceMotion) return;
    const t0 = Date.now();
    let raf = 0;
    const step = () => {
      const f = Math.min(1, (Date.now() - t0) / 1200);
      setReveal(f);
      if (f < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [lines, reduceMotion]);
  const shown = reduceMotion ? 1 : reveal;
  const shownLines = useMemo(() => revealLines(lines, shown), [lines, shown]);

  // «Lauf abspielen»: ein Punkt fährt die Strecke in ~10 s ab. Ziehen im Tempo-Verlauf zeigt eine Stelle.
  const [playM, setPlayM] = useState<number | null>(null);
  const [scrubM, setScrubM] = useState<number | null>(null);
  const rafRef = useRef(0);
  const stopPlay = useCallback(() => { cancelAnimationFrame(rafRef.current); setPlayM(null); }, []);
  useEffect(() => () => cancelAnimationFrame(rafRef.current), []);
  const startPlay = useCallback(() => {
    if (fixes.length < 2) return;
    setScrubM(null);
    const tStart = fixes[0].t, span = fixes[fixes.length - 1].t - tStart;
    const t0 = Date.now(), dur = 10_000;
    const step = () => {
      const f = Math.min(1, (Date.now() - t0) / dur);
      const pos = positionAt(fixes, tStart + f * span);
      setPlayM(pos ? cumM[pos.index] ?? 0 : 0);
      if (f < 1) rafRef.current = requestAnimationFrame(step);
      else setTimeout(() => setPlayM(null), 1200);
    };
    cancelAnimationFrame(rafRef.current);
    rafRef.current = requestAnimationFrame(step);
  }, [fixes, cumM]);
  const cursorM = scrubM ?? playM;
  const marker = useMemo(() => {
    if (cursorM == null || fixes.length < 2) return null;
    let i = cumM.findIndex(m => m >= cursorM);
    if (i < 0) i = fixes.length - 1;
    return { latitude: fixes[i].lat, longitude: fixes[i].lng };
  }, [cursorM, cumM, fixes]);
  const cursorSample = cursorM != null ? sampleAt(profile, cursorM) : null;
  const dogName = useCallback((dogId: string) => dogs.find(x => x.id === dogId)?.name ?? '—', [dogs]);
  const speedMode = d ? showsSpeed(d.discipline) : false;
  const fastest = d ? fastestSplit(d.splitsS) : null;

  const retryHealth = useCallback(async (check: DogCheck) => {
    if (!detail || !d || detail.source !== 'local') return;
    setBusyDog(check.dogId);
    const disc = t(discLabelKey(d.discipline, d.dogMode) as ZughundKey);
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
          <Text style={s.title} numberOfLines={1}>{d ? `${t(discLabelKey(d.discipline, d.dogMode) as ZughundKey)} · ${formatKm(d.distanceM, comma)} km` : t('overviewTitle')}</Text>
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
            {fixes.length > 1 ? (
              <>
                <RunMap lines={shownLines} fitCoords={fitCoords} kms={shown >= 1 ? kms : []} start={fitCoords[0] ?? null} marker={marker} unavailable={t('mapUnavailable')} />
                {lines.length > 1 && (
                  <View style={s.legend} pointerEvents="none">
                    <Glass style={StyleSheet.absoluteFill} fallbackStyle={s.glassFallback} />
                    {(['easy', 'steady', 'fast'] as const).map(b => (
                      <View key={b} style={s.legendItem}>
                        <View style={[s.legendDot, { backgroundColor: PACE_BAND_COLORS[b] }]} />
                        <Text style={s.legendText}>{t(b === 'easy' ? 'bandEasy' : b === 'steady' ? 'bandSteady' : 'bandFast')}</Text>
                      </View>
                    ))}
                  </View>
                )}
                <TouchableOpacity testID="zughund-detail-play" accessibilityRole="button" accessibilityLabel={playM != null ? t('stopRun') : t('playRun')}
                  onPress={() => (playM != null ? stopPlay() : startPlay())} style={s.playBtn} activeOpacity={0.8}>
                  <Glass style={StyleSheet.absoluteFill} interactive fallbackStyle={s.glassFallback} />
                  <Ionicons name={playM != null ? 'pause' : 'play'} size={15} color="#fff" />
                  <Text style={s.playText}>{playM != null ? t('stopRun') : t('playRun')}</Text>
                </TouchableOpacity>
                {cursorSample && (
                  <View style={s.speedChip} pointerEvents="none">
                    <Glass style={StyleSheet.absoluteFill} fallbackStyle={s.glassFallback} />
                    <Text style={[s.speedChipText, { color: PACE_BAND_COLORS[cursorSample.band] }]}>
                      {speedMode ? `${formatOneDecimal(cursorSample.kmh, comma)} km/h` : `${formatPace(cursorSample.kmh > 0 ? Math.round(3600 / cursorSample.kmh) : null)} /km`}
                    </Text>
                  </View>
                )}
              </>
            ) : <Text style={[s.meta, { margin: 16 }]}>{t('noRoute')}</Text>}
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
            <Metric label={t('elevation')} value={climb != null ? `+${climb}` : '–'} />
            <Metric label={t('weather')} value={d.heat?.tempC != null ? `${Math.round(d.heat.tempC)} °C` : '–'} />
          </View>
          {d.plannedRoute ? <PlannedVsActual planned={d.plannedRoute} actualM={d.distanceM} comma={comma} /> : null}

          {profile.length > 3 && (
            <View style={s.card}>
              <View style={s.cardHead}>
                <Text style={[s.cardLabel, { marginBottom: 0 }]}>{t('speedProfile')}</Text>
                {cursorSample && cursorM != null && (
                  <Text style={s.cardValue}>{t('speedProfileAt', {
                    km: formatOneDecimal(cursorM / 1000, comma),
                    value: speedMode ? `${formatOneDecimal(cursorSample.kmh, comma)} km/h` : `${formatPace(cursorSample.kmh > 0 ? Math.round(3600 / cursorSample.kmh) : null)} /km`,
                  })}</Text>
                )}
              </View>
              <SpeedProfile profile={profile} cursorM={cursorM} label={t('speedProfile')}
                onScrub={m => { if (playM != null) stopPlay(); setScrubM(m); }} />
              <Text style={s.hint}>{t('speedProfileHint')}</Text>
            </View>
          )}

          {(d.splitsS.length > 0 || rest) && (() => {
            const rows = [
              ...d.splitsS.map((x, i) => ({ key: `k${i}`, label: t('splitKm', { n: i + 1 }), secs: x, m: 1000, best: i === fastest && d.splitsS.length > 1 })),
              ...(rest ? [{ key: 'rest', label: t('splitRest', { km: formatKm(rest.m, comma) }), secs: rest.s, m: rest.m, best: false }] : []),
            ];
            const kmhOf = (r: { secs: number; m: number }) => (r.secs > 0 ? (r.m / r.secs) * 3.6 : 0);
            const top = Math.max(...rows.map(kmhOf), 1);
            return (
              <View style={s.card}>
                <Text style={s.cardLabel}>{t('splits')}</Text>
                <View accessible accessibilityLabel={rows.map(r => `${r.label}: ${formatClock(r.secs)}`).join(', ')}>
                  {rows.map(r => {
                    const v = kmhOf(r);
                    return (
                      <View key={r.key} style={s.splitRow}>
                        <Text style={s.splitLabel}>{r.label}</Text>
                        <View style={s.splitTrack}>
                          <View style={[s.splitBar, { width: `${Math.max(8, (v / top) * 100)}%` }, r.key === 'rest' && { backgroundColor: '#3B8CFF' }, r.best && { backgroundColor: C.accent }]} />
                        </View>
                        <Text style={s.splitValue}>{`${formatClock(r.secs)} · ${speedMode ? formatOneDecimal(v, comma) : formatPace(r.m > 0 ? Math.round(r.secs / (r.m / 1000)) : null)}`}</Text>
                      </View>
                    );
                  })}
                </View>
                <Text style={s.hint}>{t('splitsHint')}</Text>
              </View>
            );
          })()}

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
          {/* Partner-Tipp (Pokusa, 17.12.2026): nie neben einem Befund aus dem Gesundheits-Check. */}
          {!d.checks.some(c => checkIssues(c).length > 0) && <View style={{ marginTop: 14 }}><PartnerSportTip context="zughund" /></View>}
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
  map: { height: 300, borderRadius: 20, overflow: 'hidden', borderWidth: 1, borderColor: C.border, backgroundColor: C.card, marginBottom: 8 },
  row3: { flexDirection: 'row', gap: 8, marginTop: 8 },
  card: { backgroundColor: C.card, borderRadius: 18, borderWidth: 1, borderColor: C.border, padding: 14, marginTop: 12 },
  cardLabel: { color: C.muted, fontSize: 11, fontWeight: '800', letterSpacing: 1.2, textTransform: 'uppercase', marginBottom: 8 },
  cardHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  cardValue: { color: C.white, fontSize: 12, fontWeight: '700' },
  hint: { color: C.textMuted, fontSize: 11, marginTop: 6 },
  splitRow: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 26 },
  splitLabel: { color: C.textMuted, fontSize: 13, width: 60 },
  splitTrack: { flex: 1, height: 14, justifyContent: 'center' },
  splitBar: { height: 14, borderRadius: 6, backgroundColor: '#00FFCC' },
  splitValue: { color: C.white, fontSize: 13, fontWeight: '700', minWidth: 92, textAlign: 'right' },
  legend: { position: 'absolute', left: 10, top: 10, flexDirection: 'row', gap: 10, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 14, overflow: 'hidden' },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  legendDot: { width: 8, height: 8, borderRadius: 4 },
  legendText: { color: '#fff', fontSize: 11, fontWeight: '600' },
  glassFallback: { backgroundColor: 'rgba(12,18,17,0.78)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.16)' },
  playBtn: { position: 'absolute', left: 10, bottom: 10, minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 14, borderRadius: 22, overflow: 'hidden' },
  playText: { color: '#fff', fontSize: 14, fontWeight: '800' },
  speedChip: { position: 'absolute', right: 10, bottom: 14, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 12, overflow: 'hidden' },
  speedChipText: { fontSize: 13, fontWeight: '800' },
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
