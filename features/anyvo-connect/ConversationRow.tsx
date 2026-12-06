import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import type { useRouter } from 'expo-router';
import { C } from '@/constants/colors';
import { useCommunityT } from '@/features/community/i18n';
import { ProfileAvatar } from '@/features/community/ProfileAvatar';
import type { ProfilePhoto } from '@/features/community/profilePhotoModel';
import { badgeText, type ConnectConversation, type ConnectKind } from './connectModel';

const KIND_COLOR: Record<ConnectKind, string> = {
  contact: C.trackPrimary,
  trainer: C.trackBlue,
  client: C.trackBlue,
  group: C.warning,
};

const KIND_TAG: Record<ConnectKind, 'cxTagContact' | 'cxTagTrainer' | 'cxTagClient' | 'cxTagGroup'> = {
  contact: 'cxTagContact', trainer: 'cxTagTrainer', client: 'cxTagClient', group: 'cxTagGroup',
};

type Router = ReturnType<typeof useRouter>;

export function openConversation(router: Router, c: ConnectConversation) {
  if (c.kind === 'group' && c.groupId) {
    router.push({ pathname: '/groups/chat/[id]', params: { id: c.groupId, title: c.title ?? '' } } as never);
    return;
  }
  if (c.connectionId) router.push(`/chat/${c.connectionId}?name=${encodeURIComponent(c.title ?? '')}` as never);
}

export function ConversationRow({ c, onPress, first, photo }: { c: ConnectConversation; onPress: () => void; first?: boolean; photo?: ProfilePhoto | null }) {
  const t = useCommunityT();
  const color = KIND_COLOR[c.kind];
  const name = c.title?.trim() || t('cxUnnamed');
  const tag = t(KIND_TAG[c.kind]);
  let preview = c.lastText ?? t('cxNoMessage');
  if (c.lastText) {
    if (c.lastMine) preview = `${t('gcYou')}: ${c.lastText}`;
    else if (c.kind === 'group') preview = `${c.lastSender || t('gcDeletedAccount')}: ${c.lastText}`;
  }
  const badge = badgeText(c.unread);
  return (
    <TouchableOpacity style={[s.row, !first && s.divider]} onPress={onPress} activeOpacity={0.8}
      accessibilityRole="button"
      accessibilityLabel={`${name}, ${tag}. ${badge ? t('gcUnread', { count: c.unread }) + '. ' : ''}${preview}`}
      testID={`connect-row-${c.key}`}>
      <ProfileAvatar photo={c.kind === 'group' ? null : photo} label={name.slice(0, 1).toUpperCase()} size={40}
        color={color} backgroundColor={`${color}22`} textSize={16} testID={`connect-avatar-${c.key}`} />
      <View style={s.body}>
        <View style={s.titleRow}>
          <Text style={s.name} numberOfLines={1}>{name}</Text>
          <View style={[s.tag, { backgroundColor: `${color}22` }]}><Text style={[s.tagTxt, { color }]}>{tag.toUpperCase()}</Text></View>
        </View>
        <Text style={[s.preview, badge ? s.previewUnread : null]} numberOfLines={1}>{preview}</Text>
      </View>
      {badge ? <View style={s.badge}><Text style={s.badgeTxt}>{badge}</Text></View> : null}
    </TouchableOpacity>
  );
}

const s = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 60, paddingVertical: 8 },
  divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: C.trackBorder },
  body: { flex: 1, minWidth: 0 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  name: { flexShrink: 1, color: C.trackText, fontSize: 15, fontWeight: '800' },
  tag: { borderRadius: 6, paddingHorizontal: 6, paddingVertical: 2 },
  tagTxt: { fontSize: 9.5, fontWeight: '900', letterSpacing: 0.4 },
  preview: { color: C.trackTextSec, fontSize: 13, marginTop: 2 },
  previewUnread: { color: C.trackText, fontWeight: '700' },
  badge: { minWidth: 22, height: 22, borderRadius: 11, paddingHorizontal: 6, backgroundColor: C.trackPrimary, alignItems: 'center', justifyContent: 'center' },
  badgeTxt: { color: '#04110F', fontSize: 11.5, fontWeight: '900' },
});
