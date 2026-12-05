import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { C } from '@/constants/colors';
import { formatExamDate } from '@/features/training-groups/exams/format';
import { formatDate, formatTime } from '@/i18n/format';
import { tierLabel } from './clubHubLabels';
import { useClubHubT } from './i18n';
import { useClubHub } from './useClubHub';

// Widget «Vereinshub» im Startbildschirm. Ohne freigeschalteten Verein bleibt es unsichtbar,
// damit niemand ein leeres Feld sieht. Ein- und ausschalten unter «Startbildschirm anpassen».
export function ClubHomeWidget() {
  const router = useRouter();
  const t = useClubHubT();
  const hub = useClubHub();
  const entry = hub.selected;
  if (!entry?.club) return null;
  const open = () => router.push('/club-hub' as never);
  const lines: { icon: React.ComponentProps<typeof Ionicons>['name']; text: string }[] = [];
  if (hub.plan) {
    const d = new Date(hub.plan.startsAtMs);
    lines.push({ icon: 'calendar-outline', text: `${hub.plan.title} · ${formatDate(d, { weekday: 'short', day: 'numeric', month: 'numeric' })} ${formatTime(d)}` });
  }
  if (hub.exam) lines.push({ icon: 'ribbon-outline', text: `${hub.exam.title} · ${formatExamDate(hub.exam.examDate)}` });
  return (
    <TouchableOpacity style={s.card} onPress={open} activeOpacity={0.85} accessibilityRole="button"
      accessibilityLabel={`${t('title')}: ${entry.title}`} testID="home-club-widget">
      <View style={s.head}>
        <Text style={s.title}>{t('title')}</Text>
        <Text style={s.link}>›</Text>
      </View>
      <View style={s.clubRow}>
        <Text style={s.club} numberOfLines={1}>{entry.title}</Text>
        <Text style={s.tier}>{tierLabel(entry, t)}</Text>
      </View>
      {lines.length === 0 ? <Text style={s.hint}>{t('tileDaysNone')}</Text> : lines.map(l => (
        <View key={l.icon} style={s.line}>
          <Ionicons name={l.icon} size={15} color={C.trackPrimary} accessible={false} />
          <Text style={s.lineText} numberOfLines={2}>{l.text}</Text>
        </View>
      ))}
      {hub.status === 'offline' ? <Text style={s.hint}>{t('needsNet')}</Text> : null}
    </TouchableOpacity>
  );
}

const s = StyleSheet.create({
  card: { marginHorizontal: 20, marginBottom: 24, borderRadius: 16, borderWidth: 1, borderColor: C.trackBorder, backgroundColor: C.trackCard, paddingHorizontal: 14, paddingVertical: 12, gap: 6 },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  title: { color: C.trackText, fontSize: 16, fontWeight: '800' },
  link: { color: C.trackPrimary, fontSize: 18, fontWeight: '700' },
  clubRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  club: { flex: 1, color: C.trackText, fontSize: 14, fontWeight: '700' },
  tier: { color: C.trackPrimary, fontSize: 12, fontWeight: '800' },
  line: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 24 },
  lineText: { flex: 1, color: C.trackTextSec, fontSize: 13 },
  hint: { color: C.trackTextMut, fontSize: 12 },
});
