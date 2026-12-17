import { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Alert, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { C } from '@/constants/colors';
import { useT } from '@/i18n';
import { formatDate, formatTime } from '@/i18n/format';
import { useSession } from '@/hooks/useSession';
import { useDogs } from '@/hooks/useDogs';
import { syncNow } from '@/features/sync/services/syncEngine';
import { loadHomeZones } from '@/features/home-zone/store';
import type { HomeZone } from '@/features/home-zone/zones';
import { useGassiT } from '@/features/gassi/i18n';
import { countMarks, formatAmount, formatKm, formatWalkPace, missingRouteReason } from '@/features/gassi/model';
import { deleteLocalWalk, loadWalkDetail, type WalkDetail } from '@/features/gassi/repository';
import { dropWalkFromWeek } from '@/features/gassi/useGassiWeek';
import { WalkMap } from '@/features/gassi/WalkMap';
import { STACK_SCREEN_EDGES } from '@/lib/safeAreaEdges';

// Einen gespeicherten Spaziergang ansehen (17.12.): Karte mit der gespeicherten Route,
// Dauer, Strecke, Tempo, Hunde, Pipi/Kot, Notiz und die geplante Strecke (nur Name/Länge).
// Nur lesend. Schreibt nur beim ausdrücklichen «Spaziergang löschen» (wie in der Liste).

const ACCENT = '#00FFCC';
const DOG_COLORS = [ACCENT, '#ffd166', '#7cc7ff', '#f4a6c6'];

export default function GassiWalkScreen() {
  const t = useGassiT();
  const { locale } = useT();
  const comma = locale !== 'en';
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const walkId = typeof id === 'string' ? id : null;
  const { session } = useSession();
  const uid = session?.user?.id ?? null;
  const { dogs } = useDogs();
  const [detail, setDetail] = useState<WalkDetail | null | undefined>(undefined);
  const [zones, setZones] = useState<HomeZone[]>([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!uid || !walkId) return;
    let alive = true;
    void loadWalkDetail(uid, walkId).then(d => {
      if (!alive) return;
      // Nachgetragene Spaziergänge haben keine Karte: dort gilt weiterhin die Bearbeiten-Seite.
      if (d?.data.manual) { router.replace({ pathname: '/gassi/add', params: { id: walkId } } as never); return; }
      setDetail(d);
    });
    return () => { alive = false; };
  }, [uid, walkId, router]);

  const d = detail?.data ?? null;
  // Heimzone nur zeigen, wenn dort wirklich etwas ausgeschnitten wurde (Hinweis, wo nichts gespeichert ist).
  useEffect(() => {
    if (!d?.homeCut || d.routeMode !== 'noHome') return;
    let alive = true;
    void loadHomeZones().then(z => { if (alive) setZones(z); }).catch(() => {});
    return () => { alive = false; };
  }, [d]);

  const dogName = useCallback((dogId: string) => dogs.find(x => x.id === dogId)?.name ?? '—', [dogs]);
  const counts = useMemo(() => countMarks(d?.marks ?? []), [d]);
  const missing = d ? missingRouteReason(d) : null;
  const pace = d ? formatWalkPace(d.distanceM, d.durationS) : null;

  const when = useMemo(() => {
    if (!detail?.startedAt) return null;
    const start = new Date(detail.startedAt);
    const end = detail.endedAt ? new Date(detail.endedAt) : null;
    const day = formatDate(start, { weekday: 'long', day: 'numeric', month: 'long' }, locale);
    return `${day} · ${formatTime(start, undefined, locale)}${end && end > start ? `–${formatTime(end, undefined, locale)}` : ''}`;
  }, [detail, locale]);

  const remove = useCallback(() => {
    if (!uid || !walkId) return;
    Alert.alert(t('deleteTitle'), t('deleteBody'), [
      { text: t('cancel'), style: 'cancel' },
      {
        text: t('delete'), style: 'destructive', onPress: () => {
          setBusy(true);
          void deleteLocalWalk(walkId, uid)
            .then(ok => {
              if (!ok) { Alert.alert(t('deleteFailed')); return; }
              dropWalkFromWeek(walkId);
              void syncNow().catch(() => {});
              router.back();
            })
            .catch(() => Alert.alert(t('deleteFailed')))
            .finally(() => setBusy(false));
        },
      },
    ]);
  }, [uid, walkId, t, router]);

  return (
    <SafeAreaView style={s.safe} edges={STACK_SCREEN_EDGES}>
      <View style={s.top}>
        <TouchableOpacity onPress={() => router.back()} accessibilityRole="button" accessibilityLabel={t('back')} style={s.iconBtn}>
          <Ionicons name="chevron-back" size={24} color={C.white} />
        </TouchableOpacity>
        <Text style={s.title} accessibilityRole="header">{t('walkTitle')}</Text>
        <View style={s.iconBtn} />
      </View>
      {detail === undefined ? (
        <View style={s.center}><ActivityIndicator color={C.accent} /></View>
      ) : !d ? (
        <Text style={[s.muted, { margin: 24, textAlign: 'center' }]}>{t('walkNotFound')}</Text>
      ) : (
        <ScrollView contentContainerStyle={s.content}>
          {when && <Text style={s.when}>{when}</Text>}
          {missing ? (
            <View style={s.empty} testID="gassi-walk-no-route">
              <Ionicons name="map-outline" size={26} color={C.textMuted} />
              <Text style={s.emptyTitle}>{t('noRouteTitle')}</Text>
              <Text style={[s.muted, { textAlign: 'center' }]}>
                {missing === 'none' ? t('noRouteNone', { setting: `${t('routeTitle')}: ${t('routeNone')}` })
                  : missing === 'home' ? t('noRouteHome') : t('noRouteOther')}
              </Text>
              {missing === 'none' && d.dogIds[0] && (
                <TouchableOpacity accessibilityRole="link" hitSlop={10} onPress={() => router.push(`/gassi/goal/${d.dogIds[0]}` as never)}>
                  <Text style={s.link}>{`${t('changeSetting')} ›`}</Text>
                </TouchableOpacity>
              )}
            </View>
          ) : (
            <View style={s.map}>
              <WalkMap route={d.route} marks={d.marks} zones={zones} unavailable={t('mapUnavailable')} />
              {d.homeCut && (
                <View style={s.chip} pointerEvents="none"><Text style={s.chipText}>{`🏠 ${t('homeHidden')}`}</Text></View>
              )}
            </View>
          )}
          <View style={s.stats}>
            <View style={s.stat}><Text style={s.lbl}>{t('time')}</Text><Text style={s.num}>{formatAmount(d.durationS / 60, 'min', comma)}</Text></View>
            <View style={s.stat}><Text style={s.lbl}>{t('distance')}</Text><Text style={s.num}>{`${formatKm(d.distanceM, comma)} km`}</Text></View>
            <View style={s.stat}>
              <Text style={s.lbl}>{t('pace')}</Text>
              <Text style={s.num}>{pace ?? '–'}</Text>
              {pace && <Text style={s.unit}>{t('paceUnit')}</Text>}
            </View>
          </View>
          <View style={s.card}>
            <View style={s.row}>
              <Text style={s.rowLbl}>{t('dogsLabel')}</Text>
              <View style={s.dogs}>
                {d.dogIds.map((dogId, i) => (
                  <View key={dogId} style={s.dog}>
                    <View style={[s.av, { backgroundColor: DOG_COLORS[i % DOG_COLORS.length] }]}><Text style={s.avText}>{dogName(dogId).slice(0, 1).toUpperCase()}</Text></View>
                    <Text style={s.rowVal}>{dogName(dogId)}</Text>
                  </View>
                ))}
              </View>
            </View>
            <View style={s.row}>
              <Text style={s.rowLbl}>{t('marksLabel')}</Text>
              <Text style={s.rowVal}>{`💧 ${counts.pee} · 💩 ${counts.poo}`}</Text>
            </View>
            {d.plannedRoute && (
              <View style={s.row}>
                <Text style={s.rowLbl}>{t('plannedLabel')}</Text>
                <Text style={[s.rowVal, { flexShrink: 1, textAlign: 'right' }]} numberOfLines={2}>{`${d.plannedRoute.name} · ${formatKm(d.plannedRoute.distanceM, comma)} km`}</Text>
              </View>
            )}
            {d.note && (
              <View style={[s.row, { flexDirection: 'column', alignItems: 'flex-start', gap: 4 }]}>
                <Text style={s.rowLbl}>{t('noteLabel')}</Text>
                <Text style={s.rowVal}>{d.note}</Text>
              </View>
            )}
          </View>
          <TouchableOpacity accessibilityRole="button" onPress={remove} disabled={busy} style={s.delete} testID="gassi-walk-delete">
            {busy ? <ActivityIndicator color={C.textMuted} /> : <Text style={s.deleteText}>{t('deleteWalk')}</Text>}
          </TouchableOpacity>
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: C.bg },
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 8 },
  title: { color: C.white, fontSize: 18, fontWeight: '800' },
  iconBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  content: { padding: 20, paddingTop: 4, paddingBottom: 60 },
  when: { color: C.textMuted, fontSize: 13.5, textAlign: 'center', marginBottom: 12 },
  map: { height: 300, borderRadius: 20, overflow: 'hidden', borderWidth: 1, borderColor: '#1f3a35', backgroundColor: '#0b1214' },
  chip: { position: 'absolute', left: 10, top: 10, backgroundColor: 'rgba(12,16,17,0.85)', borderRadius: 999, paddingHorizontal: 10, paddingVertical: 5 },
  chipText: { color: '#fff', fontSize: 11.5, fontWeight: '700' },
  empty: { minHeight: 170, borderRadius: 20, borderWidth: 1.5, borderStyle: 'dashed', borderColor: '#2c3a38', alignItems: 'center', justifyContent: 'center', padding: 18, gap: 6 },
  emptyTitle: { color: C.white, fontSize: 15, fontWeight: '800' },
  link: { color: C.accent, fontSize: 13.5, fontWeight: '700', marginTop: 4 },
  stats: { flexDirection: 'row', gap: 8, marginVertical: 12 },
  stat: { flex: 1, backgroundColor: C.card, borderWidth: 1, borderColor: C.border, borderRadius: 14, paddingHorizontal: 10, paddingVertical: 9 },
  lbl: { color: C.textMuted, fontSize: 10.5, fontWeight: '800', letterSpacing: 0.8, textTransform: 'uppercase' },
  num: { color: C.white, fontSize: 19, fontWeight: '800', marginTop: 2 },
  unit: { color: C.textMuted, fontSize: 11, fontWeight: '600' },
  card: { backgroundColor: C.card, borderRadius: 18, paddingHorizontal: 14, paddingVertical: 6, borderWidth: 1, borderColor: C.border },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, paddingVertical: 9 },
  rowLbl: { color: C.textMuted, fontSize: 14 },
  rowVal: { color: C.white, fontSize: 14.5 },
  dogs: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', gap: 10, flexShrink: 1 },
  dog: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  av: { width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  avText: { color: '#001a14', fontSize: 11, fontWeight: '800' },
  muted: { color: C.textMuted, fontSize: 12.5, lineHeight: 17 },
  delete: { minHeight: 48, alignItems: 'center', justifyContent: 'center', marginTop: 14 },
  deleteText: { color: '#ff8a80', fontSize: 14.5, fontWeight: '700' },
});
