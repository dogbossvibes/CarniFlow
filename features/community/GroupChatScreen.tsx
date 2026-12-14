import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator, Alert, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text,
  TextInput, TouchableOpacity, View, type ScrollViewInstance,
} from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import * as ImagePicker from 'expo-image-picker';
import { ChatImageViewer } from '@/components/ui/ChatImageViewer';
import { C } from '@/constants/colors';
import { AnyvoActionMenu, type AnyvoMenuAction } from '@/components/ui/AnyvoActionMenu';
import { AnyvoButton } from '@/components/ui/AnyvoButton';
import { useToast } from '@/components/ui/Toast';
import { formatDate, formatTime } from '@/i18n/format';
import { haptic } from '@/lib/haptics';
import { useT } from '@/i18n';
import { useCapabilities } from '@/hooks/useCapabilities';
import { getGroupClub } from '@/features/subscription/clubPlan';
import {
  closeGroupPoll, groupChatNotifySetting, hideGroupChatMessage, listGroupChat, markGroupChatRead, sendGroupChat,
  unpinGroupChatMessage, voteGroupPoll, withdrawGroupChatMessage,
} from '@/services/groupChatService';
import { useTrainerHubT } from '@/features/trainer-hub/i18n';
import { useTrainerHub3T } from '@/features/trainer-hub/i18nStage3';
import { PollCard } from './PollCard';
import { GroupChatImageComposer } from './GroupChatImageComposer';
import { GRID_WIDTH, GroupChatImageGrid } from './GroupChatImageGrid';
import {
  groupChatImageSettings, sendGroupChatImages, signGroupChatImages, uploadGroupChatImages,
  type GroupChatImageSettings, type PickedImage,
} from './groupChatImages';
import { useCommunityT } from './i18n';
import {
  GROUP_CHAT_IMAGES_MAX, GROUP_CHAT_MAX, isNewDay, isPinned, mergeMessages, nameColor, senderLabel, type GroupChatImage, type GroupChatMessage, type GroupChatRole,
} from './groupChatModel';
import { messageExcerpt } from './model';
import { ProfileAvatar } from './ProfileAvatar';
import { useProfilePhotos } from './useProfilePhotos';
import { BOTTOM_BAR_SCREEN_EDGES, KEYBOARD_AVOIDING_BEHAVIOR } from '@/lib/safeAreaEdges';

const POLL_MS = 10_000;

function dayLabel(iso: string, today: string): string {
  const d = new Date(iso);
  const now = new Date();
  if (d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate()) return today;
  return formatDate(d, { weekday: 'short', day: '2-digit', month: '2-digit' });
}

