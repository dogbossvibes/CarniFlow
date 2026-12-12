import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { C } from '@/constants/colors';
import { useT, type TranslationKey } from '@/i18n';
import { formatIsoDay, formatDate, formatTime } from '@/i18n/format';
import { parasiteLabel } from '@/features/dogs/healthTimeline';
import type { HomeDueItem } from '@/features/home/homeDue';

type IconName = React.ComponentProps<typeof Ionicons>['name'];
type T = (key: TranslationKey, params?: Record<string, string | number>) => string;

const ICON: Record<HomeDueItem['kind'], IconName> = { vaccination: 'medkit-outline', parasite: 'bug-outline', vet: 'medical-outline' };

// Text rechts: heute / morgen / in X Tagen / X Tage überfällig.
export function dueBadge(days: number, t: T): { label: string; urgent: boolean } {
  if (days === -1) return { label: t('homeDue.overdueOne'), urgent: true };
  if (days < 0) return { label: t('homeDue.overdue', { count: -days }), urgent: true };
  if (days === 0) return { label: t('homeDue.today'), urgent: true };
  if (days === 1) return { label: t('homeDue.tomorrow'), urgent: true };
  return { label: t('homeDue.inDays', { count: days }), urgent: days <= 14 };
}

export function dueTitle(item: HomeDueItem, t: T): string {
  const what = item.kind === 'vaccination' ? (item.title || t('dog.vaccination'))
    : item.kind === 'parasite' ? (item.title || parasiteLabel(item.parasiteType, (key) => t(key)))
    : (item.title || t('health.recordVet'));
  return `${item.dogName} · ${what}`;
}

export function dueLine(item: HomeDueItem, t: T): string {
  if (item.kind === 'vet') {
    const d = new Date(item.date);
    return t('homeDue.vetOn', { date: formatDate(d), time: formatTime(d) });
  }
  return t(item.kind === 'vaccination' ? 'homeDue.vaccinationDue' : 'homeDue.parasiteDue', { date: formatIsoDay(item.date) });
}

// «Als Nächstes»: fällige Gesundheitstermine über alle eigenen Hunde.
// Ohne Einträge ein klarer erster Schritt statt einer leeren Karte.
export function HomeDueCard({ items, loading, firstDogId }: { items: HomeDueItem[]; loading: boolean; firstDogId: string | null }) {
  const router = useRouter();
  const { t } = useT();
  if (loading || !firstDogId) return null;
  const openRecord = (dogId: string) => router.push(`/dog-health-record/${dogId}` as never);

  return (
    <View style={s.card}>
      <View style={s.head}>
        <Text style={s.title} accessibilityRole="header">{t('homeDue.title')}</Text>
        <TouchableOpacity onPress={() => openRecord(items[0]?.dogId ?? firstDogId)} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
          accessibilityRole="link" accessibilityLabel={t('homeDue.openHealth')}>
          <Text style={s.link}>{t('homeDue.health')} ›</Text>
        </TouchableOpacity>
      </View>

      {items.length === 0 ? (
        <TouchableOpacity style={s.empty} onPress={() => openRecord(firstDogId)} activeOpacity={0.85}
          accessibilityRole="button" accessibilityLabel={t('homeDue.emptyCta')} accessibilityHint={t('homeDue.emptyText')}>
          <View style={[s.icon, s.iconOk]}><Ionicons name="medkit-outline" size={18} color={C.trackPrimary} /></View>
          <View style={s.flex}>
            <Text style={s.rowTitle}>{t('homeDue.emptyCta')}</Text>
            <Text style={s.rowSub}>{t('homeDue.emptyText')}</Text>
          </View>
          <Ionicons name="chevron-forward" size={18} color={C.trackTextMut} />
        </TouchableOpacity>
      ) : items.map((item, i) => {
        const badge = dueBadge(item.days, t);
        return (
          <TouchableOpacity key={item.id} style={[s.row, i > 0 && s.rowBorder]} onPress={() => openRecord(item.dogId)} activeOpacity={0.85}
            accessibilityRole="button" accessibilityLabel={`${dueTitle(item, t)}, ${dueLine(item, t)}, ${badge.label}`}>
            <View style={[s.icon, badge.urgent ? s.iconWarn : s.iconOk]}>
              <Ionicons name={ICON[item.kind]} size={18} color={badge.urgent ? C.warning : C.trackPrimary} />
            </View>
            <View style={s.flex}>
              <Text style={s.rowTitle} numberOfLines={2}>{dueTitle(item, t)}</Text>
              <Text style={s.rowSub}>{dueLine(item, t)}</Text>
            </View>
            <View style={[s.pill, badge.urgent ? s.pillWarn : s.pillOk]}>
              <Text style={[s.pillTxt, { color: badge.urgent ? C.warning : C.trackPrimary }]}>{badge.label}</Text>
            </View>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

const s = StyleSheet.create({
  card:      { marginHorizontal: 20, marginBottom: 24, borderRadius: 18, borderWidth: 1, borderColor: C.trackBorder, backgroundColor: C.trackCard, paddingHorizontal: 14, paddingVertical: 12 },
  head:      { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 },
  title:     { color: C.trackText, fontSize: 16, fontWeight: '800' },
  link:      { color: C.trackPrimary, fontSize: 14, fontWeight: '700' },
  flex:      { flex: 1 },
  row:       { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, paddingVertical: 8 },
  rowBorder: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: C.trackBorder },
  empty:     { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, paddingVertical: 8 },
  icon:      { width: 36, height: 36, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  iconOk:    { backgroundColor: 'rgba(0,255,204,0.12)' },
  iconWarn:  { backgroundColor: 'rgba(255,184,0,0.15)' },
  rowTitle:  { color: C.trackText, fontSize: 15, fontWeight: '700' },
  rowSub:    { color: C.trackTextSec, fontSize: 13, marginTop: 2 },
  pill:      { borderRadius: 9, paddingHorizontal: 9, paddingVertical: 5 },
  pillOk:    { backgroundColor: 'rgba(0,255,204,0.12)' },
  pillWarn:  { backgroundColor: 'rgba(255,184,0,0.15)' },
  pillTxt:   { fontSize: 12, fontWeight: '800' },
});
