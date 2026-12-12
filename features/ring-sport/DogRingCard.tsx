import { useCallback, useMemo, useState } from 'react';
import { Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import { C } from '@/constants/colors';
import { useT } from '@/i18n';
import { classById, exerciseById, nameOf, type RingSport } from './catalog';
import { RING_SPORTS, formatPoints, statsFor } from './model';
import { listRingSessions, type RingSession } from './repository';
import { useRingT } from './i18n';
import { StatRow, ringStyles as s } from './ui';

// Obedience-/Mondioring-Stand im Hundeprofil. Erscheint je Sparte nur, wenn der Hund
// dort schon bewertete Trainings hat; zeigt die zuletzt trainierte Klasse.
export function DogRingCard({ userId, dogId }: { userId: string; dogId: string }) {
  const [bySport, setBySport] = useState<Partial<Record<RingSport, RingSession[]>>>({});
  useFocusEffect(useCallback(() => {
    let alive = true;
    for (const sport of RING_SPORTS) {
      void listRingSessions(userId, sport, dogId).then(l => { if (alive) setBySport(prev => ({ ...prev, [sport]: l })); }).catch(() => {});
    }
    return () => { alive = false; };
  }, [userId, dogId]));
  return (
    <>
      {RING_SPORTS.map(sport => (bySport[sport]?.length ? <SportCard key={sport} sport={sport} sessions={bySport[sport]!} dogId={dogId} /> : null))}
    </>
  );
}

function SportCard({ sport, sessions, dogId }: { sport: RingSport; sessions: RingSession[]; dogId: string }) {
  const t = useRingT();
  const { locale } = useT();
  const router = useRouter();
  const p = sport === 'obedience' ? 'ob' : 'mr';
  const classId = sessions[0].data.classId;
  const cls = classById(classId);
  const [now] = useState(() => Date.now());
  const stats = useMemo(() => statsFor(sessions.map(x => x.data), classId, now - 30 * 86400_000), [sessions, classId, now]);
  if (!cls) return null;
  const weakest = stats.weakest ? exerciseById(cls, stats.weakest.exerciseId) : null;
  return (
    <View style={s.card} testID={`dog-ring-card-${sport}`}>
      <Text style={[s.body, { fontWeight: '800', marginBottom: 6 }]}>{t('dogCardTitle', { sport: t(`${p}.title`), cls: nameOf(cls.label, locale) })}</Text>
      {stats.lastMock && <StatRow label={t('lastMock')} value={`${formatPoints(stats.lastMock.points, locale)} / ${stats.lastMock.max}`} />}
      {weakest && <StatRow label={t(`${p}.weakest`)} value={nameOf(weakest.name, locale)} />}
      <TouchableOpacity accessibilityRole="button" style={[s.linkBtn, { flexDirection: 'row', gap: 4 }]}
        onPress={() => router.push({ pathname: '/ring/progress', params: { sport, dogId } } as never)}>
        <Text style={s.link}>{t('progressLink')}</Text>
        <Ionicons name="chevron-forward" size={16} color={C.accent} />
      </TouchableOpacity>
    </View>
  );
}
