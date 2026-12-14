import { setAppAudioModeAsync } from '@/lib/greetingAudioSafety';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator, Alert, Image, KeyboardAvoidingView, Platform, Pressable, ScrollView,
  StyleSheet, Text, TextInput, TouchableOpacity, View, type ScrollViewInstance,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import * as FileSystem from 'expo-file-system/legacy';
import * as ImagePicker from 'expo-image-picker';
import {
  useAudioRecorder, useAudioPlayer, AudioModule, RecordingPresets,
} from 'expo-audio';
import { useVideoPlayer, VideoView } from 'expo-video';
import { C } from '@/constants/colors';
import { supabase } from '@/lib/supabase';
import { useSession } from '@/hooks/useSession';
import { useProfile } from '@/hooks/useProfile';
import { useT } from '@/i18n';
import { uploadAudio, uploadVideo, uploadImage } from '@/services/mediaService';
import { signMediaUrl } from '@/lib/mediaUrl';
import {
  findContactPairChat, getMessages, getOrCreateChat, markRead, mergeChatMessages, sendMessage, subscribeChat,
} from '@/services/chatService';
import { tapHaptic, haptic } from '@/lib/haptics';
import { AnyvoActionMenu, type AnyvoMenuAction } from '@/components/ui/AnyvoActionMenu';
import { useCommunityT } from '@/features/community/i18n';
import { messageExcerpt } from '@/features/community/model';
import { ProfileAvatar } from '@/features/community/ProfileAvatar';
import { useProfilePhoto } from '@/features/community/useProfilePhotos';
import { canSendInChat } from '@/services/communityService';
import { blockContact } from '@/services/contactService';
import type { ChatMessage, ChatMessageType } from '@/types/chat';
import { CHAT_VIDEO_MAX_BYTES, megabytes } from '@/lib/mediaLimits';
import { ChatImageViewer } from '@/components/ui/ChatImageViewer';
import { BOTTOM_BAR_SCREEN_EDGES, KEYBOARD_AVOIDING_BEHAVIOR } from '@/lib/safeAreaEdges';

// Dateigrösse in Bytes: zuerst die Angabe der Auswahl, sonst vom Dateisystem.
// null = unbekannt (dann wird nicht blockiert, der Server prüft selbst).
async function localFileSize(uri: string, known?: number | null): Promise<number | null> {
  if (typeof known === 'number' && known > 0) return known;
  try {
    const info = await FileSystem.getInfoAsync(uri);
    return info.exists && typeof info.size === 'number' ? info.size : null;
  } catch { return null; }
}

