import { useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useRouter } from 'expo-router';
import { C } from '@/constants/colors';
import { useTrainingsT } from './i18n';
import { nextTraining } from './model';
import { NextCard, openItemPath } from './MyTrainingsScreen';
import { useMyTrainings } from './useMyTrainings';

// Widget «Meine Trainings» im Startbildschirm: das nächste Training auf einen Blick.
// Ohne Trainings und ohne offene Umfragen (oder auf älterem Server) bleibt es unsichtbar.
export function TrainingsHomeWidget() {
  const router = useRouter();
  const t = useTrainingsT();
  const [now] = useState(() => Date.now());
  const { data } = useMyTrainings();
  if (!data) return null;
  const next = nextTraining(data.items, now);
  const polls = data.openPolls.filter(p => !p.answered).length;
  if (!next && polls === 0 && data.items.length === 0) return null;
  return (
    <View style={s.wrap} testID="home-trainings-widget">
      {next ? <NextCard item={next} now={now} compact onPress={() => router.push(openItemPath(next) as never)} /> : null}
      <TouchableOpacity style={s.more} onPress={() => router.push('/trainings' as never)} accessibilityRole="button" testID="home-trainings-more">
        <Text style={s.moreTxt}>{polls > 0 ? `${t('widgetOpenPolls', { count: polls })} · ` : ''}{t('widgetMore')}</Text>
        <Text style={s.arrow}>›</Text>
      </TouchableOpacity>
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { marginHorizontal: 20, marginBottom: 24, gap: 6 },
  more: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 40, paddingHorizontal: 14,
    borderRadius: 14, borderWidth: 1, borderColor: C.border, backgroundColor: C.card },
  moreTxt: { flex: 1, color: C.textMuted, fontSize: 13, fontWeight: '700' },
  arrow: { color: C.accent, fontSize: 18, fontWeight: '700' },
});
