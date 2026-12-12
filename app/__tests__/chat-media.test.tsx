import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { Alert, Text, TextInput } from 'react-native';

const mockSend = jest.fn();
const mockUploadImage = jest.fn();
const mockUploadVideo = jest.fn();
const mockLaunch = jest.fn();
const mockPermission = jest.fn();
const mockInfo = jest.fn();
const mockGetMessages = jest.fn(async () => [] as unknown[]);

jest.mock('expo-router', () => ({
  useLocalSearchParams: () => ({ id: 'conn-1', name: 'Mia' }),
  useRouter: () => ({ back: jest.fn(), push: jest.fn() }),
}));
jest.mock('react-native-safe-area-context', () => {
  const { View } = jest.requireActual('react-native');
  return { SafeAreaView: ({ children }: { children?: React.ReactNode }) => <View>{children}</View> };
});
jest.mock('@expo/vector-icons', () => ({ Ionicons: () => null }));
jest.mock('expo-file-system/legacy', () => ({ getInfoAsync: (...a: unknown[]) => mockInfo(...a), cacheDirectory: 'file:///cache/' }));
jest.mock('expo-image-picker', () => ({
  launchImageLibraryAsync: (...a: unknown[]) => mockLaunch(...a),
  requestMediaLibraryPermissionsAsync: (...a: unknown[]) => mockPermission(...a),
  VideoExportPreset: { H264_960x540: 5 },
}));
jest.mock('expo-audio', () => ({
  useAudioRecorder: () => ({}), useAudioPlayer: () => ({}), AudioModule: {}, RecordingPresets: { HIGH_QUALITY: {} },
}));
jest.mock('expo-video', () => ({ useVideoPlayer: () => ({ replace: jest.fn() }), VideoView: () => null }));
jest.mock('@/lib/greetingAudioSafety', () => ({ setAppAudioModeAsync: jest.fn() }));
jest.mock('@/lib/supabase', () => ({
  supabase: { from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { owner_user_id: 'me', connected_user_id: 'other', connection_type: 'trainer' } }) }) }) }) },
}));
jest.mock('@/hooks/useSession', () => ({ useSession: () => ({ session: { user: { id: 'me' } } }) }));
jest.mock('@/hooks/useProfile', () => ({ useProfile: () => ({ profile: { full_name: 'Sandra' } }) }));
jest.mock('@/i18n', () => ({ useT: () => ({ t: (k: string, p?: Record<string, unknown>) => (p ? `${k} ${JSON.stringify(p)}` : k) }) }));
jest.mock('@/features/community/i18n', () => ({ useCommunityT: () => (k: string) => k }));
jest.mock('@/features/community/ProfileAvatar', () => ({ ProfileAvatar: () => null }));
jest.mock('@/features/community/useProfilePhotos', () => ({ useProfilePhoto: () => null }));
jest.mock('@/services/mediaService', () => ({
  uploadAudio: jest.fn(), uploadImage: (...a: unknown[]) => mockUploadImage(...a), uploadVideo: (...a: unknown[]) => mockUploadVideo(...a),
}));
jest.mock('@/lib/mediaUrl', () => ({ signMediaUrl: async (u: string) => u }));
jest.mock('@/services/chatService', () => ({
  getOrCreateChat: async () => 'chat-1', findContactPairChat: async () => null, getMessages: () => mockGetMessages(),
  markRead: jest.fn(), mergeChatMessages: (a: unknown[], b: unknown[]) => [...a, ...b], subscribeChat: () => () => {},
  sendMessage: (...a: unknown[]) => mockSend(...a),
}));
jest.mock('@/services/communityService', () => ({ canSendInChat: async () => true }));
jest.mock('@/services/contactService', () => ({ blockContact: jest.fn() }));
jest.mock('@/lib/haptics', () => ({ tapHaptic: jest.fn(), haptic: { light: jest.fn(), error: jest.fn(), success: jest.fn() } }));
jest.mock('@/components/ui/AnyvoActionMenu', () => ({ AnyvoActionMenu: () => null }));

import ChatThreadScreen from '@/app/chat/[id]';

const msg = (over: object) => ({ id: 'm1', chat_id: 'chat-1', sender_id: 'me', message_type: 'text', content: 'x', created_at: '2026-12-11T10:00:00Z', ...over });

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(Alert, 'alert').mockImplementation(() => {});
});

let tree: ReactTestRenderer;
const flush = async () => { for (let i = 0; i < 6; i++) await act(async () => { await Promise.resolve(); }); };
const texts = () => tree.root.findAllByType(Text).map(n => [n.props.children].flat().join(''));
const input = () => tree.root.findByType(TextInput);
const press = async (testID: string) => { await act(async () => { await tree.root.find(n => n.props.testID === testID && typeof n.props.onPress === 'function').props.onPress(); }); await flush(); };
const type = (value: string) => act(() => { input().props.onChangeText(value); });

async function openChat() {
  await act(async () => { tree = TestRenderer.create(<ChatThreadScreen />); });
  await flush();
  expect(texts()).toContain('chat.noMessagesFirst');
}