function fmtTime(iso: string): string {
  const d = new Date(iso);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export default function ChatThreadScreen() {
  const { id, name } = useLocalSearchParams<{ id: string; name?: string }>();
  const router = useRouter();
  const { session } = useSession();
  const { profile } = useProfile();
  const { t } = useT();
  const tc = useCommunityT();
  const meId = session?.user.id;
  const connectionId = id;

  const [chatId, setChatId]   = useState<string | null>(null);
  // Kontakte haben je Richtung eine Verbindung und damit evtl. einen zweiten Chat.
  // Beide werden zusammen angezeigt, damit beide Seiten denselben Verlauf sehen.
  const [pairChatId, setPairChatId] = useState<string | null>(null);
  const [counterpartId, setCounterpartId] = useState<string | null>(null);
  const counterpartPhoto = useProfilePhoto(counterpartId);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [loading, setLoading]   = useState(true);
  const [text, setText]         = useState('');
  const [sending, setSending]   = useState(false);
  const [recording, setRecording] = useState(false);
  const [seconds, setSeconds]   = useState(0);
  const [blocked, setBlocked]   = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [selected, setSelected] = useState<ChatMessage | null>(null);
  // Bild im Vollbild (antippen im Verlauf).
  const [viewer, setViewer] = useState<{ message: ChatMessage; url: string } | null>(null);
  const scrollRef = useRef<ScrollViewInstance>(null);
  const timerRef  = useRef<ReturnType<typeof setInterval> | null>(null);
  const recorder  = useAudioRecorder(RecordingPresets.HIGH_QUALITY);

  const senderName = profile?.trainer_name ?? profile?.full_name ?? t('chat.someoneFallback');

  // Connection laden (Gegenüber bestimmen) + Chat holen/anlegen + Nachrichten.
  useEffect(() => {
    if (!meId || !connectionId) return;
    let active = true;
    (async () => {
      const { data: conn } = await supabase
        .from('connections').select('owner_user_id, connected_user_id, connection_type')
        .eq('id', connectionId).maybeSingle();
      const other = conn ? (conn.owner_user_id === meId ? conn.connected_user_id : conn.owner_user_id) : null;
      if (other && active) setCounterpartId(other);
      const cid = await getOrCreateChat(connectionId);
      const pid = conn?.connection_type === 'contact' && other ? await findContactPairChat(meId, other, connectionId) : null;
      if (!active) return;
      setChatId(cid);
      setPairChatId(pid);
      if (cid) {
        // Nach einer Blockierung sperrt der Server das Schreiben; hier nur die Anzeige.
        void canSendInChat(cid).then(ok => { if (active) setBlocked(!ok); });
        const [msgs, pairMsgs] = await Promise.all([getMessages(cid), pid ? getMessages(pid) : Promise.resolve([])]);
        if (!active) return;
        setMessages(mergeChatMessages(msgs, pairMsgs));
        markRead(cid, meId);
        if (pid) markRead(pid, meId);
      }
      setLoading(false);
    })();
    return () => { active = false; };
  }, [meId, connectionId]);

  // Realtime.
  useEffect(() => {
    if (!chatId || !meId) return;
    const unsub = subscribeChat(chatId, meId, m => {
      setMessages(prev => mergeChatMessages(prev, [m]));
      markRead(chatId, meId);
    });
    return unsub;
  }, [chatId, meId]);

  useEffect(() => {
    if (!pairChatId || !meId) return;
    const unsub = subscribeChat(pairChatId, meId, m => {
      setMessages(prev => mergeChatMessages(prev, [m]));
      markRead(pairChatId, meId);
    });
    return unsub;
  }, [pairChatId, meId]);

  const push = (m: ChatMessage) => setMessages(prev => prev.some(x => x.id === m.id) ? prev : [...prev, m]);

  // Gibt true zurück, wenn die Nachricht gespeichert ist.
  const doSend = async (type: ChatMessageType, content: string): Promise<boolean> => {
    if (!meId || !chatId || !counterpartId) return false;
    setSending(true);
    const { data, error } = await sendMessage({ chatId, senderId: meId, recipientId: counterpartId, senderName, type, content });
    setSending(false);
    if (error || !data) {
      haptic.error();
      const ok = await canSendInChat(chatId);
      if (!ok) { setBlocked(true); return false; }
      // Verständliche Meldung statt der technischen Server-Meldung (oft Englisch).
      Alert.alert(t('common.error'), t(type === 'text' ? 'chat.sendFailedKept' : 'media.sendFailed'));
      return false;
    }
    push(data);
    return true;
  };

  const sendText = async () => {
    const trimmed = text.trim();
    if (!trimmed) return;
    haptic.light();   // Senden = leichtes Klickfeedback, kein Success pro Nachricht
    setText('');
    // Scheitert das Senden (z. B. kein Netz), kommt der Text zurück ins Feld,
    // ausser es wurde inzwischen schon Neues getippt.
    if (!(await doSend('text', trimmed))) setText(current => (current ? current : trimmed));
  };

  // ── Sprachnachricht ──
  const startRec = async () => {
    try {
      const { granted } = await AudioModule.requestRecordingPermissionsAsync();
      if (!granted) { Alert.alert(t('comments.microphoneRequired'), t('comments.microphonePermission')); return; }
      await setAppAudioModeAsync({ playsInSilentMode: true, allowsRecording: true });
      await recorder.prepareToRecordAsync();
      recorder.record();
      setRecording(true); setSeconds(0);
      timerRef.current = setInterval(() => setSeconds(s => s + 1), 1000);
    } catch { Alert.alert(t('share.notReadyTitle'), t('comments.recordingStartFailed')); }
  };
  const stopRec = async () => {
    if (!recording) return;
    if (timerRef.current) clearInterval(timerRef.current);
    setRecording(false);
    try {
      await recorder.stop();
      await setAppAudioModeAsync({ playsInSilentMode: true, allowsRecording: false });
      const uri = recorder.uri;
      if (!uri) return;
      setSending(true);
      const { url } = await uploadAudio(uri);
      await doSend('voice', url);
    } catch { Alert.alert(t('share.notReadyTitle'), t('comments.voiceSendFailed')); }
    finally { setSending(false); }
  };

  // ── Bild / Video ──
  const pickMedia = async (kind: 'image' | 'video') => {
    try {
      // Android und iOS 14+ nutzen die System-Fotoauswahl: Sie braucht keine
      // Fotos-Berechtigung. Früher blockierte eine abgelehnte Berechtigung auf
      // dem iPhone das Senden ganz, obwohl die Auswahl auch ohne sie geht.
      setSending(true);   // iOS rechnet Videos nach der Auswahl um, das dauert kurz
      const res = await ImagePicker.launchImageLibraryAsync(
        kind === 'image'
          ? { mediaTypes: ['images'], quality: 0.8 }
          : {
              mediaTypes: ['videos'], quality: 0.7, videoMaxDuration: 120,
              // iOS: als MP4 (H.264, 960×540) ausgeben statt als Original-.mov (oft HEVC/4K).
              // Spielt so auch auf Android-Geräten und die Datei wird viel kleiner.
              videoExportPreset: ImagePicker.VideoExportPreset.H264_960x540,
            },
      );
      const asset = res.canceled ? undefined : res.assets[0];
      if (!asset) return;
      if (kind === 'video') {
        const size = await localFileSize(asset.uri, asset.fileSize);
        if (size != null && size > CHAT_VIDEO_MAX_BYTES) {
          haptic.error();
          Alert.alert(t('share.notReadyTitle'), t('media.videoTooLarge', { mb: megabytes(CHAT_VIDEO_MAX_BYTES) }));
          return;
        }
      }
      const { url } = kind === 'image' ? await uploadImage(asset.uri) : await uploadVideo(asset.uri);
      await doSend(kind, url);
    } catch { Alert.alert(t('share.notReadyTitle'), t('media.sendFailed')); }
    finally { setSending(false); }
  };

  const labels = { voice: tc('voiceMessage'), image: tc('imageMessage'), video: tc('videoMessage') };
  const otherName = name?.trim() || tc('someone');
  const confirmBlock = () => {
    if (!counterpartId) return;
    Alert.alert(tc('blockTitle', { name: otherName }), tc('blockBody'), [
      { text: t('common.cancel'), style: 'cancel' },
      { text: tc('block'), style: 'destructive', onPress: () => {
        void blockContact(counterpartId).then(ok => {
          if (ok) { haptic.success(); setBlocked(true); } else { haptic.error(); Alert.alert(tc('blockFailed')); }
        });
      } },
    ]);
  };
  const menuActions: AnyvoMenuAction[] = counterpartId ? [
    { key: 'profile', label: tc('menuProfile'), icon: 'person-circle-outline',
      onPress: () => router.push({ pathname: '/community/profile/[userId]', params: { userId: counterpartId, name: name ?? '', connectionId } } as never) },
    ...(selected ? [{ key: 'report-message', label: tc('menuReportMessage'), icon: 'flag-outline' as const, destructive: true,
      onPress: () => router.push({ pathname: '/community/report', params: {
        userId: counterpartId, name: name ?? '', messageId: selected.id,
        excerpt: messageExcerpt(selected.message_type, selected.content, labels) } } as never) }]
      : [{ key: 'report-person', label: tc('menuReportPerson', { name: otherName }), icon: 'flag-outline' as const, destructive: true,
        onPress: () => router.push({ pathname: '/community/report', params: { userId: counterpartId, name: name ?? '', hasPhoto: counterpartPhoto ? '1' : '' } } as never) }]),
    ...(blocked ? [] : [{ key: 'block', label: tc('menuBlock', { name: otherName }), icon: 'ban-outline' as const, destructive: true, onPress: confirmBlock }]),
  ] : [];

  return (
    <SafeAreaView style={s.safe} edges={BOTTOM_BAR_SCREEN_EDGES}>
      <View style={s.header}>
        <TouchableOpacity style={s.back} onPress={() => router.back()} hitSlop={8}><Ionicons name="chevron-back" size={22} color={C.white} /></TouchableOpacity>
        {counterpartPhoto && counterpartId ? (
          <TouchableOpacity onPress={() => router.push({ pathname: '/community/profile/[userId]', params: { userId: counterpartId, name: name ?? '', connectionId } } as never)}
            accessibilityRole="button" accessibilityLabel={tc('menuProfile')} testID="chat-header-photo">
            <ProfileAvatar photo={counterpartPhoto} label={(name ?? '?').slice(0, 1).toUpperCase()} size={34} />
          </TouchableOpacity>
        ) : null}
        <Text style={s.headerName} numberOfLines={1}>{name || t('chat.title')}</Text>
        {counterpartId ? (
          <TouchableOpacity style={s.back} onPress={() => { setSelected(null); setMenuOpen(true); }} hitSlop={8}
            accessibilityRole="button" accessibilityLabel={tc('menuTitle')} testID="chat-menu">
            <Ionicons name="ellipsis-horizontal" size={20} color={C.white} />
          </TouchableOpacity>
        ) : null}
      </View>
      <AnyvoActionMenu visible={menuOpen} onClose={() => { setMenuOpen(false); setSelected(null); }}
        title={selected ? messageExcerpt(selected.message_type, selected.content, labels) : tc('selectHint')}
        actions={menuActions} />

      <KeyboardAvoidingView style={{ flex: 1 }} behavior={KEYBOARD_AVOIDING_BEHAVIOR} keyboardVerticalOffset={Platform.OS === 'ios' ? 8 : 0}>
        {loading ? (
          <ActivityIndicator color={C.accent} style={{ marginTop: 40 }} />
        ) : (
          <ScrollView
            ref={scrollRef}
            contentContainerStyle={s.thread}
            showsVerticalScrollIndicator={false}
            onContentSizeChange={() => scrollRef.current?.scrollToEnd({ animated: true })}
          >
            {messages.length === 0 && <Text style={s.emptyTxt}>{t('chat.noMessagesFirst')}</Text>}
            {messages.map(m => (
              <Bubble key={m.id} m={m} mine={m.sender_id === meId} selected={selected?.id === m.id}
                onOpenImage={url => setViewer({ message: m, url })}
                onLongPress={m.sender_id !== meId && counterpartId ? () => { haptic.light(); setSelected(m); setMenuOpen(true); } : undefined} />
            ))}
          </ScrollView>
        )}

        {blocked ? (
          <View style={s.blockedBar} accessibilityRole="alert">
            <Ionicons name="lock-closed-outline" size={18} color={C.muted} />
            <Text style={s.blockedTxt}>{tc('chatBlocked')}</Text>
          </View>
        ) : (
        <View style={s.inputBar}>
          {recording ? (
            <View style={s.recRow}>
              <View style={s.recDot} />
              <Text style={s.recTxt}>{t('comments.recording', { duration: `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}` })}</Text>
              <TouchableOpacity style={s.recStop} onPress={stopRec} activeOpacity={0.85}>
                <Ionicons name="stop" size={18} color={C.accentText} />
                <Text style={s.recStopTxt}>{t('chat.send')}</Text>
              </TouchableOpacity>
            </View>
          ) : (
            <>
              <TouchableOpacity style={s.iconBtn} onPress={() => pickMedia('image')} disabled={sending} hitSlop={6}
                accessibilityRole="button" accessibilityLabel={tc('imageMessage')} testID="chat-pick-image">
                <Ionicons name="image-outline" size={22} color={C.muted} />
              </TouchableOpacity>
              <TouchableOpacity style={s.iconBtn} onPress={() => pickMedia('video')} disabled={sending} hitSlop={6}
                accessibilityRole="button" accessibilityLabel={tc('videoMessage')} testID="chat-pick-video">
                <Ionicons name="videocam-outline" size={22} color={C.muted} />
              </TouchableOpacity>
              <TouchableOpacity style={s.iconBtn} onPress={() => { tapHaptic(); startRec(); }} disabled={sending} hitSlop={6}>
                <Ionicons name="mic-outline" size={22} color={C.accent} />
              </TouchableOpacity>
              <TextInput
                style={s.input} value={text} onChangeText={setText}
                placeholder={t('chat.messagePlaceholder')} placeholderTextColor={C.subtle} multiline
              />
              <TouchableOpacity style={[s.sendBtn, (!text.trim() || sending) && { opacity: 0.4 }]} onPress={sendText} disabled={!text.trim() || sending}
                accessibilityRole="button" accessibilityLabel={t('chat.send')} testID="chat-send">
                {sending ? <ActivityIndicator color={C.accentText} size="small" /> : <Ionicons name="arrow-up" size={20} color={C.accentText} />}
              </TouchableOpacity>
            </>
          )}
        </View>
        )}
      </KeyboardAvoidingView>
      {viewer ? (
        <ChatImageViewer key={viewer.message.id} visible images={[{ key: viewer.message.id, url: viewer.url }]}
          title={viewer.message.sender_id === meId ? tc('gcYou') : otherName}
          subtitle={fmtTime(viewer.message.created_at)}
          onClose={() => setViewer(null)}
          onReport={viewer.message.sender_id !== meId && counterpartId ? () => {
            const m = viewer.message; setViewer(null);
            router.push({ pathname: '/community/report', params: {
              userId: counterpartId, name: name ?? '', messageId: m.id,
              excerpt: messageExcerpt(m.message_type, m.content, labels) } } as never);
          } : undefined}
          labels={{
            close: tc('gcImageClose'), share: tc('gcImageShare'), report: tc('gcImageReport'),
            shareFailed: tc('gcImageShareFailed'), loadFailed: tc('gcImageLoadFailed'),
            position: (n, total) => tc('gcImagePosition', { n, total }),
          }} />
      ) : null}
    </SafeAreaView>
  );
}

function Bubble({ m, mine, selected, onLongPress, onOpenImage }: {
  m: ChatMessage; mine: boolean; selected?: boolean; onLongPress?: () => void; onOpenImage?: (url: string) => void;
}) {
  const url = m.content ?? '';
  return (
    <Pressable style={[s.bubbleWrap, mine ? s.wrapMine : s.wrapOther]} onLongPress={onLongPress} delayLongPress={350}
      disabled={!onLongPress} accessibilityActions={onLongPress ? [{ name: 'longpress' }] : undefined}
      onAccessibilityAction={onLongPress ? () => onLongPress() : undefined}>
      <View style={[s.bubble, mine ? s.bubbleMine : s.bubbleOther, selected && s.bubbleSelected]}>
        {m.message_type === 'text'  && <Text style={[s.bubbleTxt, mine && { color: C.accentText }]}>{m.content}</Text>}
        {m.message_type === 'voice' && <AudioBubble url={url} mine={mine} />}
        {m.message_type === 'image' && <ImageBubble url={url} onOpen={onOpenImage} />}
        {m.message_type === 'video' && <VideoBubble url={url} />}
        <Text style={[s.bubbleTime, mine ? { color: 'rgba(6,6,6,0.5)' } : { color: C.subtle }]}>{fmtTime(m.created_at)}</Text>
      </View>
    </Pressable>
  );
}

function AudioBubble({ url, mine }: { url: string; mine: boolean }) {
  const { t } = useT();
  const player = useAudioPlayer(null);
  const [playing, setPlaying] = useState(false);
  const [busy, setBusy] = useState(false);
  const localRef = useRef<string | null>(null);

  const toggle = async () => {
    try {
      if (playing) { player.pause(); setPlaying(false); return; }
      setBusy(true);
      await setAppAudioModeAsync({ playsInSilentMode: true, allowsRecording: false });
      if (!localRef.current) {
        const remote = await signMediaUrl(url);
        const local  = FileSystem.cacheDirectory + `chat_audio_${Date.now()}.mp4`;
        const res    = await FileSystem.downloadAsync(remote, local);
        if (res.status !== 200) throw new Error('download');
        localRef.current = res.uri;
        player.replace({ uri: res.uri });
      }
      player.play();
      setPlaying(true);
    } catch { Alert.alert(t('share.notReadyTitle'), t('media.playbackFailed')); }
    finally { setBusy(false); }
  };

  return (
    <TouchableOpacity style={s.audioRow} onPress={toggle} activeOpacity={0.8}>
      <View style={[s.audioBtn, mine && { backgroundColor: 'rgba(6,6,6,0.15)' }]}>
        {busy ? <ActivityIndicator size="small" color={mine ? C.accentText : C.accent} />
          : <Ionicons name={playing ? 'pause' : 'play'} size={16} color={mine ? C.accentText : C.accent} />}
      </View>
      <Ionicons name="mic" size={15} color={mine ? C.accentText : C.muted} />
      <Text style={[s.audioTxt, mine && { color: C.accentText }]}>{t('comments.voiceMessage')}</Text>
    </TouchableOpacity>
  );
}

function ImageBubble({ url, onOpen }: { url: string; onOpen?: (signedUrl: string) => void }) {
  const tc = useCommunityT();
  const [uri, setUri] = useState<string | null>(null);
  useEffect(() => { let on = true; signMediaUrl(url).then(u => { if (on) setUri(u); }); return () => { on = false; }; }, [url]);
  if (!uri) return <View style={s.imageLoading}><ActivityIndicator color={C.accent} /></View>;
  // Antippen öffnet das Bild gross (mit Speichern/Teilen).
  return (
    <TouchableOpacity onPress={() => onOpen?.(uri)} disabled={!onOpen} activeOpacity={0.85}
      accessibilityRole="imagebutton" accessibilityLabel={tc('gcImageOpen')} testID="chat-image-open">
      <Image source={{ uri }} style={s.image} resizeMode="cover" />
    </TouchableOpacity>
  );
}

function VideoBubble({ url }: { url: string }) {
  const player = useVideoPlayer(null, p => { p.loop = false; });
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let on = true;
    signMediaUrl(url).then(u => { if (on) { player.replace({ uri: u }); setReady(true); } });
    return () => { on = false; };
  }, [url, player]);
  if (!ready) return <View style={s.videoLoading}><ActivityIndicator color={C.accent} /></View>;
  return <VideoView player={player} style={s.video} nativeControls contentFit="cover" />;
}

