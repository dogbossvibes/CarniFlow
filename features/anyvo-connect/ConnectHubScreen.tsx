import { RefreshControl, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useState } from 'react';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { C } from '@/constants/colors';
import { AnyvoButton } from '@/components/ui/AnyvoButton';
import { useCommunityT } from '@/features/community/i18n';
import { NewsSection } from '@/features/community/NewsSection';
import { badgeText } from './connectModel';
import { ConversationRow, openConversation } from './ConversationRow';
import { useProfilePhotos } from '@/features/community/useProfilePhotos';
import { useConnectOverview } from './useConnectOverview';

type IconName = React.ComponentProps<typeof Ionicons>['name'];

// Anyvis: ein Ort für Kontakte, Trainer:innen, Gruppen und alle Chats.
// Bestehende Bildschirme bleiben; dies ist nur der gemeinsame Einstieg.
export function ConnectHubScreen() {
  const router = useRouter();
  const t = useCommunityT();
  const insets = useSafeAreaInsets();
  const { overview, failed, loading, reload } = useConnectOverview();
  const [newsKey, setNewsKey] = useState(0);

  const close = () => {
    if (router.canGoBack()) router.back();
    else router.replace('/(tabs)/home' as never);
  };

  const tiles: { key: string; icon: IconName; color: string; title: string; sub: string; badge?: number; route: string }[] = [
    { key: 'contacts', icon: 'people', color: C.trackPrimary, title: t('cxContacts'),
      sub: t('cxContactsCount', { count: overview?.contacts ?? 0 }), badge: overview?.incomingRequests, route: '/contacts' },
    { key: 'trainers', icon: 'school', color: C.trackBlue, title: t('cxTrainers'),
      sub: t('cxTrainersCount', { count: overview?.trainers ?? 0 }), route: '/trainer' },
    { key: 'groups', icon: 'paw', color: C.warning, title: t('cxGroups'),
      sub: t('cxGroupsCount', { count: overview?.groups ?? 0 }), route: '/groups' },
    { key: 'profile', icon: 'person-circle', color: C.trackPurple, title: t('cxMyProfile'),
      sub: t('cxMyProfileSub'), route: '/community/my-profile' },
    { key: 'shared-dogs', icon: 'paw-outline', color: C.trackPrimary, title: t('cxSharedDogs'),
      sub: t('cxSharedDogsSub'), route: '/shared-dogs' },
  ];

  const list = overview?.conversations ?? [];
  const photos = useProfilePhotos(list.map(c => (c.kind === 'group' ? null : c.counterpartId)));

  return (
    <View style={s.root}>
      <View style={[s.header, { paddingTop: insets.top + 8 }]}>
        <TouchableOpacity style={s.iconBtn} onPress={close} hitSlop={10} accessibilityRole="button"
          accessibilityLabel={t('cxClose')} testID="connect-close">
          <Ionicons name="chevron-back" size={22} color={C.white} />
        </TouchableOpacity>
        <View style={s.titles}>
          <Text style={s.title} accessibilityRole="header">{t('cxTitle')}</Text>
          <Text style={s.subtitle}>{t('cxSubtitle')}</Text>
        </View>
        <TouchableOpacity style={s.iconBtn} onPress={() => router.push('/contacts/add' as never)} hitSlop={10}
          accessibilityRole="button" accessibilityLabel={t('cxAddContact')} testID="connect-add">
          <Ionicons name="person-add-outline" size={20} color={C.white} />
        </TouchableOpacity>
      </View>

      <ScrollView contentContainerStyle={[s.content, { paddingBottom: insets.bottom + 40 }]}
        refreshControl={<RefreshControl refreshing={loading && !!overview} onRefresh={() => { setNewsKey(k => k + 1); void reload(); }} tintColor={C.trackPrimary} />}>
        <View style={s.tiles}>
          {tiles.map(tile => {
            const b = badgeText(tile.badge ?? 0);
            return (
              <TouchableOpacity key={tile.key} style={s.tile} activeOpacity={0.85} onPress={() => router.push(tile.route as never)}
                accessibilityRole="button" accessibilityLabel={`${tile.title}. ${tile.sub}${b ? `. ${t('cxRequests', { count: tile.badge })}` : ''}`}
                testID={`connect-tile-${tile.key}`}>
                <View style={[s.tileIcon, { backgroundColor: `${tile.color}1F` }]}>
                  <Ionicons name={tile.icon} size={20} color={tile.color} />
                </View>
                <Text style={s.tileTitle} numberOfLines={1}>{tile.title}</Text>
                <Text style={s.tileSub} numberOfLines={1}>{tile.sub}</Text>
                {b ? <View style={s.tileBadge}><Text style={s.badgeTxt}>{b}</Text></View> : null}
              </TouchableOpacity>
            );
          })}
        </View>

        <NewsSection refreshKey={newsKey} />

        <Text style={s.section}>{t('cxMessages').toUpperCase()}</Text>
        {failed && !overview ? (
          <View style={s.card}>
            <Text style={s.hint} accessibilityRole="alert">{t('cxLoadFailed')}</Text>
            <AnyvoButton label={t('retry')} onPress={() => { void reload(); }} />
          </View>
        ) : !overview ? (
          <View style={s.card}><Text style={s.hint} accessibilityLiveRegion="polite">…</Text></View>
        ) : list.length === 0 ? (
          <View style={s.card}><Text style={s.hint}>{t('cxEmpty')}</Text></View>
        ) : (
          <View style={s.card}>
            {list.map((c, i) => (
              <ConversationRow key={c.key} c={c} first={i === 0} photo={c.counterpartId ? photos.get(c.counterpartId) : null} onPress={() => openConversation(router, c)} />
            ))}
          </View>
        )}
      </ScrollView>
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.trackBg },
  header: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, paddingBottom: 10 },
  iconBtn: { width: 40, height: 40, borderRadius: 12, borderWidth: 1, borderColor: C.trackBorder, backgroundColor: C.trackCard, alignItems: 'center', justifyContent: 'center' },
  titles: { flex: 1, alignItems: 'center' },
  title: { color: C.trackText, fontSize: 18, fontWeight: '900' },
  subtitle: { color: C.trackTextSec, fontSize: 12, marginTop: 2 },
  content: { paddingHorizontal: 16, paddingTop: 6, gap: 12 },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  tile: { width: '48%', flexGrow: 1, minHeight: 96, borderRadius: 16, borderWidth: 1, borderColor: C.trackBorder, backgroundColor: C.trackCard, padding: 12 },
  tileIcon: { width: 34, height: 34, borderRadius: 10, alignItems: 'center', justifyContent: 'center', marginBottom: 8 },
  tileTitle: { color: C.trackText, fontSize: 14, fontWeight: '800' },
  tileSub: { color: C.trackTextSec, fontSize: 12, marginTop: 2 },
  tileBadge: { position: 'absolute', top: 10, right: 10, minWidth: 22, height: 22, borderRadius: 11, paddingHorizontal: 6, backgroundColor: C.trackPrimary, alignItems: 'center', justifyContent: 'center' },
  badgeTxt: { color: '#04110F', fontSize: 11.5, fontWeight: '900' },
  section: { color: C.trackTextMut, fontSize: 11, fontWeight: '800', letterSpacing: 1.6, marginTop: 6 },
  card: { borderRadius: 16, borderWidth: 1, borderColor: C.trackBorder, backgroundColor: C.trackCard, paddingHorizontal: 12, paddingVertical: 4, gap: 8 },
  hint: { color: C.trackTextSec, fontSize: 14, lineHeight: 20, paddingVertical: 10 },
});