describe('1:1-Chat: Text', () => {
  it('Senden scheitert → Text kommt zurück ins Feld, verständliche Meldung', async () => {
    mockSend.mockResolvedValue({ data: null, error: 'TypeError: Network request failed' });
    await openChat();
    type('Treffen um 18 Uhr?');
    await press('chat-send');
    expect(input().props.value).toBe('Treffen um 18 Uhr?');
    expect(Alert.alert).toHaveBeenCalledWith('common.error', 'chat.sendFailedKept');
  });
  it('Senden klappt → Feld leer, Nachricht sichtbar', async () => {
    mockSend.mockResolvedValue({ data: msg({ content: 'Hallo' }), error: null });
    await openChat();
    type('Hallo');
    await press('chat-send');
    expect(texts()).toContain('Hallo');
    expect(input().props.value).toBe('');
  });
});

describe('1:1-Chat: Bild und Video', () => {
  it('Bild: keine Fotos-Berechtigung nötig, wird hochgeladen und gesendet', async () => {
    mockLaunch.mockResolvedValue({ canceled: false, assets: [{ uri: 'file:///a.jpg' }] });
    mockUploadImage.mockResolvedValue({ url: 'https://x/media-images/a.jpg' });
    mockSend.mockResolvedValue({ data: msg({ id: 'm2', message_type: 'image', content: 'https://x/media-images/a.jpg' }), error: null });
    await openChat();
    await press('chat-pick-image');
    expect(mockPermission).not.toHaveBeenCalled();
    expect(mockUploadImage).toHaveBeenCalledWith('file:///a.jpg');
    expect(mockSend).toHaveBeenCalledWith(expect.objectContaining({ type: 'image', content: 'https://x/media-images/a.jpg' }));
  });
  it('Video: iPhone-Video wird als MP4 ausgegeben', async () => {
    mockLaunch.mockResolvedValue({ canceled: true, assets: null });
    await openChat();
    await press('chat-pick-video');
    expect(mockLaunch).toHaveBeenCalledWith(expect.objectContaining({ mediaTypes: ['videos'], videoExportPreset: 5 }));
    expect(mockUploadVideo).not.toHaveBeenCalled();
  });
  it('Video über 50 MB: klare Meldung, kein Upload', async () => {
    mockLaunch.mockResolvedValue({ canceled: false, assets: [{ uri: 'file:///v.mp4', fileSize: 80 * 1024 * 1024 }] });
    await openChat();
    await press('chat-pick-video');
    expect(mockUploadVideo).not.toHaveBeenCalled();
    expect(Alert.alert).toHaveBeenCalledWith('share.notReadyTitle', 'media.videoTooLarge {"mb":50}');
  });
  it('Video ohne Grössenangabe: Grösse vom Dateisystem, kleines Video wird gesendet', async () => {
    mockLaunch.mockResolvedValue({ canceled: false, assets: [{ uri: 'file:///v.mp4' }] });
    mockInfo.mockResolvedValue({ exists: true, size: 5 * 1024 * 1024 });
    mockUploadVideo.mockResolvedValue({ url: 'https://x/media-videos/v.mp4' });
    mockSend.mockResolvedValue({ data: msg({ id: 'm3', message_type: 'video', content: 'https://x/media-videos/v.mp4' }), error: null });
    await openChat();
    await press('chat-pick-video');
    expect(mockInfo).toHaveBeenCalledWith('file:///v.mp4');
    expect(mockUploadVideo).toHaveBeenCalledWith('file:///v.mp4');
    expect(mockSend).toHaveBeenCalledWith(expect.objectContaining({ type: 'video' }));
  });
});

describe('1:1-Chat: Bild gross ansehen', () => {
  it('Bild der anderen Person antippen → Vollansicht mit Teilen und Melden', async () => {
    mockGetMessages.mockResolvedValueOnce([msg({ id: 'img1', sender_id: 'other', message_type: 'image', content: 'https://media/x.jpg' })]);
    await act(async () => { tree = TestRenderer.create(<ChatThreadScreen />); });
    await flush();
    await press('chat-image-open');
    expect(tree.root.findAll(n => n.props.testID === 'chat-image-viewer').length).toBeGreaterThan(0);
    expect(tree.root.findAll(n => n.props.testID === 'chat-image-viewer-share').length).toBeGreaterThan(0);
    expect(tree.root.findAll(n => n.props.testID === 'chat-image-viewer-report').length).toBeGreaterThan(0);
  });

  it('eigenes Bild: Vollansicht ohne Melden', async () => {
    mockGetMessages.mockResolvedValueOnce([msg({ id: 'img2', sender_id: 'me', message_type: 'image', content: 'https://media/y.jpg' })]);
    await act(async () => { tree = TestRenderer.create(<ChatThreadScreen />); });
    await flush();
    await press('chat-image-open');
    expect(tree.root.findAll(n => n.props.testID === 'chat-image-viewer').length).toBeGreaterThan(0);
    expect(tree.root.findAll(n => n.props.testID === 'chat-image-viewer-report')).toHaveLength(0);
  });
});
