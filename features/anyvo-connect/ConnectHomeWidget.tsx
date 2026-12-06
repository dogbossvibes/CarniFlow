import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { C } from '@/constants/colors';
import { useCommunityT } from '@/features/community/i18n';
import type { ConnectOverview } from './connectModel';
import { ConversationRow, openConversation } from './ConversationRow';
import { useProfilePhotos } from '@/features/community/useProfilePhotos';

const SHOWN = 3;

// Widget «Anyvis» im Startbildschirm: neueste Gespräche und offene Anfragen.
export function ConnectHomeWidget({ overview }: { overview: ConnectOverview | null }) {
  const router = useRouter();
  const t = useCommunityT();
  const shown = (overview?.conversations ?? []).filter(c => c.lastAt).slice(0, SHOWN);
  const photos = useProfilePhotos(shown.map(c => (c.kind === 'group' ? null : c.counterpartId)));
  const requests = overview?.incomingRequests ?? 0;
  return (
    <View style={s.card} testID="home-connect-widget">
      <View style={s.head}>
        <Text style={s.title} accessibilityRole="header">{t('cxTitle')}</Text>
        <TouchableOpacity onPress={() => router.push('/anyvo-connect' as never)} hitSlop={10} accessibilityRole="button"
          accessibilityLabel={t('cxOpen')}>
          <Text style={s.link}>{t('cxAll')} ›</Text>
        </TouchableOpacity>
      </View>
      {shown.length === 0 ? (
        <Text style={s.hint}>{overview ? t('cxWidgetEmpty') : '…'}</Text>
      ) : shown.map((c, i) => (
        <ConversationRow key={c.key} c={c} first={i === 0} photo={c.counterpartId ? photos.get(c.counterpartId) : null} onPress={() => openConversation(router, c)} />
      ))}
      {requests > 0 ? (
        <TouchableOpacity style={s.req} onPress={() => router.push('/contacts' as never)} accessibilityRole="button">
          <Ionicons name="person-add-outline" size={16} color={C.trackPrimary} accessible={false} />
          <Text style={s.reqTxt}>{t('cxRequests', { count: requests })}</Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );
}

const s = StyleSheet.create({
  card: { marginHorizontal: 20, marginBottom: 24, borderRadius: 16, borderWidth: 1, borderColor: C.trackBorder, backgroundColor: C.trackCard, paddingHorizontal: 14, paddingVertical: 12 },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 },
  title: { color: C.trackText, fontSize: 16, fontWeight: '800' },
  link: { color: C.trackPrimary, fontSize: 13, fontWeight: '700' },
  hint: { color: C.trackTextSec, fontSize: 13, paddingVertical: 8 },
  req: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 8, borderRadius: 10, backgroundColor: C.accentDim, paddingHorizontal: 10, minHeight: 40 },
  reqTxt: { color: C.trackText, fontSize: 13, fontWeight: '700' },
});
