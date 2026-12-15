import { useCallback, useMemo, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, TouchableOpacity, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { C } from '@/constants/colors';
import { useT } from '@/i18n';
import { useSession } from '@/hooks/useSession';
import { useDogs } from '@/hooks/useDogs';
import { useAgilityT } from '@/features/agility/i18n';
import { bestPerWeek, formatRunTime, runsSince, statsFor } from '@/features/agility/model';
import { listAgilitySessions, type AgilitySession } from '@/features/agility/repository';
import { PremiumInlineUpsell } from '@/components/subscription/PremiumInlineUpsell';
import { useCapabilities } from '@/hooks/useCapabilities';
import { HotspotBars, KpiRow, WeekChart, agilityStyles, useHotspotLabel } from '@/features/agility/ui';

// Fortschritt eines Hundes: Läufe, Anteil fehlerfrei, Bestzeit (30 Tage), Bestzeit je
// Woche und wo die Fehler passieren. Von dort direkt gezielt das Problemgerät üben.
// Newbie (Entscheid 15.12.2026): nur die letzten 3 Trainings, ohne Wochenverlauf; der
// ganze Verlauf ist Active (gleiche Logik wie Analyse). Gespeichert bleibt alles.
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
  const [sessions, setSessions] = useState<AgilitySession[] | null>(null);
  const { can, loading: capLoading } = useCapabilities();
  const full = can('training.analytics');

  useFocusEffect(useCallback(() => {
    if (!uid || !dogId) return;
    let alive = true;
    void listAgilitySessions(uid, dogId).then(l => { if (alive) setSessions(l); }).catch(() => { if (alive) setSessions([]); });
    return () => { alive = false; };
  }, [uid, dogId]));

  // Neueste zuerst (Repository sortiert); Newbie sieht die letzten 3 Trainings.
  const shown = useMemo(() => (full ? sessions ?? [] : (sessions ?? []).slice(0, 3)), [sessions, full]);
  const runs = useMemo(() => shown.flatMap(s => s.data.runs), [shown]);
  const recent = useMemo(() => (full ? runsSince(runs, 30) : runs), [runs, full]);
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
        <Text style={s.h1} accessibilityRole="header">{t(full ? 'progress30' : 'progressLast3')}</Text>
        {sessions == null || capLoading ? <ActivityIndicator color={C.accent} /> : runs.length === 0 ? (
          <View style={agilityStyles.card}><Text style={agilityStyles.muted}>{t('noRunsYet')}</Text></View>
        ) : (
          <>
            <KpiRow items={[
              { value: String(stats.runs), label: t('kpiRuns') },
              { value: stats.cleanPct != null ? `${stats.cleanPct} %` : '–', label: t('kpiClean'), accent: true },
              { value: stats.bestTimeMs != null ? `${formatRunTime(stats.bestTimeMs, loc)} ${t('sec')}` : '–', label: t('kpiBest') },
            ]} />
            {full && weeks.length > 0 && (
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
            {!full && <View style={{ marginTop: 12 }}><PremiumInlineUpsell title={t('progressUpsell')} /></View>}
          </>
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
