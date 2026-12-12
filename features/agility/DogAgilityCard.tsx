import { useCallback, useMemo, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import { C } from '@/constants/colors';
import { useT } from '@/i18n';
import { useAgilityT } from './i18n';
import { formatRunTime, runsSince, statsFor } from './model';
import { listAgilitySessions, type AgilitySession } from './repository';
import { KpiRow } from './ui';

// Agility-Fortschritt im Hundeprofil. Erscheint nur, wenn der Hund schon gemessene
// Läufe hat; führt in den ganzen Fortschritt (Bestzeit je Woche, Fehlerorte).
export function DogAgilityCard({ userId, dogId }: { userId: string; dogId: string }) {
  const t = useAgilityT();
  const { locale } = useT();
  const router = useRouter();
  const [sessions, setSessions] = useState<AgilitySession[]>([]);

  useFocusEffect(useCallback(() => {
    let alive = true;
    void listAgilitySessions(userId, dogId).then(l => { if (alive) setSessions(l); }).catch(() => {});
    return () => { alive = false; };
  }, [userId, dogId]));

  const stats = useMemo(() => statsFor(runsSince(sessions.flatMap(s => s.data.runs), 30)), [sessions]);
  if (sessions.length === 0) return null;

  return (
    <View style={s.card} testID="dog-agility-card">
      <View style={s.head}>
        <Text style={s.title}>{`${t('progressTitle')} · ${t('progress30')}`}</Text>
      </View>
      <KpiRow items={[
        { value: String(stats.runs), label: t('kpiRuns') },
        { value: stats.cleanPct != null ? `${stats.cleanPct} %` : '–', label: t('kpiClean'), accent: true },
        { value: stats.bestTimeMs != null ? `${formatRunTime(stats.bestTimeMs, locale ?? 'de')} ${t('sec')}` : '–', label: t('kpiBest') },
      ]} />
      <TouchableOpacity accessibilityRole="button" style={s.link} onPress={() => router.push({ pathname: '/agility/progress', params: { dogId } } as never)}>
        <Text style={s.linkTxt}>{t('progressLink')}</Text>
        <Ionicons name="chevron-forward" size={16} color={C.accent} />
      </TouchableOpacity>
    </View>
  );
}

const s = StyleSheet.create({
  card: { backgroundColor: C.card, borderRadius: 18, borderWidth: 1, borderColor: C.border, padding: 14, marginBottom: 12 },
  head: { flexDirection: 'row', alignItems: 'center', marginBottom: 10 },
  title: { color: C.white, fontSize: 16, fontWeight: '800' },
  link: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4, minHeight: 44 },
  linkTxt: { color: C.accent, fontSize: 14, fontWeight: '700' },
});
