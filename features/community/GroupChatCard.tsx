import { useCallback, useRef, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { C } from '@/constants/colors';
import { AnyvoCard } from '@/components/ui/AnyvoCard';
import { getGroupChatSummary } from '@/services/groupChatService';
import { useCommunityT } from './i18n';
import { previewBody, senderLabel, type GroupChatSummary } from './groupChatModel';

// Karte «Gruppenchat» in der Gruppe: letzte Nachricht und Anzahl ungelesen.
export function GroupChatCard({ groupId, groupTitle }: { groupId: string; groupTitle: string }) {
  const router = useRouter();
  const t = useCommunityT();
  const [summary, setSummary] = useState<GroupChatSummary | null>(null);
  const alive = useRef(true);

  useFocusEffect(useCallback(() => {
    alive.current = true;
    void getGroupChatSummary(groupId).then(s => { if (alive.current) setSummary(s); });
    return () => { alive.current = false; };
  }, [groupId]));

  const last = summary?.last;
  const lastText = last ? previewBody(last, t('cxImage')) : null;
  const preview = last && lastText ? `${last.mine ? t('gcYou') : senderLabel(last, t('gcDeletedAccount'))}: ${lastText}` : t('gcCardEmpty');
  const unread = summary?.unread ?? 0;

  return (
    <AnyvoCard>
      <TouchableOpacity style={s.row} accessibilityRole="button" testID="group-chat-card"
        accessibilityLabel={`${t('gcTitle')}. ${unread > 0 ? t('gcUnread', { count: unread }) + '. ' : ''}${preview}`}
        onPress={() => router.push({ pathname: '/groups/chat/[id]', params: { id: groupId, title: groupTitle } } as never)}>
        <View style={s.icon}><Ionicons name="chatbubbles-outline" size={20} color={C.trackPrimary} accessible={false} /></View>
        <View style={s.text}>
          <Text style={s.title}>{t('gcTitle')}</Text>
          <Text style={s.preview} numberOfLines={2}>{preview}</Text>
        </View>
        {unread > 0 ? (
          <View style={s.badge}><Text style={s.badgeTxt}>{unread > 99 ? '99+' : unread}</Text></View>
        ) : (
          <Ionicons name="chevron-forward" size={18} color={C.trackTextMut} accessible={false} />
        )}
      </TouchableOpacity>
    </AnyvoCard>
  );
}

const s = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56 },
  icon: { width: 40, height: 40, borderRadius: 12, backgroundColor: C.accentDim, alignItems: 'center', justifyContent: 'center' },
  text: { flex: 1 },
  title: { color: C.trackText, fontSize: 15, fontWeight: '800' },
  preview: { color: C.trackTextSec, fontSize: 12, marginTop: 2, lineHeight: 17 },
  badge: { minWidth: 24, height: 24, borderRadius: 12, paddingHorizontal: 7, backgroundColor: C.trackPrimary, alignItems: 'center', justifyContent: 'center' },
  badgeTxt: { color: '#04110F', fontSize: 12, fontWeight: '900' },
});
