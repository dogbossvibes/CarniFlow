import { useCallback, useMemo, useState } from 'react';
import { ActivityIndicator, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { C } from '@/constants/colors';
import { useT } from '@/i18n';
import { formatDate } from '@/i18n/format';
import { useSession } from '@/hooks/useSession';
import { useDogs } from '@/hooks/useDogs';
import { useCapabilities } from '@/hooks/useCapabilities';
import { progressSessionsFor } from '@/features/subscription/progressPreview';
import { PremiumInlineUpsell } from '@/components/subscription/PremiumInlineUpsell';
import { classById, exerciseById, nameOf, type RingSport } from '@/features/ring-sport/catalog';
import { formatPoints, isComplete, totals } from '@/features/ring-sport/model';
import { listRingSessions, type RingSession } from '@/features/ring-sport/repository';
import { exerciseAverages } from '@/features/ring-sport/progress';
import { useRingT } from '@/features/ring-sport/i18n';
import { Header, ScoreBar, StatRow, ringStyles as s } from '@/features/ring-sport/ui';

// Ganzer Fortschritt eines Hundes in Obedience bzw. Mondioring: Schnitt je Übung
// (letzte 90 Tage, schwächste zuerst) und die letzten Trainings.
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
  const [loaded, setLoaded] = useState<RingSession[] | null>(null);
  const { isPro, loading: capLoading } = useCapabilities();
  // Newbie: nur die letzten 3 Trainings (Entscheid 2026-12-15). Bis das Abo bekannt ist: laden.
  const sessions = useMemo(() => (loaded == null || capLoading ? null : progressSessionsFor(loaded, isPro)), [loaded, capLoading, isPro]);
  const [now] = useState(() => Date.now());

  useFocusEffect(useCallback(() => {
    if (!uid || !dogId) { setLoaded([]); return; }
    let alive = true;
    void listRingSessions(uid, sport, dogId).then(l => { if (alive) setLoaded(l); }).catch(() => { if (alive) setLoaded([]); });
    return () => { alive = false; };
  }, [uid, dogId, sport]));

  const averages = useMemo(() => exerciseAverages((sessions ?? []).map(x => x.data), now - 90 * 86400_000), [sessions, now]);
  const back = () => (router.canGoBack() ? router.back() : router.replace({ pathname: '/ring', params: { sport } } as never));

  return (
    <SafeAreaView style={s.safe} edges={['top', 'bottom']}>
      <Header title={`${t(`${p}.title`)} · ${t('progressTitle')}`} onBack={back} backLabel={tc('common.back')} />
      <ScrollView contentContainerStyle={s.content}>
        {dog && <Text style={s.small}>{dog.name}</Text>}
        {sessions == null ? <ActivityIndicator color={C.accent} style={{ marginTop: 40 }} /> : (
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
              {sessions.length === 0 ? <Text style={s.muted}>{t('noScoresYet')}</Text> : sessions.slice(0, 30).map(x => {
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
            {!isPro && (
              <View style={{ marginTop: 14 }} testID="ring-progress-upsell">
                <PremiumInlineUpsell title={tc('premiumUpsell.fullProgress')} subtitle={tc('premiumUpsell.fullProgressSub')} ctaLabel={tc('premiumUpsell.ctaShort')} />
              </View>
            )}
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}
