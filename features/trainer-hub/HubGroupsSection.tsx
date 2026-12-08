import { useCallback, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import { C } from '@/constants/colors';
import { listTrainerHubGroups } from '@/services/trainerHubService';
import { useTrainerHubT } from './i18n';
import { useTrainerHub3T } from './i18nStage3';
import { useTrainingsT } from '@/features/trainings/i18n';
import { roleLabel, type HubGroup } from './model';

type IconName = React.ComponentProps<typeof Ionicons>['name'];
const AVATAR_COLORS = [C.accent, C.trackBlue, C.warning, C.sparteObedience, C.sparteSchutzdienst] as const;

/**
 * Trainer Hub Stufe 1: Schnellaktionen und «Meine Gruppen» (Leitung, Organisation,
 * Trainer:in). Tippen öffnet die bestehende Gruppenseite.
 */
export function HubGroupsSection({ activeClients }: { activeClients: number }) {
  const router = useRouter();
  const t = useTrainerHubT();
  const t3 = useTrainerHub3T();
  const tt = useTrainingsT();
  const [groups, setGroups] = useState<HubGroup[] | null>(null);
  const [failed, setFailed] = useState(false);

  useFocusEffect(useCallback(() => {
    let alive = true;
    void listTrainerHubGroups().then(({ groups: list, error }) => {
      if (!alive) return;
      setFailed(error);
      setGroups(list);
    });
    return () => { alive = false; };
  }, []));

  const quick: { key: string; icon: IconName; label: string; route: string; primary?: boolean }[] = [
    { key: 'announce', icon: 'megaphone-outline', label: t('quickAnnounce'), route: '/trainer/announce', primary: true },
    // Termine ausgeben: feste Termine zum Anmelden oder «Datum finden» (führt zur Terminumfrage).
    { key: 'dates', icon: 'calendar-outline', label: tt('quickDates'), route: '/trainer/termine' },
    { key: 'minipoll', icon: 'stats-chart-outline', label: t3('quickMiniPoll'), route: '/trainer/announce?mode=poll' },
    { key: 'cancel', icon: 'rainy-outline', label: t3('quickCancel'), route: '/trainer/cancel' },
  ];

  return (
    <View style={s.wrap}>
      <View style={s.quick}>
        {quick.map(q => (
          <TouchableOpacity key={q.key} style={[s.quickItem, q.primary && s.quickPrimary]} activeOpacity={0.85}
            onPress={() => router.push(q.route as never)} accessibilityRole="button" accessibilityLabel={q.label}
            testID={`hub-quick-${q.key}`}>
            <Ionicons name={q.icon} size={22} color={q.primary ? C.accent : C.white} />
            <Text style={[s.quickTxt, q.primary && { color: C.accent }]} numberOfLines={1}>{q.label}</Text>
          </TouchableOpacity>
        ))}
      </View>

      <Text style={s.sec}>{`${t('myGroups').toUpperCase()}${groups && groups.length ? ` · ${groups.length}` : ''}`}</Text>
      <View style={s.list}>
        {groups === null ? <ActivityIndicator color={C.accent} style={{ marginVertical: 16 }} /> : null}
        {groups !== null && groups.length === 0 ? (
          <Text style={s.empty}>{failed ? t('groupsLoadFailed') : t('groupsEmpty')}</Text>
        ) : null}
        {(groups ?? []).map((g, i) => {
          const color = AVATAR_COLORS[i % AVATAR_COLORS.length];
          return (
            <TouchableOpacity key={g.groupId} style={[s.row, i > 0 && s.rowBorder, !g.open && { opacity: 0.55 }]} activeOpacity={0.8}
              onPress={() => router.push({ pathname: '/groups/[id]', params: { id: g.groupId } } as never)}
              accessibilityRole="button" accessibilityLabel={`${g.title}, ${roleLabel(g, t)}${g.unread ? `, ${t('unread', { count: g.unread })}` : ''}`}>
              <View style={[s.avatar, { backgroundColor: `${color}22` }]}>
                <Text style={[s.avatarTxt, { color }]}>{g.title.slice(0, 1).toUpperCase()}</Text>
              </View>
              <View style={s.rowText}>
                <View style={s.titleLine}>
                  <Text style={s.rowTitle} numberOfLines={1}>{g.title}</Text>
                  <Text style={[s.role, g.myRole === 'trainer' ? s.roleTrainer : s.roleLead]}>{roleLabel(g, t).toUpperCase()}</Text>
                </View>
                <Text style={s.rowSub} numberOfLines={1}>
                  {g.open ? t('members', { count: g.memberCount }) : `${t('members', { count: g.memberCount })} · ${t('ended')}`}
                </Text>
              </View>
              {g.unread > 0 ? <View style={s.badge}><Text style={s.badgeTxt}>{g.unread > 99 ? '99+' : g.unread}</Text></View> : null}
              <Ionicons name="chevron-forward" size={16} color={C.subtle} />
            </TouchableOpacity>
          );
        })}
        <TouchableOpacity style={[s.row, groups && groups.length ? s.rowBorder : null]} activeOpacity={0.8}
          onPress={() => router.push('/(tabs)/clients' as never)} accessibilityRole="button" accessibilityLabel={t('singlesRow')}>
          <View style={[s.avatar, { backgroundColor: `${C.sparteSchutzdienst}22` }]}>
            <Ionicons name="person-outline" size={17} color={C.sparteSchutzdienst} />
          </View>
          <View style={s.rowText}>
            <Text style={s.rowTitle}>{t('singlesRow')}</Text>
            <Text style={s.rowSub}>{t('singlesSub', { count: activeClients })}</Text>
          </View>
          <Ionicons name="chevron-forward" size={16} color={C.subtle} />
        </TouchableOpacity>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { marginBottom: 20 },
  quick: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  quickItem: { flexBasis: '47%', flexGrow: 1, minHeight: 72, borderRadius: 20, borderWidth: 1, borderColor: C.border, backgroundColor: C.card,
    alignItems: 'center', justifyContent: 'center', gap: 6, paddingHorizontal: 8 },
  quickPrimary: { borderColor: `${C.accent}66`, backgroundColor: `${C.accent}12` },
  quickTxt: { fontSize: 13, color: C.white, fontWeight: '800' },
  sec: { fontSize: 11, color: C.muted, fontWeight: '800', letterSpacing: 1.6, marginTop: 20, marginBottom: 8, marginLeft: 4 },
  list: { backgroundColor: C.card, borderRadius: 22, borderWidth: 1, borderColor: C.border, paddingHorizontal: 14 },
  empty: { fontSize: 13, color: C.textMuted, lineHeight: 19, paddingVertical: 14 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 62, paddingVertical: 10 },
  rowBorder: { borderTopWidth: 1, borderTopColor: C.border },
  avatar: { width: 38, height: 38, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  avatarTxt: { fontSize: 16, fontWeight: '900' },
  rowText: { flex: 1, minWidth: 0 },
  titleLine: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  rowTitle: { fontSize: 15, color: C.white, fontWeight: '800', flexShrink: 1 },
  role: { fontSize: 9.5, fontWeight: '900', borderRadius: 5, paddingHorizontal: 5, paddingVertical: 2, overflow: 'hidden' },
  roleLead: { color: C.accent, backgroundColor: `${C.accent}1A` },
  roleTrainer: { color: C.trackBlue, backgroundColor: `${C.trackBlue}1A` },
  rowSub: { fontSize: 12, color: C.textMuted, marginTop: 2 },
  badge: { minWidth: 22, height: 22, borderRadius: 11, backgroundColor: C.accent, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6 },
  badgeTxt: { fontSize: 11, color: C.accentText, fontWeight: '900' },
});