export function GroupChatScreen({ groupId, groupTitle }: { groupId: string; groupTitle?: string }) {
  const router = useRouter();
  const t = useCommunityT();
  const { t: tApp } = useT();
  const tHub = useTrainerHubT();
  const t3 = useTrainerHub3T();
  const [voting, setVoting] = useState(false);
  const { showToast, toast } = useToast();
  const [messages, setMessages] = useState<GroupChatMessage[]>([]);
  const [role, setRole] = useState<GroupChatRole>('member');
  const [canWrite, setCanWrite] = useState(true);
  const [canAnnounce, setCanAnnounce] = useState(false);
  // Mitteilungen sind ein Trainer-Hub-Werkzeug: Trainer-Abo oder Vereinsplatz in dieser Gruppe
  // (Entscheid 2026-12-08). Der Server prüft dasselbe; hier wird nur der Knopf ausgeblendet.
  const { isTrainerModule } = useCapabilities();
  const [clubSeat, setClubSeat] = useState(false);
  useEffect(() => {
    let alive = true;
    void getGroupClub(groupId).then(c => { if (alive) setClubSeat(c?.mySeat === true); });
    return () => { alive = false; };
  }, [groupId]);
  const canUseHubTools = isTrainerModule || clubSeat;
  const [pinned, setPinned] = useState<GroupChatMessage[]>([]);
  const [state, setState] = useState<'loading' | 'ready' | 'no_access' | 'error'>('loading');
  const [hasOlder, setHasOlder] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [selected, setSelected] = useState<GroupChatMessage | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [notify, setNotify] = useState<boolean | null>(null);
  // Bilder (20261222120000_group_chat_images.sql). null = unbekannt/ältere Datenbank → kein Bild-Knopf.
  const [imageSettings, setImageSettings] = useState<GroupChatImageSettings | null>(null);
  const [imageUrls, setImageUrls] = useState<ReadonlyMap<string, string>>(new Map());
  const [draft, setDraft] = useState<{ images: PickedImage[]; caption: string; progress: number | null; error: string | null } | null>(null);
  // Bereits hochgeladene Bilder des Entwurfs: ein zweiter Versuch lädt sie nicht nochmals hoch.
  const uploaded = useRef(new Map<string, GroupChatImage>());
  const [viewer, setViewer] = useState<{ message: GroupChatMessage; index: number } | null>(null);
  // Profilbilder der Mitglieder (gemeinsame Gruppe; der Server prüft Sichtbarkeit).
  const photos = useProfilePhotos(messages.map(m => (m.mine ? null : m.senderId)));
  const scrollRef = useRef<ScrollViewInstance>(null);
  const stickToEnd = useRef(true);
  const loadedOnce = useRef(false);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  const refresh = useCallback(async () => {
    const { page, error } = await listGroupChat(groupId);
    if (!alive.current) return;
    if (error) { setState(s => (s === 'ready' ? s : 'error')); return; }
    if (!page) { setState('no_access'); return; }
    setRole(page.role);
    setCanWrite(page.canWrite);
    setCanAnnounce(page.canAnnounce);
    setPinned(page.pinned);
    if (!loadedOnce.current) { loadedOnce.current = true; setHasOlder(page.messages.length >= 50); }
    setMessages(prev => mergeMessages(prev, page.messages));
    setState('ready');
    void markGroupChatRead(groupId);
  }, [groupId]);

  // Beim Öffnen laden und alle 10 Sekunden nachsehen, solange der Chat sichtbar ist.
  useFocusEffect(useCallback(() => {
    void refresh();
    const timer = setInterval(() => { void refresh(); }, POLL_MS);
    return () => clearInterval(timer);
  }, [refresh]));

  // Nach dem Wiedereinblenden den Text neu laden (der Server liefert ihn wieder aus).
  const [reloadTick, setReloadTick] = useState(0);
  useEffect(() => { if (reloadTick > 0) void listGroupChat(groupId).then(({ page }) => {
    if (page) setMessages(prev => mergeMessages(prev, page.messages));
  }); }, [reloadTick, groupId]);

  useEffect(() => { void groupChatNotifySetting().then(v => { if (alive.current) setNotify(v); }); }, []);
  useFocusEffect(useCallback(() => {
    void groupChatImageSettings(groupId).then(v => { if (alive.current) setImageSettings(v); });
  }, [groupId]));

  // Signierte Links für sichtbare Bilder holen, die noch fehlen.
  const imagePaths = messages.flatMap(m => (m.state === 'visible' ? m.images.map(i => i.path) : [])).join('|');
  useEffect(() => {
    const missing = imagePaths ? imagePaths.split('|').filter(p => !imageUrls.has(p)) : [];
    if (missing.length === 0) return;
    void signGroupChatImages(missing).then(found => {
      if (!alive.current || found.size === 0) return;
      setImageUrls(prev => { const next = new Map(prev); found.forEach((url, path) => next.set(path, url)); return next; });
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps -- nur bei neuen Pfaden
  }, [imagePaths]);

  const loadOlder = async () => {
    const oldest = messages[0];
    if (!oldest || loadingOlder) return;
    setLoadingOlder(true);
    stickToEnd.current = false;
    const { page } = await listGroupChat(groupId, oldest.createdAt);
    if (!alive.current) return;
    setLoadingOlder(false);
    if (page) {
      setMessages(prev => mergeMessages(prev, page.messages));
      setHasOlder(page.messages.length >= 50);
    }
  };

  const send = async () => {
    const body = text.trim();
    if (!body || sending) return;
    setSending(true);
    const { message, error } = await sendGroupChat(groupId, body);
    if (!alive.current) return;
    setSending(false);
    if (message) {
      haptic.light();
      setText('');
      stickToEnd.current = true;
      setMessages(prev => mergeMessages(prev, [message]));
      return;
    }
    haptic.error();
    if (error === 'closed') { setCanWrite(false); return; }
    Alert.alert(error === 'rate_limited' ? t('gcRateLimited') : t('gcSendFailed'));
  };

  // ── Bilder senden ──
  const pickImages = async (current: PickedImage[]) => {
    const room = GROUP_CHAT_IMAGES_MAX - current.length;
    if (room <= 0) { showToast(t('gcImagesMax')); return; }
    try {
      // System-Fotoauswahl: braucht keine Fotos-Berechtigung.
      const res = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'], allowsMultipleSelection: true, selectionLimit: room, orderedSelection: true, quality: 1, exif: false,
      });
      if (res.canceled || !res.assets?.length) return;
      const added = res.assets.slice(0, room).map(a => ({ uri: a.uri, width: a.width, height: a.height }));
      if (res.assets.length > room) showToast(t('gcImagesMax'));
      setDraft(d => ({ images: [...(d?.images ?? current), ...added], caption: d?.caption ?? '', progress: null, error: null }));
    } catch {
      showToast(t('gcImagePickFailed'));
    }
  };

  const sendImages = async () => {
    if (!draft || draft.progress !== null || draft.images.length === 0) return;
    const { images, caption } = draft;
    setDraft(d => (d ? { ...d, progress: 0, error: null } : d));
    try {
      const todo = images.filter(i => !uploaded.current.has(i.uri));
      const done = images.length - todo.length;
      const fresh = await uploadGroupChatImages(groupId, todo, f => {
        if (alive.current) setDraft(d => (d ? { ...d, progress: Math.min(0.95, (done + f * todo.length) / images.length) } : d));
      });
      todo.forEach((img, i) => { if (fresh[i]) uploaded.current.set(img.uri, fresh[i]); });
      const list = images.map(i => uploaded.current.get(i.uri)).filter((x): x is GroupChatImage => !!x);
      const { message, error } = await sendGroupChatImages(groupId, caption.trim(), list);
      if (!alive.current) return;
      if (message) {
        haptic.success();
        uploaded.current.clear();
        setDraft(null);
        stickToEnd.current = true;
        setMessages(prev => mergeMessages(prev, [message]));
        return;
      }
      haptic.error();
      if (error === 'images_off') setImageSettings(v => (v ? { ...v, enabled: false } : v));
      if (error === 'closed') setCanWrite(false);
      setDraft(d => (d ? { ...d, progress: null, error: error === 'images_off' ? t('gcImagesOff')
        : error === 'rate_limited' ? t('gcRateLimited') : t('gcImageSendFailed') } : d));
    } catch {
      if (!alive.current) return;
      haptic.error();
      setDraft(d => (d ? { ...d, progress: null, error: t('gcImageSendFailed') } : d));
    }
  };

  const toggleImages = async () => {
    if (!imageSettings?.canChange) return;
    const next = await groupChatImageSettings(groupId, !imageSettings.enabled);
    if (!next) { showToast(t('gcActionFailed')); return; }
    setImageSettings(next);
    showToast(next.enabled ? t('gcImagesOnToast') : t('gcImagesOffToast'));
  };

  const replaceMessage = (id: string, patch: Partial<GroupChatMessage>) => {
    setMessages(prev => prev.map(m => (m.id === id ? { ...m, ...patch } : m)));
    if (patch.state && patch.state !== 'visible' || patch.pinnedUntil === null) setPinned(prev => prev.filter(m => m.id !== id));
  };

  const confirmWithdraw = (m: GroupChatMessage) => Alert.alert(t('gcWithdrawTitle'), t('gcWithdrawBody'), [
    { text: tApp('common.cancel'), style: 'cancel' },
    { text: t('gcWithdraw'), style: 'destructive', onPress: () => {
      void withdrawGroupChatMessage(m.id).then(ok => {
        if (ok) replaceMessage(m.id, { state: 'withdrawn', body: null, images: [] }); else showToast(t('gcActionFailed'));
      });
    } },
  ]);

  const confirmHide = (m: GroupChatMessage) => Alert.alert(t('gcHideTitle'), t('gcHideBody'), [
    { text: tApp('common.cancel'), style: 'cancel' },
    { text: t('gcHide'), style: 'destructive', onPress: () => {
      void hideGroupChatMessage(m.id, true).then(ok => {
        if (ok) replaceMessage(m.id, { state: 'hidden', body: null, images: [] }); else showToast(t('gcActionFailed'));
      });
    } },
  ]);

  // Mini-Umfrage: abstimmen bzw. Stimme zurücknehmen; der Server liefert die Nachricht neu.
  // Umfrage lokal als beendet zeigen (der nächste Abruf bringt den Stand vom Server).
  const markPollClosed = (id: string) => setMessages(prev => prev.map(x => (x.id === id && x.poll
    ? { ...x, poll: { ...x.poll, open: false, canClose: false } } : x)));

  const vote = useCallback(async (m: GroupChatMessage, option: number | null) => {
    if (voting) return;
    setVoting(true);
    const { message, error } = await voteGroupPoll(m.id, option);
    setVoting(false);
    if (message) { haptic.light(); setMessages(prev => mergeMessages(prev, [message])); return; }
    haptic.error();
    showToast(error === 'closed' ? t3('pollIsClosed') : t3('pollVoteFailed'));
    if (error === 'closed') markPollClosed(m.id);
  }, [voting, showToast, t3]);

  const closePoll = useCallback((m: GroupChatMessage) => {
    void closeGroupPoll(m.id).then(ok => {
      if (ok) { showToast(t3('pollClosedToast')); markPollClosed(m.id); } else showToast(t('gcActionFailed'));
    });
  }, [showToast, t3, t]);

  const toggleNotify = async () => {
    if (notify === null) return;
    const next = await groupChatNotifySetting(!notify);
    if (next === null) showToast(t('gcActionFailed')); else setNotify(next);
  };

  const labels = { voice: t('voiceMessage'), image: t('imageMessage'), video: t('videoMessage') };
  const notifyAction: AnyvoMenuAction | null = notify === null ? null : {
    key: 'notify', icon: notify ? 'notifications-off-outline' : 'notifications-outline',
    label: notify ? t('gcNotifyTurnOff') : t('gcNotifyTurnOn'), onPress: () => { void toggleNotify(); },
  };

  const imagesAction: AnyvoMenuAction | null = imageSettings?.canChange ? {
    key: 'images', icon: imageSettings.enabled ? 'images-outline' : 'image-outline',
    label: imageSettings.enabled ? t('gcImagesTurnOff') : t('gcImagesTurnOn'), onPress: () => { void toggleImages(); },
  } : null;
  const excerptOf = (m: GroupChatMessage) => messageExcerpt(m.images.length > 0 && !m.body ? 'image' : 'text', m.body, labels);
  const reportMessage = (m: GroupChatMessage) => {
    if (!m.senderId) return;
    router.push({ pathname: '/community/report', params: {
      userId: m.senderId, name: m.senderName, groupMessageId: m.id, excerpt: excerptOf(m) } } as never);
  };

  const menuActions: AnyvoMenuAction[] = (() => {
    if (!selected) return [notifyAction, imagesAction].filter((a): a is AnyvoMenuAction => a !== null);
    const m = selected;
    const actions: AnyvoMenuAction[] = [];
    if (m.state === 'visible' && m.images.length > 0) {
      actions.push({ key: 'open-image', icon: 'expand-outline', label: t('gcImageOpen'), onPress: () => setViewer({ message: m, index: 0 }) });
    }
    if (m.state === 'visible' && m.body) {
      actions.push({ key: 'copy', icon: 'copy-outline', label: t('gcCopy'),
        onPress: () => { void Clipboard.setStringAsync(m.body ?? '').then(() => showToast(t('gcCopied'))); } });
    }
    if (!m.mine && m.senderId) {
      const senderId = m.senderId;
      actions.unshift({ key: 'profile', icon: 'person-circle-outline', label: t('menuProfile'),
        onPress: () => router.push({ pathname: '/community/profile/[userId]', params: { userId: senderId, name: m.senderName } } as never) });
      if (m.state === 'visible') {
        actions.push({ key: 'report', icon: 'flag-outline', label: t('menuReportMessage'), destructive: true,
          onPress: () => reportMessage(m) });
      }
    }
    if (isPinned(m) && (m.mine || canAnnounce)) {
      actions.push({ key: 'unpin', icon: 'pin-outline', label: tHub('unpin'), onPress: () => {
        void unpinGroupChatMessage(m.id).then(ok => {
          if (ok) { replaceMessage(m.id, { pinnedUntil: null }); showToast(tHub('unpinned')); } else showToast(t('gcActionFailed'));
        });
      } });
    }
    if (m.poll && m.state === 'visible' && m.poll.open && m.poll.myVote) {
      actions.push({ key: 'unvote', icon: 'close-circle-outline', label: t3('pollWithdraw'), onPress: () => { void vote(m, null); } });
    }
    if (m.poll && m.state === 'visible' && m.poll.canClose) {
      actions.push({ key: 'closepoll', icon: 'stop-circle-outline', label: t3('pollClose'), onPress: () => closePoll(m) });
    }
    if (m.mine && m.state === 'visible') {
      actions.push({ key: 'withdraw', icon: 'arrow-undo-outline', label: t('gcWithdraw'), destructive: true, onPress: () => confirmWithdraw(m) });
    }
    if (role === 'leader' && !m.mine && m.state === 'visible') {
      actions.push({ key: 'hide', icon: 'eye-off-outline', label: t('gcHide'), destructive: true, onPress: () => confirmHide(m) });
    }
    if (role === 'leader' && m.state === 'hidden') {
      actions.push({ key: 'unhide', icon: 'eye-outline', label: t('gcUnhide'), onPress: () => {
        void hideGroupChatMessage(m.id, false).then(ok => { if (ok) setReloadTick(n => n + 1); else showToast(t('gcActionFailed')); });
      } });
    }
    return actions;
  })();

  return (
    <SafeAreaView style={s.safe} edges={BOTTOM_BAR_SCREEN_EDGES}>
      <View style={s.header}>
        <TouchableOpacity style={s.iconBtn} onPress={() => router.back()} hitSlop={8}
          accessibilityRole="button" accessibilityLabel={tApp('common.back')}>
          <Ionicons name="chevron-back" size={22} color={C.white} />
        </TouchableOpacity>
        <View style={s.headerText}>
          <Text style={s.headerTitle} accessibilityRole="header">{t('gcTitle')}</Text>
          {groupTitle ? <Text style={s.headerSub} numberOfLines={1}>{groupTitle}</Text> : null}
        </View>
        {canAnnounce && canWrite && canUseHubTools ? (
          <TouchableOpacity style={s.iconBtn} hitSlop={8} testID="group-chat-announce"
            onPress={() => router.push({ pathname: '/trainer/announce', params: { groupId } } as never)}
            accessibilityRole="button" accessibilityLabel={tHub('announceInChat')}>
            <Ionicons name="megaphone-outline" size={19} color={C.accent} />
          </TouchableOpacity>
        ) : null}
        <TouchableOpacity style={s.iconBtn} onPress={() => { setSelected(null); setMenuOpen(true); }} hitSlop={8}
          accessibilityRole="button" accessibilityLabel={t('menuTitle')} testID="group-chat-menu">
          <Ionicons name="ellipsis-horizontal" size={20} color={C.white} />
        </TouchableOpacity>
      </View>
      <AnyvoActionMenu visible={menuOpen} onClose={() => { setMenuOpen(false); setSelected(null); }}
        title={selected ? (selected.body || selected.images.length ? excerptOf(selected) : senderLabel(selected, t('gcDeletedAccount')))
          : `${t('gcNotify')}: ${notify ? t('gcNotifyOn') : t('gcNotifyOff')}`}
        actions={menuActions} />

      {state === 'ready' && pinned.length > 0 ? (
        <View style={s.pinnedBar}>
          {pinned.map(p => (
            <Pressable key={p.id} style={s.pinnedItem} onLongPress={() => { setSelected(p); setMenuOpen(true); }}
              accessibilityRole="text" accessibilityLabel={`${tHub('badge')}: ${p.title ?? ''}`}>
              <Ionicons name="pin" size={14} color={C.accent} />
              <View style={s.flex}>
                <Text style={s.pinnedTitle} numberOfLines={1}>{p.title ?? p.body}</Text>
                <Text style={s.pinnedSub} numberOfLines={1}>{`${senderLabel(p, t('gcDeletedAccount'))} · ${tHub('pinnedUntil', {
                  date: formatDate(new Date(p.pinnedUntil ?? p.createdAt), { weekday: 'short', day: '2-digit', month: '2-digit' }) })}`}</Text>
              </View>
            </Pressable>
          ))}
        </View>
      ) : null}

      <KeyboardAvoidingView style={s.flex} behavior={KEYBOARD_AVOIDING_BEHAVIOR} keyboardVerticalOffset={Platform.OS === 'ios' ? 8 : 0}>
        {state === 'loading' ? (
          <ActivityIndicator color={C.accent} style={{ marginTop: 40 }} />
        ) : state === 'no_access' || state === 'error' ? (
          <View style={s.center}>
            <Text style={s.centerTxt} accessibilityRole="alert">{state === 'no_access' ? t('gcNoAccess') : t('gcLoadFailed')}</Text>
            {state === 'error' ? <AnyvoButton label={t('retry')} variant="secondary" onPress={() => { setState('loading'); void refresh(); }} /> : null}
          </View>
        ) : (
          <ScrollView ref={scrollRef} contentContainerStyle={s.thread} showsVerticalScrollIndicator={false}
            onContentSizeChange={() => { if (stickToEnd.current) scrollRef.current?.scrollToEnd({ animated: false }); }}
            onScrollBeginDrag={() => { stickToEnd.current = false; }}
            onMomentumScrollEnd={e => {
              const { contentOffset, contentSize, layoutMeasurement } = e.nativeEvent;
              stickToEnd.current = contentOffset.y + layoutMeasurement.height >= contentSize.height - 40;
            }}>
            {hasOlder ? (
              <TouchableOpacity style={s.older} onPress={() => { void loadOlder(); }} disabled={loadingOlder} accessibilityRole="button">
                {loadingOlder ? <ActivityIndicator color={C.accent} size="small" /> : <Text style={s.olderTxt}>{t('gcLoadOlder')}</Text>}
              </TouchableOpacity>
            ) : null}
            {messages.length === 0 ? <Text style={s.emptyTxt}>{t('gcEmpty')}</Text> : null}
            {messages.map((m, i) => {
              const prev = messages[i - 1];
              const newDay = isNewDay(prev, m);
              const showName = !m.mine && (newDay || prev?.senderId !== m.senderId);
              const muted = m.state !== 'visible';
              return (
                <View key={m.id}>
                  {newDay ? <Text style={s.day}>{dayLabel(m.createdAt, t('gcToday'))}</Text> : null}
                  <View style={m.mine ? undefined : s.otherRow}>
                  {m.mine ? null : showName ? (
                    <ProfileAvatar photo={m.senderId ? photos.get(m.senderId) : null}
                      label={senderLabel(m, '?').trim().slice(0, 1).toUpperCase() || '?'} size={28}
                      color={nameColor(m.senderId)} style={s.msgAvatar} textSize={12} />
                  ) : <View style={s.msgAvatarSpace} />}
                  <Pressable
                    style={[s.wrap, m.mine ? s.wrapMine : s.wrapOther, !m.mine && s.wrapShrink, (m.kind === 'announcement' || m.poll) && m.state === 'visible' && s.wrapAnnounce]}
                    onLongPress={() => { haptic.light(); setSelected(m); setMenuOpen(true); }} delayLongPress={350}
                    accessibilityActions={[{ name: 'longpress' }]}
                    onAccessibilityAction={() => { setSelected(m); setMenuOpen(true); }}>
                    {showName ? (
                      <Text style={[s.name, { color: nameColor(m.senderId) }]}>
                        {senderLabel(m, t('gcDeletedAccount'))}{m.senderIsLeader ? <Text style={s.leader}>{`  ${t('gcLeader')}`}</Text>
                          : m.senderIsTrainer ? <Text style={s.leader}>{`  ${tHub('trainerTag')}`}</Text> : null}
                      </Text>
                    ) : null}
                    {m.kind === 'poll' && m.state === 'visible' && m.poll ? (
                      <PollCard message={m} poll={m.poll} selected={selected?.id === m.id && menuOpen} busy={voting}
                        onVote={option => { void vote(m, option); }} />
                    ) : m.kind === 'announcement' && m.state === 'visible' ? (
                      <View style={[s.announce, selected?.id === m.id && menuOpen && s.bubbleSelected]} testID={`announcement-${m.id}`}>
                        <View style={s.announceHead}>
                          <Text style={s.announceBadge}>{tHub('badge').toUpperCase()}</Text>
                          {m.broadcastCount && m.broadcastCount > 1 ? <Text style={s.announceMeta}>{tHub('alsoTo', { count: m.broadcastCount })}</Text> : null}
                        </View>
                        {m.title ? <Text style={s.announceTitle}>{m.title}</Text> : null}
                        <Text style={s.body}>{m.body}</Text>
                        <View style={s.announceFoot}>
                          <Text style={s.announceMeta}>
                            {isPinned(m) ? `📌 ${tHub('pinnedUntil', { date: formatDate(new Date(m.pinnedUntil ?? m.createdAt), { weekday: 'short', day: '2-digit', month: '2-digit' }) })}  ` : ''}
                            {formatTime(new Date(m.createdAt))}
                          </Text>
                          {m.readCount !== null && m.readerTotal !== null ? (
                            <Text style={s.announceMeta}>{tHub('readOf', { read: m.readCount, total: m.readerTotal })}</Text>
                          ) : null}
                        </View>
                      </View>
                    ) : (
                    <View style={[s.bubble, m.mine ? s.bubbleMine : s.bubbleOther, muted && s.bubbleMuted,
                      !muted && m.images.length > 0 && s.bubbleImages,
                      selected?.id === m.id && menuOpen && s.bubbleSelected]}>
                      {!muted && m.images.length > 0 ? (
                        <GroupChatImageGrid images={m.images} urls={imageUrls}
                          onOpen={index => setViewer({ message: m, index })}
                          label={(n, total) => t('gcImageView', { n, total })} />
                      ) : null}
                      {muted || m.body ? (
                        <Text style={[s.body, m.mine && !muted && s.bodyMine, muted && s.bodyMuted, !muted && m.images.length > 0 && s.caption]}>
                          {m.state === 'hidden' ? t('gcHidden') : m.state === 'withdrawn' ? t('gcWithdrawn') : m.body}
                        </Text>
                      ) : null}
                      <Text style={[s.time, m.mine && !muted ? s.timeMine : null]}>{formatTime(new Date(m.createdAt))}</Text>
                    </View>
                    )}
                  </Pressable>
                  </View>
                </View>
              );
            })}
          </ScrollView>
        )}

        {state === 'ready' ? (canWrite ? (
          <View style={s.inputBar}>
            {imageSettings?.enabled && Platform.OS !== 'web' ? (
              <TouchableOpacity style={s.pickBtn} onPress={() => { void pickImages([]); }} disabled={sending || draft !== null}
                accessibilityRole="button" accessibilityLabel={t('gcImageButton')} testID="group-chat-pick-image">
                <Ionicons name="image-outline" size={23} color={C.muted} />
              </TouchableOpacity>
            ) : null}
            <TextInput style={s.input} value={text} onChangeText={v => setText(v.slice(0, GROUP_CHAT_MAX))}
              placeholder={t('gcPlaceholder')} placeholderTextColor={C.subtle} multiline maxLength={GROUP_CHAT_MAX}
              accessibilityLabel={t('gcPlaceholder')} />
            <TouchableOpacity style={[s.sendBtn, (!text.trim() || sending) && { opacity: 0.4 }]} onPress={() => { void send(); }}
              disabled={!text.trim() || sending} accessibilityRole="button" accessibilityLabel={tApp('chat.send')}>
              {sending ? <ActivityIndicator color={C.accentText} size="small" /> : <Ionicons name="arrow-up" size={20} color={C.accentText} />}
            </TouchableOpacity>
          </View>
        ) : (
          <View style={s.closedBar} accessibilityRole="alert">
            <Ionicons name="lock-closed-outline" size={18} color={C.muted} />
            <Text style={s.closedTxt}>{t('gcClosed')}</Text>
          </View>
        )) : null}
      </KeyboardAvoidingView>
      <GroupChatImageComposer visible={draft !== null} images={draft?.images ?? []} caption={draft?.caption ?? ''}
        onCaption={v => setDraft(d => (d ? { ...d, caption: v } : d))}
        onRemove={i => setDraft(d => {
          if (!d) return d;
          const images = d.images.filter((_, j) => j !== i);
          return images.length ? { ...d, images, error: null } : null;
        })}
        onAdd={() => { void pickImages(draft?.images ?? []); }}
        onSend={() => { void sendImages(); }}
        onClose={() => { uploaded.current.clear(); setDraft(null); }}
        progress={draft?.progress ?? null} error={draft?.error ?? null}
        labels={{
          title: groupTitle ? t('gcImagesTo', { name: groupTitle }) : t('gcImagesToGroup'),
          subtitle: n => (n === 1 ? t('gcImagesOne') : t('gcImagesMany', { count: n })),
          close: t('gcImageClose'), remove: t('gcImageRemove'), add: t('gcImageAdd'), caption: t('gcImageCaption'),
          privacy: t('gcImagePrivacy'), send: t('gcImageSend'), sending: percent => t('gcImageSending', { percent }),
        }} />
      {viewer ? <ChatImageViewer key={`${viewer.message.id}:${viewer.index}`} visible
        images={(viewer?.message.images ?? []).map(img => ({ key: img.path, url: imageUrls.get(img.path) ?? null, w: img.w, h: img.h }))}
        startIndex={viewer?.index ?? 0}
        title={viewer ? (viewer.message.mine ? t('gcYou') : senderLabel(viewer.message, t('gcDeletedAccount'))) : undefined}
        subtitle={viewer ? `${dayLabel(viewer.message.createdAt, t('gcToday'))}, ${formatTime(new Date(viewer.message.createdAt))}${groupTitle ? ` · ${groupTitle}` : ''}` : undefined}
        caption={viewer?.message.body}
        onClose={() => setViewer(null)}
        onReport={viewer && !viewer.message.mine && viewer.message.senderId ? () => { const m = viewer.message; setViewer(null); reportMessage(m); } : undefined}
        labels={{
          close: t('gcImageClose'), share: t('gcImageShare'), report: t('gcImageReport'),
          shareFailed: t('gcImageShareFailed'), loadFailed: t('gcImageLoadFailed'),
          position: (n, total) => t('gcImagePosition', { n, total }),
        }} /> : null}
      {toast}
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: C.bg },
  flex: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingTop: 8, paddingBottom: 12, borderBottomWidth: 1, borderBottomColor: C.border },
  iconBtn: { width: 44, height: 44, borderRadius: 12, backgroundColor: C.cardAlt, borderWidth: 1, borderColor: C.border, alignItems: 'center', justifyContent: 'center' },
  headerText: { flex: 1, alignItems: 'center' },
  headerTitle: { fontSize: 16, color: C.white, fontWeight: '900' },
  headerSub: { fontSize: 12, color: C.textMuted, marginTop: 2 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 14 },
  centerTxt: { color: C.textMuted, fontSize: 15, textAlign: 'center' },
  thread: { paddingHorizontal: 16, paddingTop: 12, paddingBottom: 12, gap: 6 },
  older: { alignSelf: 'center', paddingHorizontal: 14, paddingVertical: 8, minHeight: 44, justifyContent: 'center' },
  olderTxt: { color: C.accent, fontSize: 13, fontWeight: '700' },
  emptyTxt: { fontSize: 13, color: C.textMuted, textAlign: 'center', marginTop: 40, paddingHorizontal: 24, lineHeight: 19 },
  day: { alignSelf: 'center', fontSize: 11, color: C.textMuted, backgroundColor: C.card, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 4, marginVertical: 8, overflow: 'hidden' },
  wrap: { maxWidth: '82%' },
  wrapMine: { alignSelf: 'flex-end' },
  wrapOther: { alignSelf: 'flex-start' },
  wrapShrink: { flexShrink: 1 },
  otherRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 6 },
  msgAvatar: { marginTop: 6 },
  msgAvatarSpace: { width: 28 },
  name: { fontSize: 12, fontWeight: '800', marginLeft: 4, marginBottom: 2, marginTop: 4 },
  leader: { color: C.sparteKarteUnterordnung, fontSize: 11, fontWeight: '900' },
  bubble: { borderRadius: 18, paddingHorizontal: 14, paddingVertical: 9 },
  bubbleMine: { backgroundColor: C.accent, borderBottomRightRadius: 6 },
  bubbleOther: { backgroundColor: C.card, borderWidth: 1, borderColor: C.border, borderBottomLeftRadius: 6 },
  bubbleMuted: { backgroundColor: C.bg, borderWidth: 1, borderColor: C.borderLight, borderStyle: 'dashed' },
  bubbleSelected: { borderColor: C.accent, borderWidth: 2 },
  body: { fontSize: 15, color: C.white, lineHeight: 21 },
  bodyMine: { color: C.accentText },
  bodyMuted: { color: C.textMuted, fontStyle: 'italic', fontSize: 14 },
  time: { fontSize: 10, marginTop: 3, alignSelf: 'flex-end', color: C.textMuted },
  timeMine: { color: 'rgba(6,6,6,0.55)' },
  // Feste Breite = Bildraster: ein langer Bildtext bricht um, statt die Blase breiter als die Bilder zu machen.
  bubbleImages: { width: GRID_WIDTH + 8, paddingHorizontal: 4, paddingTop: 4, paddingBottom: 6 },
  caption: { paddingHorizontal: 8, paddingTop: 6 },
  pickBtn: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  inputBar: { flexDirection: 'row', alignItems: 'flex-end', gap: 8, paddingHorizontal: 12, paddingVertical: 10, borderTopWidth: 1, borderTopColor: C.border, backgroundColor: C.bg },
  input: { flex: 1, maxHeight: 120, minHeight: 44, backgroundColor: C.input, borderRadius: 20, borderWidth: 1, borderColor: C.border, paddingHorizontal: 14, paddingTop: 11, paddingBottom: 11, color: C.white, fontSize: 15 },
  sendBtn: { width: 44, height: 44, borderRadius: 22, backgroundColor: C.accent, alignItems: 'center', justifyContent: 'center' },
  closedBar: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, paddingVertical: 14, borderTopWidth: 1, borderTopColor: C.border, backgroundColor: C.bg },
  closedTxt: { flex: 1, fontSize: 13, color: C.muted, lineHeight: 18 },
  wrapAnnounce: { maxWidth: '92%', minWidth: '70%' },
  announce: { borderRadius: 18, borderWidth: 1, borderColor: `${C.accent}88`, backgroundColor: `${C.accent}12`, paddingHorizontal: 14, paddingVertical: 11, gap: 4 },
  announceHead: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  announceBadge: { fontSize: 10, fontWeight: '900', color: C.accentText, backgroundColor: C.accent, borderRadius: 5, paddingHorizontal: 6, paddingVertical: 2, overflow: 'hidden' },
  announceTitle: { fontSize: 15.5, color: C.white, fontWeight: '900', marginTop: 2 },
  announceFoot: { flexDirection: 'row', justifyContent: 'space-between', gap: 8, marginTop: 6, flexWrap: 'wrap' },
  announceMeta: { fontSize: 11, color: C.muted },
  pinnedBar: { paddingHorizontal: 16, paddingVertical: 8, gap: 6, borderBottomWidth: 1, borderBottomColor: C.border, backgroundColor: C.bg },
  pinnedItem: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: C.card, borderWidth: 1, borderColor: `${C.accent}55`, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 8, minHeight: 44 },
  pinnedTitle: { fontSize: 13, color: C.white, fontWeight: '800' },
  pinnedSub: { fontSize: 11, color: C.textMuted, marginTop: 1 },
});
