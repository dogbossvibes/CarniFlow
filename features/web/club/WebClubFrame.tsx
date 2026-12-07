import { useCallback, useState, type ReactNode } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View, type PressableStateCallbackType, type ViewStyle } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { C } from '@/constants/colors';
import { getGroupClub, type GroupClub } from '@/features/subscription/clubPlan';
import { canManageGroup } from '@/features/tracking-exchange/groups/groupModels';
import { useGroupServices } from '@/features/training-groups/groupHub';
import { FRAME_MIN } from '../WebExamFrame';
import { useWebT, type WebKey } from '../webI18n';
import { tierLabel } from '@/features/club-hub/clubHubLabels';
import { useClubHubT } from '@/features/club-hub/i18n';

export type ClubNav = 'overview' | 'plans' | 'exams' | 'members' | 'chat' | 'invite' | 'club';

/** react-native-web meldet zusätzlich «hovered»: leichte Hervorhebung unter der Maus. */
const hover = (base: ViewStyle, on: ViewStyle | null = null) => (st: PressableStateCallbackType) =>
  [base, on ?? ((st as PressableStateCallbackType & { hovered?: boolean }).hovered ? s.itemHover : null)];
type IconName = React.ComponentProps<typeof Ionicons>['name'];
const MAIN: { key: ClubNav; label: WebKey; icon: IconName }[] = [
  { key: 'overview', label: 'navOverview', icon: 'grid-outline' },
  { key: 'plans', label: 'navPlans', icon: 'calendar-outline' },
  { key: 'exams', label: 'navExams', icon: 'ribbon-outline' },
  { key: 'members', label: 'navMembers', icon: 'people-outline' },
  { key: 'chat', label: 'navChat', icon: 'chatbubbles-outline' },
];
const CLUB: { key: ClubNav; label: WebKey; icon: IconName }[] = [
  { key: 'invite', label: 'navInvite', icon: 'person-add-outline' },
  { key: 'club', label: 'navSeats', icon: 'card-outline' },
];

/** Ziel eines Navigationspunkts; die Abschnitte nutzen die bestehende Gruppenseite mit «focus». */
export function clubNavTarget(key: ClubNav, groupId: string, title?: string) {
  if (key === 'overview') return { pathname: '/groups/[id]', params: { id: groupId } };
  if (key === 'chat') return { pathname: '/groups/chat/[id]', params: { id: groupId, ...(title ? { title } : {}) } };
  return { pathname: '/groups/[id]', params: { id: groupId, focus: key } };
}

/** Ob der Vereinsrahmen gezeigt wird: nur im Browser und ab {@link FRAME_MIN} px. */
export function useClubFrameActive(): boolean {
  const { width } = useWindowDimensions();
  return Platform.OS === 'web' && width >= FRAME_MIN;
}

type Props = { groupId: string; active: ClubNav; children: ReactNode };

/**
 * Rahmen des Vereins im Browser (Mockup web-planer/mockup-vereins-uebersicht.png): links feste
 * Navigation, oben Vereinswahl und Plätze. In der App und in schmalen Fenstern nur der Inhalt.
 */
export function WebClubFrame(props: Props) {
  const on = useClubFrameActive();
  if (!on || !props.groupId) return <>{props.children}</>;
  return <Frame {...props} />;
}

interface FrameData { title: string; club: GroupClub | null; lead: { groupId: string; title: string }[] }

