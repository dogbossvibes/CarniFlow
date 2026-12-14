import { useCallback, useMemo, useState } from 'react';
import { ActivityIndicator, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { C } from '@/constants/colors';
import { useT } from '@/i18n';
import { formatDate } from '@/i18n/format';
import { useSession } from '@/hooks/useSession';
import { useDogs } from '@/hooks/useDogs';
import { classById, exerciseById, nameOf, type RingSport } from '@/features/ring-sport/catalog';
import { formatPoints, isComplete, totals } from '@/features/ring-sport/model';
import { listRingSessions, type RingSession } from '@/features/ring-sport/repository';
import { exerciseAverages } from '@/features/ring-sport/progress';
import { useRingT } from '@/features/ring-sport/i18n';
import { PremiumInlineUpsell } from '@/components/subscription/PremiumInlineUpsell';
import { useCapabilities } from '@/hooks/useCapabilities';
import { Header, ScoreBar, StatRow, ringStyles as s } from '@/features/ring-sport/ui';

// Ganzer Fortschritt eines Hundes in Obedience bzw. Mondioring: Schnitt je Übung
// (letzte 90 Tage, schwächste zuerst) und die letzten Trainings.
// Newbie (Entscheid 15.12.2026): nur die letzten 3 Trainings; der ganze Verlauf ist Active
// (gleiche Logik wie Analyse). Gespeichert bleibt alles.
export default function RingProgressScreen() {
  const params = useLocalSearchParams<{ sport?: string; dogId?: string }>();
  const sport: RingSport = params.sport === 'mondioring' ? 'mondioring' : 'obedience';
  const p = sport === 'obedience' ? 'ob' : 'mr';
  const t = useRingT();
  const { t: tc, locale } = useT();
  const router = useRouter();
  const { session } = useSession();
  const uid = session?.user?.id ?? null;
  const { dogs } = useDogs();
  const dogId = params.dogId || null;
  const dog = dogs.find(d => d.id === dogId);
  const [sessions, setSessions] = useState<RingSession[] | null>(null);
  const [now] = useState(() => Date.now());
  const { can, loading: capLoading } = useCapabilities();
  const full = can('training.analytics');
  // Neueste zuerst (Repository sortiert); Newbie sieht die letzten 3 Trainings.
  const shown = useMemo(() => (sessions == null ? null : full ? sessions : sessions.slice(0, 3)), [sessions, full]);

  useFocusEffect(useCallback(() => {
    if (!uid || !dogId) { setSessions([]); return; }
    let alive = true;
    void listRingSessions(uid, sport, dogId).then(l => { if (alive) setSessions(l); }).catch(() => { if (alive) setSessions([]); });
    return () => { alive = false; };
  }, [uid, dogId, sport]));

  const averages = useMemo(() => exerciseAverages((shown ?? []).map(x => x.data), now - 90 * 86400_000), [shown, now]);
  const back = () => (router.canGoBack() ? router.back() : router.replace({ pathname: '/ring', params: { sport } } as never));

  return (
    <SafeAreaView style={s.safe} edges={['top', 'bottom']}>
      <Header title={`${t(`${p}.title`)} · ${t('progressTitle')}`} onBack={back} backLabel={tc('common.back')} />
      <ScrollView contentContainerStyle={s.content}>
        {dog && <Text style={s.small}>{dog.name}</Text>}
        {shown == null || capLoading ? <ActivityIndicator color={C.accent} style={{ marginTop: 40 }} /> : (
          <>
            {averages.length > 0 && (
              <>
                <Text style={s.small}>{t('perExercise')}</Text>
                {averages.map(group => {
                  const cls = classById(group.classId);
                  if (!cls) return null;
                  return (
                    <View key={group.classId} style={s.card} testID={`ring-avg-${group.classId}`}>
                      <Text style={[s.body, { fontWeight: '800', marginBottom: 4 }]}>{nameOf(cls.label, locale)}</Text>
                      {group.rows.map(r => {
                        const ex = exerciseById(cls, r.exerciseId);
                        if (!ex) return null;
                        return (
                          <View key={r.exerciseId} style={{ marginBottom: 6 }}>
                            <StatRow label={nameOf(ex.name, locale)}
                              value={r.avgGrade != null ? t('avgGrade', { grade: formatPoints(r.avgGrade, locale) }) : t('avgPct', { pct: Math.round(r.avgPct * 100) })} />
                            <ScoreBar value={r.avgPct} max={1} />
                            <Text style={[s.muted, { fontSize: 11.5 }]}>{t('timesScored', { count: r.count })}</Text>
                          </View>
                        );
                      })}
                    </View>
                  );
                })}
              </>
            )}
            <Text style={[s.small, { marginTop: 12 }]}>{t('history')}</Text>
            <View style={s.card}>
              {shown.length === 0 ? <Text style={s.muted}>{t('noScoresYet')}</Text> : shown.slice(0, 30).map(x => {
                const cls = classById(x.data.classId);
                const tot = totals(x.data);
                return (
                  <StatRow key={x.id} label={formatDate(new Date(x.data.startedAt), undefined, locale ?? 'de')}
                    value={t('historyItem', {
                      cls: cls ? nameOf(cls.label, locale) : '', count: x.data.results.length,
                      points: formatPoints(tot.points, locale), max: isComplete(x.data) && cls ? cls.maxTotal : tot.max,
                    })} />
                );
              })}
            </View>
            {!full && <View style={{ marginTop: 12 }}><PremiumInlineUpsell title={t('progressUpsell')} /></View>}
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}
