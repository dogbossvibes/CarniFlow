import type { ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useRouter } from 'expo-router';
import { C } from '@/constants/colors';
import type { HubGroup } from '../model';
import { useTrainerWebT } from '../i18nWeb';

// Rahmen des Trainer Hub im Browser (Mockup trainerhub/mockup-browser-trainerhub.png):
// Seitenleiste mit Bereichen und eigenen Gruppen, rechts der Inhalt. Unter 1000 px ohne Leiste.

export type TrainerWebArea = 'overview' | 'course';
export const GROUP_DOTS = ['#00FFCC', '#7AA8FF', '#FFB36B', '#C79BFF', '#FF8A8A', '#A7B877'];

export function TrainerWebFrame({ area, groups, activeGroupId, children }: {
  area: TrainerWebArea; groups: HubGroup[]; activeGroupId?: string | null; children: ReactNode;
}) {
  const tw = useTrainerWebT();
  const router = useRouter();
  const wide = useWindowDimensions().width >= 1000;
  const item = (on: boolean, label: string, onPress: () => void, testID: string, right?: string, dot?: string) => (
    <Pressable key={testID} accessibilityRole="link" accessibilityState={{ selected: on }} onPress={onPress} testID={testID}
      style={[s.item, on && s.itemOn]}>
      <View style={s.row}>
        {dot ? <View style={[s.dot, { backgroundColor: dot }]} /> : null}
        <Text style={[s.itemText, on && s.itemTextOn]} numberOfLines={1}>{label}</Text>
      </View>
      {right ? <Text style={s.small}>{right}</Text> : null}
    </Pressable>
  );
  const open = groups.filter(g => g.open);
  return (
    <View style={s.root}>
      {wide ? (
        <ScrollView style={s.side} contentContainerStyle={{ padding: 12 }}>
          {item(area === 'overview', tw('sideOverview'), () => router.navigate('/trainer-web' as never), 'tw-side-overview')}
          {item(area === 'course' && !activeGroupId, tw('sideCourses'), () => router.navigate('/trainer-web/course' as never), 'tw-side-courses')}
          <Text style={s.head}>{tw('sideGroups')}</Text>
          {open.map((g, i) => item(area === 'course' && activeGroupId === g.groupId, g.title,
            () => router.navigate({ pathname: '/trainer-web/course', params: { groupId: g.groupId } } as never),
            `tw-side-group-${g.groupId}`, String(g.memberCount), GROUP_DOTS[i % GROUP_DOTS.length]))}
          <Text style={[s.small, { marginTop: 18, paddingHorizontal: 10, lineHeight: 18 }]}>{tw('sideAppHint')}</Text>
        </ScrollView>
      ) : null}
      <ScrollView style={s.main} contentContainerStyle={s.mainInner}>
        {!wide ? (
          // Schmaler Bildschirm (Handy, kleines Fenster): Bereiche als Reiter statt Seitenleiste.
          <View style={s.tabs}>
            {item(area === 'overview', tw('sideOverview'), () => router.navigate('/trainer-web' as never), 'tw-tab-overview')}
            {item(area === 'course', tw('sideCourses'), () => router.navigate('/trainer-web/course' as never), 'tw-tab-courses')}
          </View>
        ) : null}
        <View style={s.syncRow}><View style={s.syncDot} /><Text style={s.small}>{tw('synced')}</Text></View>
        {children}
      </ScrollView>
    </View>
  );
}

export const webStyles = StyleSheet.create({
  card: { backgroundColor: C.card, borderWidth: 1, borderColor: C.border, borderRadius: 14, padding: 16, gap: 4 },
  cardTitle: { color: C.white, fontSize: 15, fontWeight: '800', marginBottom: 6 },
  cardHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 6 },
  line: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, paddingVertical: 9, borderBottomWidth: 1, borderBottomColor: C.border },
  body: { color: C.white, fontSize: 14 },
  mut: { color: C.textMuted, fontSize: 12.5 },
  pill: { borderRadius: 20, paddingHorizontal: 9, paddingVertical: 3, backgroundColor: C.accentDim },
  pillText: { color: C.accent, fontSize: 11.5, fontWeight: '700' },
  pillWarn: { backgroundColor: C.warningDim },
  pillWarnText: { color: C.warning },
  btn: { minHeight: 40, paddingHorizontal: 16, borderRadius: 10, backgroundColor: C.accent, alignItems: 'center', justifyContent: 'center' },
  btnText: { color: C.accentText, fontWeight: '800', fontSize: 14 },
  btnGhost: { minHeight: 36, paddingHorizontal: 12, borderRadius: 10, borderWidth: 1, borderColor: C.borderLight, alignItems: 'center', justifyContent: 'center' },
  btnGhostText: { color: C.white, fontWeight: '700', fontSize: 13 },
  chip: { borderWidth: 1, borderColor: C.borderLight, borderRadius: 20, paddingHorizontal: 12, paddingVertical: 6 },
  chipOn: { borderColor: C.accent, backgroundColor: C.accentDim },
  chipText: { color: C.textMuted, fontSize: 13, fontWeight: '600' },
  chipTextOn: { color: C.accent },
  input: { backgroundColor: C.input, borderWidth: 1, borderColor: C.borderLight, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, color: C.white, fontSize: 14 },
  label: { color: C.textMuted, fontSize: 11, fontWeight: '700', letterSpacing: 0.5, textTransform: 'uppercase', marginTop: 12, marginBottom: 6 },
  hint: { marginTop: 12, color: C.warning, fontSize: 12.5, backgroundColor: C.warningDim, borderRadius: 10, padding: 10, lineHeight: 18 },
  error: { color: C.danger, fontSize: 13 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
});

const s = StyleSheet.create({
  root: { flex: 1, flexDirection: 'row', backgroundColor: C.bg },
  side: { width: 230, flexGrow: 0, backgroundColor: C.card, borderRightWidth: 1, borderRightColor: C.border },
  head: { color: C.textMuted, fontSize: 11, fontWeight: '700', letterSpacing: 0.6, textTransform: 'uppercase', marginTop: 16, marginBottom: 6, marginHorizontal: 10 },
  item: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 10, paddingVertical: 9, borderRadius: 9, marginBottom: 2 },
  itemOn: { backgroundColor: C.accentDim },
  itemText: { color: C.textMuted, fontSize: 14, flexShrink: 1 },
  itemTextOn: { color: C.accent, fontWeight: '700' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, flexShrink: 1 },
  dot: { width: 9, height: 9, borderRadius: 5 },
  small: { color: C.textMuted, fontSize: 12 },
  main: { flex: 1 },
  mainInner: { padding: 16, gap: 16 },
  tabs: { flexDirection: 'row', gap: 6, flexWrap: 'wrap' },
  syncRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  syncDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: C.accent },
});