function Frame({ groupId, active, children }: Props) {
  const w = useWebT();
  const th = useClubHubT();
  const router = useRouter();
  const services = useGroupServices();
  const [data, setData] = useState<FrameData | null>(null);
  const [open, setOpen] = useState(false);

  useFocusEffect(useCallback(() => {
    const groups = services.groups;
    if (!groups) return;
    let alive = true;
    (async () => {
      try {
        const list = await groups.list();
        const group = list.groups.find(g => g.groupId === groupId);
        const club = await getGroupClub(groupId).catch(() => null);
        if (!alive) return;
        setData({
          title: group?.title ?? '',
          club,
          lead: list.groups.filter(g => g.status === 'active' && canManageGroup(g, services.userId)).map(g => ({ groupId: g.groupId, title: g.title })),
        });
      } catch { /* Rahmen ohne Namen; der Inhalt zeigt eigene Fehler */ }
    })();
    return () => { alive = false; };
  }, [services.groups, services.userId, groupId]));

  const go = (key: ClubNav) => {
    setOpen(false);
    router.navigate(clubNavTarget(key, groupId, data?.title) as never);
  };
  const seats = data?.club && data.club.seatLimit ? { used: data.club.seatsUsed ?? 0, limit: data.club.seatLimit } : null;
  const until = data?.club?.activeUntilMs ? new Date(data.club.activeUntilMs).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : null;
  const initials = (data?.title ?? '').split(/\s+/).filter(Boolean).slice(0, 2).map(x => x[0]?.toUpperCase()).join('') || '·';

  const item = (n: { key: ClubNav; label: WebKey; icon: IconName }) => {
    const on = n.key === active;
    return (
      <Pressable key={n.key} accessibilityRole="link" accessibilityState={{ selected: on }} testID={`club-nav-${n.key}`}
        style={hover(s.item, on ? s.itemOn : null)} onPress={() => go(n.key)}>
        <Ionicons name={n.icon} size={17} color={on ? C.trackPrimary : C.muted} accessible={false} />
        <Text style={[s.itemText, on ? s.itemTextOn : null]}>{w(n.label)}</Text>
      </Pressable>
    );
  };

  return (
    <View style={s.root}>
      <View style={s.side} accessibilityRole="navigation">
        <ScrollView contentContainerStyle={s.sideContent}>
          {MAIN.map(item)}
          <Text style={s.h}>{w('navClub')}</Text>
          {CLUB.map(item)}
        </ScrollView>
        {seats ? (
          <View style={s.seat}>
            <Text style={s.seatTitle}>{w('seatsUsed', seats)}</Text>
            <View style={s.bar}><View style={[s.barFill, { width: `${Math.min(100, Math.round((seats.used / Math.max(1, seats.limit)) * 100))}%` }]} /></View>
            {until ? <Text style={s.seatSub}>{w('seatsUntil', { date: until })}</Text> : null}
            <Text style={[s.seatSub, { marginTop: 6 }]}>{w('appHint')}</Text>
          </View>
        ) : null}
      </View>
      <View style={s.main}>
        <View style={s.top}>
          <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} testID="club-switch" style={s.club} onPress={() => setOpen(o => !o)}>
            <View style={s.clubIcon}><Text style={s.clubIconText}>{initials}</Text></View>
            <Text style={s.clubName} numberOfLines={1}>{data?.title ?? ' '}</Text>
            <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={15} color={C.muted} accessible={false} />
          </Pressable>
          {data?.club ? <View style={s.pill}><Text style={s.pillText}>{tierLabel({ groupId, title: data.title, role: 'owner', memberCount: 0, club: data.club }, th)}</Text></View> : null}
        </View>
        {open ? (
          <View style={s.menu} accessibilityRole="menu">
            {(data?.lead ?? []).map(g => (
              <Pressable key={g.groupId} accessibilityRole="menuitem" style={hover(s.menuItem)}
                onPress={() => { setOpen(false); if (g.groupId !== groupId) router.navigate(clubNavTarget('overview', g.groupId) as never); }}>
                <Text style={[s.itemText, g.groupId === groupId ? s.itemTextOn : null]} numberOfLines={1}>{g.title}</Text>
              </Pressable>
            ))}
            <View style={s.menuDivider} />
            <Pressable accessibilityRole="menuitem" style={hover(s.menuItem)}
              onPress={() => { setOpen(false); router.navigate({ pathname: '/groups', params: { all: '1' } } as never); }}>
              <Text style={s.itemText}>{w('allGroups')}</Text>
            </Pressable>
          </View>
        ) : null}
        <View style={s.content}>{children}</View>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, flexDirection: 'row', backgroundColor: C.bg },
  side: { width: 232, borderRightWidth: 1, borderRightColor: C.border, backgroundColor: C.bg, paddingBottom: 14 },
  sideContent: { padding: 12, paddingTop: 16, gap: 2 },
  h: { color: C.muted, fontSize: 10.5, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 1.1, marginTop: 18, marginBottom: 6, marginHorizontal: 12 },
  item: { flexDirection: 'row', alignItems: 'center', gap: 11, paddingVertical: 9, paddingHorizontal: 12, borderRadius: 9, minHeight: 40 },
  itemOn: { backgroundColor: 'rgba(0,255,204,0.10)' },
  itemHover: { backgroundColor: 'rgba(255,255,255,0.04)' },
  itemText: { color: '#C9D6D2', fontSize: 14 },
  itemTextOn: { color: C.trackPrimary, fontWeight: '700' },
  seat: { marginHorizontal: 12, backgroundColor: C.card, borderWidth: 1, borderColor: C.border, borderRadius: 12, padding: 12 },
  seatTitle: { color: C.white, fontSize: 12.5, fontWeight: '600' },
  seatSub: { color: C.muted, fontSize: 12, lineHeight: 17 },
  bar: { height: 6, backgroundColor: '#1c2526', borderRadius: 4, marginVertical: 8, overflow: 'hidden' },
  barFill: { height: '100%', backgroundColor: C.trackPrimary, borderRadius: 4 },
  main: { flex: 1, minWidth: 0 },
  top: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 24, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: C.border },
  club: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: C.card, borderWidth: 1, borderColor: C.border, borderRadius: 10, paddingVertical: 6, paddingLeft: 6, paddingRight: 12, maxWidth: 360 },
  clubIcon: { width: 28, height: 28, borderRadius: 7, backgroundColor: 'rgba(0,255,204,0.14)', alignItems: 'center', justifyContent: 'center' },
  clubIconText: { color: C.trackPrimary, fontSize: 12, fontWeight: '800' },
  clubName: { color: C.white, fontSize: 14, fontWeight: '700', flexShrink: 1 },
  pill: { marginLeft: 'auto', backgroundColor: 'rgba(0,255,204,0.12)', borderRadius: 20, paddingVertical: 4, paddingHorizontal: 10 },
  pillText: { color: C.trackPrimary, fontSize: 12, fontWeight: '700' },
  menu: { position: 'absolute', top: 56, left: 24, zIndex: 20, minWidth: 260, backgroundColor: C.card, borderWidth: 1, borderColor: C.border, borderRadius: 12, padding: 6 },
  menuItem: { paddingVertical: 9, paddingHorizontal: 12, borderRadius: 8 },
  menuDivider: { height: 1, backgroundColor: C.border, marginVertical: 4 },
  content: { flex: 1, minHeight: 0 },
});
