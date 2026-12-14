import { useCallback, useMemo, useState } from 'react';
import { ActivityIndicator, Alert, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import { C } from '@/constants/colors';
import { useDogs } from '@/hooks/useDogs';
import { useSession } from '@/hooks/useSession';
import { getUserTrackSessions, deleteTrackSession } from '@/features/tracking/services/trackService';
import { TrackSketch } from '@/features/tracking/components/TrackSketch';
import { FaehrtenHeader, fmtAge, relDate } from '@/features/tracking/components/FaehrtenChrome';
import { trackScore } from '@/features/tracking/utils/trackScore';
import { SwipeableTrainingItem } from '@/components/training/SwipeableTrainingItem';
import { useToast } from '@/components/ui/Toast';
import { AnyvoActionMenu, actionMenuA11y, type AnyvoMenuAction } from '@/components/ui/AnyvoActionMenu';
import { useT } from '@/i18n';
import { ActiveFaehrteCard } from '@/features/tracking/components/ActiveFaehrteCard';
import { useActiveFaehrtenList } from '@/features/tracking/hooks/useActiveFaehrte';
import { reopenTarget } from '@/features/tracking/store/activeFaehrtenModel';
import { coerceTrackSegments } from '@/features/tracking/utils/trackSegments';
import { STACK_SCREEN_EDGES } from '@/lib/safeAreaEdges';

const FILTERS = ['Alle', 'Acker', 'Wiese', 'Wald'] as const;

const DEL_TITLE = 'Fährte löschen?';
const DEL_MSG   = 'Möchtest du diese Fährte wirklich löschen? Diese Aktion kann nicht rückgängig gemacht werden.';

export default function TrackHistorieScreen() {
  const router = useRouter();
  const { session } = useSession();
  const { dogs } = useDogs();

  const [dogId, setDogId]   = useState<string | null>(null);
  const [rows, setRows]     = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<(typeof FILTERS)[number]>('Alle');
  const { showToast, toast } = useToast();

  // Fährte löschen: optimistisch aus der Liste, dann Supabase (RLS = nur eigene).
  const handleDelete = useCallback(async (id: string) => {
    const prev = rows;
    setRows(rs => rs.filter(r => r.id !== id));
    const { error } = await deleteTrackSession(id);
    if (error) { setRows(prev); showToast('Training konnte nicht gelöscht werden.'); }
    else showToast('Training gelöscht');
  }, [rows, showToast]);

  // Löschen aus dem Schnellmenü: dieselbe Rückfrage wie beim Wischen, dann löschen.
  const confirmDelete = useCallback((id: string) => {
    Alert.alert(DEL_TITLE, DEL_MSG, [
      { text: 'Abbrechen', style: 'cancel' },
      { text: 'Löschen', style: 'destructive', onPress: () => handleDelete(id) },
    ]);
  }, [handleDelete]);

  // Schnellmenü (langer Druck): Öffnen wie Antippen, Löschen mit Rückfrage.
  // Vorher löste der lange Druck direkt die Lösch-Rückfrage aus.
  const { t } = useT();
  const [menuRow, setMenuRow] = useState<any | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const rowActions = (r: any): AnyvoMenuAction[] => [
    { key: 'open', label: t('common.open'), icon: 'open-outline', onPress: () => router.push(`/track/${r.id}` as never) },
    { key: 'delete', label: t('common.delete'), icon: 'trash-outline', destructive: true, onPress: () => confirmDelete(r.id) },
  ];

  const activeDog = dogs.find(d => d.id === dogId) ?? dogs[0] ?? null;
  const effectiveDogId = activeDog?.id ?? null;

  const load = useCallback(async () => {
    const uid = session?.user.id;
    if (!uid) { setLoading(false); return; }
    setLoading(true);
    const { data } = await getUserTrackSessions(uid);
    const all = (data ?? []).filter(r => r.status === 'completed');
    setRows(effectiveDogId ? all.filter(r => r.dog_id === effectiveDogId) : all);
    setLoading(false);
  }, [session?.user.id, effectiveDogId]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const visible = useMemo(
    () => rows.filter(r => filter === 'Alle' || (r.surface_types ?? []).some((sfc: string) => sfc.toLowerCase().includes(filter.toLowerCase()))),
    [rows, filter],
  );

  // Aktive (offene) Fährten — eigene Sektion GANZ OBEN, nicht zwischen den
  // abgeschlossenen Einträgen. Quelle ist die dog_id-basierte Registry.
  const active = useActiveFaehrtenList();
  const dogName = useCallback((dId: string) => dogs.find(d => d.id === dId)?.name, [dogs]);

  return (
    <SafeAreaView style={s.safe} edges={STACK_SCREEN_EDGES}>
      <FaehrtenHeader title="LOGBUCH" onBack={() => (router.canGoBack() ? router.back() : router.replace('/track' as never))} dog={activeDog} dogs={dogs} onDog={setDogId} />

      <ScrollView contentContainerStyle={s.content} showsVerticalScrollIndicator={false}>
        {/* Aktive Fährten (eigene Sektion, ganz oben) */}
        {active.length > 0 ? (
          <View style={{ marginBottom: 18 }}>
            <Text style={s.activeLabel}>AKTIVE FÄHRTEN</Text>
            <View style={{ gap: 10 }}>
              {active.map(e => (
                <ActiveFaehrteCard
                  key={e.dogId}
                  entry={e}
                  dogName={dogName(e.dogId)}
                  onOpen={() => router.push(reopenTarget(e) as never)}
                />
              ))}
            </View>
          </View>
        ) : null}

        <View style={s.filters}>
          {FILTERS.map(f => {
            const on = filter === f;
            return (
              <TouchableOpacity key={f} style={[s.chip, on && s.chipOn]} onPress={() => setFilter(f)} activeOpacity={0.8}>
                <Text style={[s.chipTxt, on && s.chipTxtOn]}>{f}</Text>
              </TouchableOpacity>
            );
          })}
        </View>

        {loading ? (
          <ActivityIndicator color={C.trackPrimary} style={{ marginTop: 30 }} />
        ) : visible.length === 0 ? (
          <View style={s.empty}>
            <Ionicons name="git-branch-outline" size={30} color={C.trackTextMut} />
            <Text style={s.emptyTxt}>Keine Fährten in dieser Auswahl.</Text>
          </View>
        ) : (
          <View style={{ gap: 11 }}>
            {visible.map(r => {
              const score = trackScore(r);
              const angles = r.corners_total ?? null;
              const objects = r.articles_total ?? null;
              const segmentCount = coerceTrackSegments(r.track_data?.segments).filter(s => s.status === 'completed').length;
              return (
                <SwipeableTrainingItem key={r.id} trainingId={r.id} onDelete={handleDelete} bottomGap={0} confirmTitle={DEL_TITLE} confirmMessage={DEL_MSG}>
                <TouchableOpacity style={s.row} activeOpacity={0.85}
                  onPress={() => router.push(`/track/${r.id}` as never)}
                  onLongPress={() => { setMenuRow(r); setMenuOpen(true); }} delayLongPress={350}
                  {...actionMenuA11y(rowActions(r))}>
                  <View style={s.sketch}>
                    <TrackSketch legs={angles} objects={objects} size={64} progress={1} />
                  </View>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <View style={s.titleLine}>
                      <Text style={s.surface}>{r.surface_types?.[0] ?? 'Fährte'}</Text>
                      <Text style={s.date}> · {relDate(r.session_date ?? r.created_at)}</Text>
                    </View>
                    <Text style={s.meta} numberOfLines={1}>
                      {r.distance_meters != null ? `${Math.round(r.distance_meters)} m` : '—'} · {angles ?? '—'} Winkel · {objects} Gegenst. · Teilstrecken: {segmentCount} · {fmtAge(r.lying_time_minutes)}
                    </Text>
                    {(() => {
                      const w = [
                        r.temperature != null ? `${Math.round(r.temperature)}°C` : null,
                        r.wind_speed != null ? `Wind ${Math.round(r.wind_speed)} km/h` : null,
                        r.wetter ?? null,
                      ].filter(Boolean).join(' · ');
                      return w ? (
                        <View style={s.weatherRow}>
                          <Ionicons name="partly-sunny-outline" size={11} color={C.trackTextMut} />
                          <Text style={s.weatherTxt} numberOfLines={1}>{w}</Text>
                        </View>
                      ) : null;
                    })()}
                    <View style={s.barTrack}>
                      <View style={[s.barFill, { width: `${score ?? 0}%`, backgroundColor: score != null && score >= 90 ? C.trackPrimary : '#7fe6b0' }]} />
                    </View>
                  </View>
                  <View style={{ alignItems: 'flex-end' }}>
                    <Text style={[s.score, { color: score != null && score >= 90 ? C.trackPrimary : C.trackText }]}>{score ?? '—'}</Text>
                    <Text style={s.scoreLabel}>PUNKTE</Text>
                  </View>
                </TouchableOpacity>
                </SwipeableTrainingItem>
              );
            })}
          </View>
        )}
        <View style={{ height: 40 }} />
      </ScrollView>
      <AnyvoActionMenu visible={menuOpen} onClose={() => setMenuOpen(false)}
        title={menuRow ? `${menuRow.surface_types?.[0] ?? 'Fährte'} · ${relDate(menuRow.session_date ?? menuRow.created_at)}` : undefined}
        actions={menuRow ? rowActions(menuRow) : []} />
      {toast}
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  safe:    { flex: 1, backgroundColor: C.trackBg },
  content: { paddingHorizontal: 18, paddingBottom: 16 },

  activeLabel: { fontSize: 10, color: C.trackTextSec, fontWeight: '800', letterSpacing: 1.4, marginBottom: 10 },
  filters: { flexDirection: 'row', gap: 8, marginBottom: 16 },
  chip:    { paddingHorizontal: 14, paddingVertical: 9, borderRadius: 12, backgroundColor: C.trackCard, borderWidth: 1, borderColor: C.trackBorder },
  chipOn:  { backgroundColor: C.trackPrimaryDk + '22', borderColor: C.trackPrimary },
  chipTxt: { fontSize: 13, color: C.trackTextSec, fontWeight: '600' },
  chipTxtOn:{ color: C.trackPrimary, fontWeight: '700' },

  row:     { flexDirection: 'row', alignItems: 'center', gap: 13, padding: 13, borderRadius: 20, backgroundColor: C.trackCard, borderWidth: 1, borderColor: C.trackBorder },
  sketch:  { width: 64, height: 64, borderRadius: 14, overflow: 'hidden', backgroundColor: '#0a1310', borderWidth: 1, borderColor: C.trackBorder },
  titleLine:{ flexDirection: 'row', alignItems: 'center', marginBottom: 3 },
  surface: { fontSize: 14.5, color: C.trackText, fontWeight: '800' },
  date:    { fontSize: 11, color: C.trackTextMut },
  meta:    { fontSize: 11.5, color: C.trackTextSec },
  weatherRow: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 3 },
  weatherTxt: { fontSize: 11, color: C.trackTextMut, fontWeight: '600', flexShrink: 1 },
  barTrack:{ marginTop: 7, height: 5, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.07)', overflow: 'hidden' },
  barFill: { height: '100%', borderRadius: 3 },
  score:   { fontSize: 24, fontWeight: '900', letterSpacing: -0.5 },
  scoreLabel:{ fontSize: 8, color: C.trackTextSec, fontWeight: '700', letterSpacing: 1 },

  empty:   { alignItems: 'center', gap: 10, marginTop: 50 },
  emptyTxt:{ fontSize: 13, color: C.trackTextMut },
});
