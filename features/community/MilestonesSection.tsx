import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { C } from '@/constants/colors';
import { formatDate } from '@/i18n/format';
import { useBadgeT } from '@/features/badges/components';
import type { Milestone } from './shareModel';
import { useShareT } from './shareI18n';
import { shareIcon, shareWhat } from './shareText';

type IconName = React.ComponentProps<typeof Ionicons>['name'];

/** Meilensteine (A3) auf «Erfolge»: rein berechnet, Teilen nur auf Tipp. */
export function MilestonesSection({ milestones, onShare }: {
  milestones: readonly Milestone[]; onShare: ((m: Milestone) => void) | null;
}) {
  const t = useShareT();
  const tBadge = useBadgeT();
  if (milestones.length === 0) return null;
  return (
    <View style={s.wrap} testID="milestones">
      <Text style={s.title} accessibilityRole="header">{t('milestonesTitle')}</Text>
      {milestones.map(m => {
        const payload = { key: '', milestoneId: m.id, count: m.count, date: m.date };
        const what = shareWhat(t, tBadge, 'milestone', payload);
        const d = new Date(`${m.date}T12:00:00`);
        const date = Number.isNaN(d.getTime()) ? '' : formatDate(d, { day: 'numeric', month: 'short', year: 'numeric' });
        return (
          <View key={m.id} style={s.row}>
            <View style={s.icon}><Ionicons name={shareIcon('milestone', payload) as IconName} size={20} color={C.accent} /></View>
            <View style={{ flex: 1 }}>
              <Text style={s.name}>{what}</Text>
              {date ? <Text style={s.muted}>{date}</Text> : null}
            </View>
            {onShare ? (
              <Pressable onPress={() => onShare(m)} style={s.share} accessibilityRole="button"
                accessibilityLabel={`${what}: ${t('shareAction')}`} testID={`milestone-share-${m.id}`}>
                <Text style={s.shareTxt}>{t('shareAction')}</Text>
              </Pressable>
            ) : null}
          </View>
        );
      })}
      <Text style={s.muted}>{t('milestonesHint')}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { gap: 10 },
  title: { fontSize: 17, color: C.white, fontWeight: '800' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, borderRadius: 18, borderWidth: 1, borderColor: 'rgba(255,255,255,0.07)', backgroundColor: 'rgba(255,255,255,0.035)', paddingHorizontal: 12 },
  icon: { width: 36, height: 36, borderRadius: 18, backgroundColor: 'rgba(0,255,204,0.12)', alignItems: 'center', justifyContent: 'center' },
  name: { color: C.white, fontSize: 14, fontWeight: '700' },
  muted: { color: C.textMuted, fontSize: 12 },
  share: { minHeight: 36, borderRadius: 18, borderWidth: 1, borderColor: C.accent, paddingHorizontal: 12, justifyContent: 'center' },
  shareTxt: { color: C.accent, fontSize: 13, fontWeight: '800' },
});
