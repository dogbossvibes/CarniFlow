import { useCallback, useMemo, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, TouchableOpacity, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { C } from '@/constants/colors';
import { useT } from '@/i18n';
import { useSession } from '@/hooks/useSession';
import { useDogs } from '@/hooks/useDogs';
import { useCapabilities } from '@/hooks/useCapabilities';
import { progressSessionsFor } from '@/features/subscription/progressPreview';
import { PremiumInlineUpsell } from '@/components/subscription/PremiumInlineUpsell';
import { useAgilityT } from '@/features/agility/i18n';
import { bestPerWeek, formatRunTime, runsSince, statsFor } from '@/features/agility/model';
import { listAgilitySessions, type AgilitySession } from '@/features/agility/repository';
import { HotspotBars, KpiRow, WeekChart, agilityStyles, useHotspotLabel } from '@/features/agility/ui';

// Fortschritt eines Hundes: Läufe, Anteil fehlerfrei, Bestzeit (30 Tage), Bestzeit je
// Woche und wo die Fehler passieren. Von dort direkt gezielt das Problemgerät üben.
export default function AgilityProgressScreen() {
  const t = useAgilityT();
  const { t: tc, locale } = useT();
  const router = useRouter();
  const { width } = useWindowDimensions();
  const { dogId } = useLocalSearchParams<{ dogId?: string }>();
  const { session } = useSession();
  const uid = session?.user?.id ?? null;
  const { dogs } = useDogs();
  const dog = dogs.find(d => d.id === dogId);
  const [loaded, setLoaded] = useState<AgilitySession[] | null>(null);
  const { isPro, loading: capLoading } = useCapabilities();
  // Newbie: nur die letzten 3 Trainings (Entscheid 2026-12-15). Bis das Abo bekannt ist: laden.
  const sessions = useMemo(() => (loaded == null || capLoading ? null : progressSessionsFor(loaded, isPro)), [loaded, capLoading, isPro]);

  useFocusEffect(useCallback(() => {
    if (!uid || !dogId) return;
    let alive = true;
    void listAgilitySessions(uid, dogId).then(l => { if (alive) setLoaded(l); }).catch(() => { if (alive) setLoaded([]); });
    return () => { alive = false; };
  }, [uid, dogId]));

  const runs = useMemo(() => (sessions ?? []).flatMap(s => s.data.runs), [sessions]);
  const recent = useMemo(() => runsSince(runs, 30), [runs]);
  const stats = useMemo(() => statsFor(recent), [recent]);
  const weeks = useMemo(() => bestPerWeek(runs, 6), [runs]);
  const top = stats.hotspots[0];
  const hotspotLabel = useHotspotLabel();
  const loc = locale ?? 'de';

  return (
    <SafeAreaView style={s.safe} edges={['top', 'bottom']}>
      <View style={s.header}>
        <TouchableOpacity accessibilityRole="button" accessibilityLabel={tc('common.back')} onPress={() => router.back()} style={s.iconBtn}>
          <Ionicons name="chevron-back" size={22} color={C.white} />
        </TouchableOpacity>
        <View style={s.iconBtn} />
      </View>
      <ScrollView contentContainerStyle={s.content}>
        <Text style={s.eyebrow}>{`${dog?.name ?? ''} · ${t('progressTitle')}`}</Text>
        <Text style={s.h1} accessibilityRole="header">{t('progress30')}</Text>
        {sessions == null ? <ActivityIndicator color={C.accent} /> : runs.length === 0 ? (
          <View style={agilityStyles.card}><Text style={agilityStyles.muted}>{t('noRunsYet')}</Text></View>
        ) : (
          <>
            <KpiRow items={[
              { value: String(stats.runs), label: t('kpiRuns') },
              { value: stats.cleanPct != null ? `${stats.cleanPct} %` : '–', label: t('kpiClean'), accent: true },
              { value: stats.bestTimeMs != null ? `${formatRunTime(stats.bestTimeMs, loc)} ${t('sec')}` : '–', label: t('kpiBest') },
            ]} />
            {weeks.length > 0 && (
              <View style={agilityStyles.card} testID="agility-week-chart">
                <Text style={agilityStyles.cardTitle}>{t('bestPerWeek')}</Text>
                <View style={{ marginTop: 8 }}><WeekChart weeks={weeks} locale={loc} width={Math.min(width, 520) - 70} /></View>
              </View>
            )}
            <View style={agilityStyles.card} testID="agility-hotspots">
              <Text style={agilityStyles.cardTitle}>{t('whereFaults')}</Text>
              {stats.hotspots.length ? <HotspotBars hotspots={stats.hotspots} /> : <Text style={[agilityStyles.muted, { marginTop: 6 }]}>{t('whereFaultsEmpty')}</Text>}
            </View>
            {top && (
              <TouchableOpacity accessibilityRole="button" style={s.goal}
                onPress={() => router.push({ pathname: '/agility', params: { dogId: dogId ?? '', mode: 'obstacle' } } as never)}>
                <Text style={s.goalTxt}>{t('practiceSpot', { spot: hotspotLabel(top) })}</Text>
              </TouchableOpacity>
            )}
          </>
        )}
        {sessions != null && !isPro && (
          <View style={{ marginTop: 14 }} testID="agility-progress-upsell">
            <PremiumInlineUpsell title={tc('premiumUpsell.fullProgress')} subtitle={tc('premiumUpsell.fullProgressSub')} ctaLabel={tc('premiumUpsell.ctaShort')} />
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: C.bg },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 4 },
  iconBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  content: { paddingHorizontal: 20, paddingBottom: 40 },
  eyebrow: { color: C.accent, fontSize: 12, fontWeight: '800', letterSpacing: 1.2, textTransform: 'uppercase' },
  h1: { color: C.white, fontSize: 24, fontWeight: '800', marginTop: 4, marginBottom: 14 },
  goal: { minHeight: 52, borderRadius: 999, borderWidth: 1, borderColor: C.accent, alignItems: 'center', justifyContent: 'center', marginTop: 4 },
  goalTxt: { color: C.accent, fontSize: 15, fontWeight: '800' },
});
