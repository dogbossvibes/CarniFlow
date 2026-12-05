import { useCallback, useMemo, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import { C } from '@/constants/colors';
import { useT } from '@/i18n';
import { useSession } from '@/hooks/useSession';
import { useDogs } from '@/hooks/useDogs';
import { listZughundRuns, toLoadRuns, type ZughundSummary } from '@/features/zughund/history';
import { dogLoad } from '@/features/zughund/model';
import { getActiveRun, loadStoredRun, type ActiveRun } from '@/features/zughund/recorder';
import { useZughundT, type ZughundKey } from '@/features/zughund/i18n';
import { formatClock, formatKm, formatOneDecimal, ZUGHUND_ACCENT as ACCENT } from '@/features/zughund/ui';

// Zughundesport-Übersicht: Lauf starten, unterbrochenen Lauf fortsetzen,
// Belastung je Hund (letzte 7 Tage) und Verlauf. Nur lesend.
export default function ZughundOverviewScreen() {
  const t = useZughundT();
  const { locale } = useT();
  const comma = locale !== 'en';
  const router = useRouter();
  const { session } = useSession();
  const { dogs } = useDogs();
  const uid = session?.user?.id ?? null;
  const [runs, setRuns] = useState<ZughundSummary[] | null>(null);
  const [pending, setPending] = useState<ActiveRun | null>(null);
  const [loadedAt, setLoadedAt] = useState(0);

  useFocusEffect(useCallback(() => {
    if (!uid) return;
    let alive = true;
    void listZughundRuns(uid).then(list => { if (alive) { setRuns(list); setLoadedAt(Date.now()); } });
    void (async () => {
      const stored = getActiveRun() ?? await loadStoredRun();
      if (alive) setPending(stored && stored.userId === uid ? stored : null);
    })();
    return () => { alive = false; };
  }, [uid]));

  const loads = useMemo(() => {
    const lr = toLoadRuns(runs ?? []);
    return dogs.map(d => ({ dog: d, load: dogLoad(lr, d.id, loadedAt) })).filter(x => x.load.level !== 'none' || x.load.avgKm != null);
  }, [runs, dogs, loadedAt]);
  const dogName = (id: string) => dogs.find(d => d.id === id)?.name ?? '—';

  return (
    <SafeAreaView style={s.safe} edges={['top', 'bottom']}>
      <View style={s.header}>
        <TouchableOpacity accessibilityRole="button" accessibilityLabel={t('back')} onPress={() => router.back()} style={s.iconBtn}>
          <Ionicons name="chevron-back" size={22} color={C.white} />
        </TouchableOpacity>
        <Text style={s.title}>{t('overviewTitle')}</Text>
        <View style={s.iconBtn} />
      </View>
      <ScrollView contentContainerStyle={s.content}>
        {pending ? (
          <View style={s.resume} testID="zughund-resume">
            <Text style={s.resumeTitle}>{t('resumeTitle')}</Text>
            <Text style={s.meta}>{t('resumeBody', { time: new Date(pending.startedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) })}</Text>
            <View style={s.resumeRow}>
              <TouchableOpacity accessibilityRole="button" style={s.secondary} onPress={() => router.push({ pathname: '/zughund/run', params: { resume: 'finish' } } as never)}>
                <Text style={s.secondaryText}>{t('resumeFinish')}</Text>
              </TouchableOpacity>
              <TouchableOpacity accessibilityRole="button" style={[s.secondary, { borderColor: C.accent }]} onPress={() => router.push({ pathname: '/zughund/run', params: { resume: 'continue' } } as never)}>
                <Text style={[s.secondaryText, { color: C.accent }]}>{t('resumeContinue')}</Text>
              </TouchableOpacity>
            </View>
          </View>
        ) : (
          <TouchableOpacity accessibilityRole="button" testID="zughund-overview-start" style={s.primary} onPress={() => router.push('/zughund/run' as never)}>
            <Ionicons name="play" size={18} color={C.accentText} />
            <Text style={s.primaryText}>{t('startRun')}</Text>
          </TouchableOpacity>
        )}

        {loads.length > 0 && (
          <>
            <Text style={s.label}>{t('loadTitle')}</Text>
            <View style={s.card}>
              {loads.map(({ dog, load }) => (
                <View key={dog.id} style={s.loadRow}>
                  <Text style={s.itemTitle}>{dog.name}</Text>
                  <Text style={[s.loadValue, load.level === 'high' && { color: C.warning }]}>{`${formatOneDecimal(load.weekKm, comma)} km`}</Text>
                </View>
              ))}
            </View>
          </>
        )}

        <Text style={s.label}>{t('historyTitle')}</Text>
        {runs == null ? <ActivityIndicator color={ACCENT} /> : runs.length === 0 ? (
          <Text style={s.meta}>{t('historyEmpty')}</Text>
        ) : runs.map(r => (
          <TouchableOpacity key={r.id} accessibilityRole="button" style={s.item} onPress={() => router.push(`/zughund/${r.id}` as never)}>
            <View style={{ flex: 1 }}>
              <Text style={s.itemTitle}>{[r.discipline ? t(`disc.${r.discipline}` as ZughundKey) : t('overviewTitle'), r.dogIds.map(dogName).join(', ')].join(' · ')}</Text>
              <Text style={s.meta}>{[
                r.startedAt ? new Date(r.startedAt).toLocaleDateString() : null,
                `${formatKm(r.distanceM, comma)} km`,
                formatClock(r.durationS),
              ].filter(Boolean).join(' · ')}</Text>
            </View>
            <Ionicons name="chevron-forward" size={18} color={C.muted} />
          </TouchableOpacity>
        ))}
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: C.bg },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 8 },
  title: { color: C.white, fontSize: 18, fontWeight: '800' },
  iconBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  content: { paddingHorizontal: 20, paddingBottom: 32 },
  primary: { minHeight: 56, borderRadius: 18, backgroundColor: C.accent, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 8 },
  primaryText: { color: C.accentText, fontSize: 16, fontWeight: '800' },
  resume: { backgroundColor: C.card, borderRadius: 18, borderWidth: 1, borderColor: C.warning, padding: 14 },
  resumeTitle: { color: C.white, fontSize: 16, fontWeight: '800' },
  resumeRow: { flexDirection: 'row', gap: 10, marginTop: 12 },
  secondary: { flex: 1, minHeight: 48, borderRadius: 14, borderWidth: 1, borderColor: C.borderLight, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8 },
  secondaryText: { color: C.white, fontSize: 14, fontWeight: '700', textAlign: 'center' },
  label: { color: C.muted, fontSize: 12, fontWeight: '700', marginTop: 22, marginBottom: 8, textTransform: 'uppercase', letterSpacing: 1 },
  card: { backgroundColor: C.card, borderRadius: 18, borderWidth: 1, borderColor: C.border, padding: 14, gap: 10 },
  loadRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  loadValue: { color: C.white, fontSize: 16, fontWeight: '800' },
  meta: { color: C.textMuted, fontSize: 13, marginTop: 4 },
  item: { flexDirection: 'row', alignItems: 'center', minHeight: 56, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: C.border },
  itemTitle: { color: C.white, fontSize: 15, fontWeight: '700' },
});