const s = StyleSheet.create({
  safe:    { flex: 1, backgroundColor: C.bg },
  header:  { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingTop: 8, paddingBottom: 12, borderBottomWidth: 1, borderBottomColor: C.border },
  back:    { width: 38, height: 38, borderRadius: 12, backgroundColor: C.cardAlt, borderWidth: 1, borderColor: C.border, alignItems: 'center', justifyContent: 'center' },
  headerName: { flex: 1, fontSize: 18, color: C.white, fontWeight: '800' },

  thread:  { paddingHorizontal: 16, paddingTop: 16, paddingBottom: 12, gap: 8 },
  emptyTxt:{ fontSize: 13, color: C.subtle, textAlign: 'center', marginTop: 40 },

  bubbleWrap: { maxWidth: '82%' },
  wrapMine:   { alignSelf: 'flex-end' },
  wrapOther:  { alignSelf: 'flex-start' },
  bubble:     { borderRadius: 18, paddingHorizontal: 14, paddingVertical: 10 },
  bubbleMine: { backgroundColor: C.accent, borderBottomRightRadius: 6 },
  bubbleOther:{ backgroundColor: C.card, borderWidth: 1, borderColor: C.border, borderBottomLeftRadius: 6 },
  bubbleSelected: { borderColor: C.accent, borderWidth: 2 },
  blockedBar: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, paddingVertical: 14, borderTopWidth: 1, borderTopColor: C.border, backgroundColor: C.bg },
  blockedTxt: { flex: 1, fontSize: 13, color: C.muted, lineHeight: 18 },
  bubbleTxt:  { fontSize: 15, color: C.white, lineHeight: 21 },
  bubbleTime: { fontSize: 10, marginTop: 4, alignSelf: 'flex-end' },

  audioRow:  { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 2 },
  audioBtn:  { width: 32, height: 32, borderRadius: 16, backgroundColor: C.accentDim, alignItems: 'center', justifyContent: 'center' },
  audioTxt:  { fontSize: 14, color: C.white, fontWeight: '600' },

  image:        { width: 220, height: 220, borderRadius: 12, backgroundColor: '#000' },
  imageLoading: { width: 220, height: 220, borderRadius: 12, backgroundColor: C.cardAlt, alignItems: 'center', justifyContent: 'center' },
  video:        { width: 220, height: 150, borderRadius: 12, backgroundColor: '#000' },
  videoLoading: { width: 220, height: 150, borderRadius: 12, backgroundColor: C.cardAlt, alignItems: 'center', justifyContent: 'center' },

  inputBar: { flexDirection: 'row', alignItems: 'flex-end', gap: 6, paddingHorizontal: 12, paddingVertical: 10, borderTopWidth: 1, borderTopColor: C.border, backgroundColor: C.bg },
  iconBtn:  { width: 38, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  input:    { flex: 1, maxHeight: 120, backgroundColor: C.input, borderRadius: 20, borderWidth: 1, borderColor: C.border, paddingHorizontal: 14, paddingTop: 10, paddingBottom: 10, color: C.white, fontSize: 15 },
  sendBtn:  { width: 40, height: 40, borderRadius: 20, backgroundColor: C.accent, alignItems: 'center', justifyContent: 'center' },

  recRow:   { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 4 },
  recDot:   { width: 10, height: 10, borderRadius: 5, backgroundColor: C.danger },
  recTxt:   { flex: 1, fontSize: 14, color: C.white, fontWeight: '600' },
  recStop:  { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: C.accent, borderRadius: 18, paddingHorizontal: 16, paddingVertical: 9 },
  recStopTxt: { fontSize: 14, color: C.accentText, fontWeight: '800' },
});
