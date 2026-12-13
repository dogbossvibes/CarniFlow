import { HelpButton } from '@/components/help/HelpButton';
import { useCallback, useMemo, useState } from 'react';
import { ActivityIndicator, Alert, FlatList, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { C } from '@/constants/colors';
import { useT } from '@/i18n';
import { formatDate, formatTime } from '@/i18n/format';
import { useSession } from '@/hooks/useSession';
import { useDogs } from '@/hooks/useDogs';
import { syncNow } from '@/features/sync/services/syncEngine';
import { useGassiT } from '@/features/gassi/i18n';
import { formatAmount, formatKm, formatTarget, resolveGoal, weekProgress } from '@/features/gassi/model';
import { deleteLocalWalk, type WalkSummary } from '@/features/gassi/repository';
import { dropWalkFromWeek, useGassiWeek } from '@/features/gassi/useGassiWeek';
import { GassiHomeCard } from '@/features/gassi/GassiHomeCard';

// Gassi-Übersicht: Start-Karte, Woche je Hund (Tipp → Ziel), Verlauf mit Löschen.
// Löschen nur auf ausdrücklichen Wunsch und nur Spaziergänge (type 'gassi').

export default function GassiOverviewScreen() {
  const t = useGassiT();
  const { locale } = useT();
  const router = useRouter();
  const { session } = useSession();
  const uid = session?.user?.id ?? null;
  const { dogs } = useDogs();
  const week = useGassiWeek(uid);
  const comma = locale !== 'en';
  const [busy, setBusy] = useState<string | null>(null);
  const now = week.at;

  const dogName = useCallback((id: string) => dogs.find(d => d.id === id)?.name ?? '—', [dogs]);

  const remove = useCallback((w: WalkSummary) => {
    if (!uid) return;
    Alert.alert(t('deleteTitle'), t('deleteBody'), [
      { text: t('cancel'), style: 'cancel' },
      {
        text: t('delete'), style: 'destructive', onPress: () => {
          setBusy(w.id);
          void deleteLocalWalk(w.id, uid)
            .then(ok => {
              if (!ok) { Alert.alert(t('deleteFailed')); return; }
              dropWalkFromWeek(w.id);
              void syncNow().catch(() => {});
            })
            .catch(() => Alert.alert(t('deleteFailed')))
            .finally(() => setBusy(null));
        },
      },
    ]);
  }, [uid, t]);

  const header = useMemo(() => (
    <View>
      <GassiHomeCard dogs={dogs} showOverviewLink={false} />
      {dogs.length > 0 && (
        <View style={s.card}>
          <Text style={s.section}>{t('weekTitle')}</Text>
          {dogs.map(d => {
            const goal = resolveGoal(week.goals, d.id, d.birth_date ?? null, now);
            const p = weekProgress(week.walks, d.id, goal, now);
            return (
              <TouchableOpacity key={d.id} style={s.dogRow} onPress={() => router.push(`/gassi/goal/${d.id}` as never)}
                accessibilityRole="button" accessibilityHint={t('editGoal')}>
                <View style={{ flex: 1 }}>
                  <Text style={s.dogName}>{d.name}</Text>
                  <Text style={s.muted}>
                    {goal.unit === 'none'
                      ? `${formatAmount(p.done, 'min', comma)} · ${t('noGoal')}`
                      : `${t('ringOf', { done: formatAmount(p.done, goal.unit, comma), target: formatTarget(goal.target, goal.unit, comma) })} · ${Math.round(p.ratio * 100)} %`}
                  </Text>
                  {goal.unit !== 'none' && <View style={s.bar}><View style={[s.barFill, { width: `${Math.round(p.ratio * 100)}%` }]} /></View>}
                </View>
                <Ionicons name="chevron-forward" size={18} color={C.textMuted} />
              </TouchableOpacity>
            );
          })}
        </View>
      )}
      <Text style={[s.section, { marginTop: 22 }]}>{t('historyTitle')}</Text>
      <Text style={[s.muted, { marginBottom: 10 }]}>{t('notTraining')}</Text>
    </View>
  ), [dogs, week.goals, week.walks, now, router, t, comma]);

  const renderItem = useCallback(({ item: w }: { item: WalkSummary }) => {
    const d = w.startedAt ? new Date(w.startedAt) : null;
    const when = d ? `${formatDate(d, { weekday: 'short', day: 'numeric', month: 'short' }, locale)} · ${formatTime(d, undefined, locale)}` : '—';
    const marks = w.marks.pee || w.marks.poo ? `  ·  💧\u00a0${w.marks.pee}  💩\u00a0${w.marks.poo}` : '';
    return (
      <View style={s.walkRow}>
        <Text style={{ fontSize: 22 }}>🐾</Text>
        <View style={{ flex: 1 }}>
          <Text style={s.dogName} numberOfLines={1}>{w.dogIds.map(dogName).join(', ')}</Text>
          <Text style={s.muted}>{when}</Text>
          <Text style={s.muted}>{`${formatAmount(w.durationS / 60, 'min', comma)} · ${formatKm(w.distanceM, comma)} km${marks}`}</Text>
        </View>
        {busy === w.id ? <ActivityIndicator color={C.accent} /> : (
          <TouchableOpacity onPress={() => remove(w)} accessibilityRole="button" accessibilityLabel={`${t('delete')}: ${when}`} hitSlop={10} style={s.iconBtn}>
            <Ionicons name="trash-outline" size={20} color={C.textMuted} />
          </TouchableOpacity>
        )}
      </View>
    );
  }, [locale, comma, dogName, busy, remove, t]);

  return (
    <SafeAreaView style={s.safe} edges={['top']}>
      <View style={s.top}>
        <TouchableOpacity onPress={() => router.back()} accessibilityRole="button" accessibilityLabel={t('back')} style={s.iconBtn}>
          <Ionicons name="chevron-back" size={24} color={C.white} />
        </TouchableOpacity>
        <Text style={s.title} accessibilityRole="header">{t('overviewTitle')}</Text>
        <View style={s.iconBtn}><HelpButton topicId="gassi_mode" autoShow tint={C.white} /></View>
      </View>
      <FlatList
        data={week.walks}
        keyExtractor={w => w.id}
        renderItem={renderItem}
        ListHeaderComponent={header}
        ListEmptyComponent={week.loaded ? <Text style={s.muted}>{t('historyEmpty')}</Text> : <ActivityIndicator color={C.accent} />}
        contentContainerStyle={s.content}
        refreshing={false}
        onRefresh={() => { void week.refresh(true); }}
      />
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: C.bg },
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 8 },
  title: { color: C.white, fontSize: 18, fontWeight: '800' },
  iconBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  content: { padding: 20, paddingBottom: 60 },
  card: { backgroundColor: C.card, borderRadius: 18, padding: 14, borderWidth: 1, borderColor: C.border },
  section: { color: C.textMuted, fontSize: 11, fontWeight: '800', letterSpacing: 1.3, textTransform: 'uppercase', marginBottom: 8 },
  dogRow: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 56, paddingVertical: 6 },
  dogName: { color: C.white, fontSize: 15, fontWeight: '700' },
  muted: { color: C.textMuted, fontSize: 12.5, lineHeight: 17, marginTop: 2 },
  bar: { height: 6, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.1)', marginTop: 6, overflow: 'hidden' },
  barFill: { height: 6, borderRadius: 3, backgroundColor: C.accent },
  walkRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: C.border },
});
