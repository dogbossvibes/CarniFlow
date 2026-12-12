import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { Alert, Text } from 'react-native';
import { AnyvoButton } from '@/components/ui/AnyvoButton';

const mockLaunch = jest.fn();
const mockUpload = jest.fn();
const mockSendImages = jest.fn();
const mockSettings = jest.fn();
const mockSign = jest.fn();
const mockList = jest.fn();

jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual('react');
  return { useRouter: () => ({ back: jest.fn(), push: jest.fn() }), useFocusEffect: (fn: () => void | (() => void)) => useEffect(fn, [fn]) };
});
jest.mock('react-native-safe-area-context', () => {
  const { View } = jest.requireActual('react-native');
  return {
    SafeAreaView: ({ children, testID }: { children?: React.ReactNode; testID?: string }) => <View testID={testID}>{children}</View>,
    useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
  };
});
jest.mock('@expo/vector-icons', () => ({ Ionicons: () => null }));
jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn() }));
jest.mock('expo-sharing', () => ({ shareAsync: jest.fn(), isAvailableAsync: async () => true }));
jest.mock('expo-file-system/legacy', () => ({ downloadAsync: jest.fn(), cacheDirectory: 'file:///cache/' }));
jest.mock('expo-image-picker', () => ({ launchImageLibraryAsync: (...a: unknown[]) => mockLaunch(...a) }));
jest.mock('@/i18n', () => ({ useT: () => ({ t: (k: string) => k }) }));
jest.mock('@/i18n/format', () => ({ formatDate: () => 'Fr', formatTime: () => '08:00' }));
jest.mock('@/features/community/i18n', () => ({ useCommunityT: () => (k: string, p?: Record<string, unknown>) => (p ? `${k} ${JSON.stringify(p)}` : k) }));
jest.mock('@/features/trainer-hub/i18n', () => ({ useTrainerHubT: () => (k: string) => k }));
jest.mock('@/features/trainer-hub/i18nStage3', () => ({ useTrainerHub3T: () => (k: string) => k }));
jest.mock('@/hooks/useCapabilities', () => ({ useCapabilities: () => ({ isTrainerModule: false }) }));
jest.mock('@/features/subscription/clubPlan', () => ({ getGroupClub: async () => null }));
jest.mock('@/features/community/ProfileAvatar', () => ({ ProfileAvatar: () => null }));
jest.mock('@/features/community/useProfilePhotos', () => ({ useProfilePhotos: () => new Map() }));
jest.mock('@/features/community/PollCard', () => ({ PollCard: () => null }));
jest.mock('@/lib/haptics', () => ({ haptic: { light: jest.fn(), error: jest.fn(), success: jest.fn() } }));
jest.mock('@/components/ui/AnyvoActionMenu', () => ({ AnyvoActionMenu: () => null }));
jest.mock('@/services/groupChatService', () => ({
  listGroupChat: (...a: unknown[]) => mockList(...a), markGroupChatRead: jest.fn(), groupChatNotifySetting: async () => true,
  sendGroupChat: jest.fn(), closeGroupPoll: jest.fn(), hideGroupChatMessage: jest.fn(), unpinGroupChatMessage: jest.fn(),
  voteGroupPoll: jest.fn(), withdrawGroupChatMessage: jest.fn(),
}));
jest.mock('@/features/community/groupChatImages', () => ({
  groupChatImageSettings: (...a: unknown[]) => mockSettings(...a),
  uploadGroupChatImages: (...a: unknown[]) => mockUpload(...a),
  sendGroupChatImages: (...a: unknown[]) => mockSendImages(...a),
  signGroupChatImages: (...a: unknown[]) => mockSign(...a),
}));

import { GroupChatScreen } from '@/features/community/GroupChatScreen';

const G = '11111111-1111-4111-8111-111111111111';
const U = '22222222-2222-4222-8222-222222222222';
const PATH = `${G}/${U}/33333333-3333-4333-8333-333333333333.jpg`;
const imageMessage = {
  id: 'm1', senderId: U, senderName: 'Max', senderIsLeader: false, senderDeleted: false, mine: true, body: 'Erste Fährte',
  state: 'visible', createdAt: '2026-12-12T08:00:00Z', kind: 'text', poll: null, title: null, pinnedUntil: null,
  images: [{ path: PATH, w: 1600, h: 1200 }], hasImages: true,
};

let tree: ReactTestRenderer;
const flush = async () => { for (let i = 0; i < 8; i++) await act(async () => { await Promise.resolve(); }); };
const byId = (id: string) => tree.root.findAll(n => n.props.testID === id && typeof n.props.onPress === 'function');
const press = async (id: string) => { await act(async () => { await byId(id)[0].props.onPress(); }); await flush(); };
const has = (id: string) => tree.root.findAll(n => n.props.testID === id).length > 0;
const texts = () => tree.root.findAllByType(Text).map(n => [n.props.children].flat().join(''));
const sendButton = () => tree.root.findAllByType(AnyvoButton).find(b => b.props.label === 'gcImageSend')!;

async function open() {
  await act(async () => { tree = TestRenderer.create(<GroupChatScreen groupId={G} groupTitle="Fährtengruppe" />); });
  await flush();
}

beforeEach(() => {
  jest.clearAllMocks();
  mockSendImages.mockReset();
  jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  mockList.mockResolvedValue({ page: { role: 'member', canWrite: true, canAnnounce: false, pinned: [], messages: [] }, error: null });
  mockSettings.mockResolvedValue({ enabled: true, canChange: false });
  mockSign.mockResolvedValue(new Map());
  mockLaunch.mockResolvedValue({ canceled: false, assets: [{ uri: 'file:///a.jpg', width: 4032, height: 3024 }, { uri: 'file:///b.jpg', width: 3024, height: 4032 }] });
  mockUpload.mockImplementation(async (_g: string, imgs: { uri: string }[]) => imgs.map((_, i) => ({ path: PATH.replace('33333333-', `3333333${i}-`), w: 1600, h: 1200 })));
});

afterEach(() => { act(() => { tree?.unmount(); }); });

describe('Gruppenchat: Bilder senden', () => {
  it('Bilder wählen → Vorschau mit Bildtext → senden → erscheint im Chat', async () => {
    mockSendImages.mockResolvedValue({ message: imageMessage, error: null });
    await open();
    await press('group-chat-pick-image');
    expect(mockLaunch).toHaveBeenCalledWith(expect.objectContaining({ allowsMultipleSelection: true, selectionLimit: 4 }));
    expect(has('group-chat-image-composer')).toBe(true);
    await act(async () => { tree.root.find(n => n.props.testID === 'composer-caption' && n.props.onChangeText).props.onChangeText('  Erste Fährte '); });
    await act(async () => { await sendButton().props.onPress(); });
    await flush();
    expect(mockUpload).toHaveBeenCalledWith(G, [expect.objectContaining({ uri: 'file:///a.jpg' }), expect.objectContaining({ uri: 'file:///b.jpg' })], expect.any(Function));
    expect(mockSendImages).toHaveBeenCalledWith(G, 'Erste Fährte', expect.any(Array));
    expect(has('group-chat-image-composer')).toBe(false);
    expect(texts()).toContain('Erste Fährte');
    expect(mockSign).toHaveBeenCalledWith([PATH]);
  });

  it('Senden scheitert → Entwurf bleibt, zweiter Versuch lädt nicht nochmals hoch', async () => {
    mockSendImages.mockResolvedValueOnce({ message: null, error: 'failed' }).mockResolvedValueOnce({ message: imageMessage, error: null });
    await open();
    await press('group-chat-pick-image');
    await act(async () => { await sendButton().props.onPress(); });
    await flush();
    expect(texts()).toContain('gcImageSendFailed');
    expect(has('group-chat-image-composer')).toBe(true);
    await act(async () => { await sendButton().props.onPress(); });
    await flush();
    expect(mockUpload).toHaveBeenCalledTimes(2);
    expect(mockUpload.mock.calls[1][1]).toEqual([]);
    expect(mockSendImages).toHaveBeenCalledTimes(2);
    expect(mockSendImages.mock.calls[1][2]).toEqual(mockSendImages.mock.calls[0][2]);
  });

  it('Leitung hat Bilder ausgeschaltet → Meldung und kein Bild-Knopf mehr', async () => {
    mockSendImages.mockResolvedValue({ message: null, error: 'images_off' });
    await open();
    await press('group-chat-pick-image');
    await act(async () => { await sendButton().props.onPress(); });
    await flush();
    expect(texts()).toContain('gcImagesOff');
    expect(byId('group-chat-pick-image')).toHaveLength(0);
  });

  it('ohne Bilder-Funktion auf dem Server (null) kein Bild-Knopf', async () => {
    mockSettings.mockResolvedValue(null);
    await open();
    expect(byId('group-chat-pick-image')).toHaveLength(0);
  });

  it('Abbrechen in der Fotoauswahl öffnet keine Vorschau', async () => {
    mockLaunch.mockResolvedValue({ canceled: true, assets: null });
    await open();
    await press('group-chat-pick-image');
    expect(has('group-chat-image-composer')).toBe(false);
  });

  it('Bild im Chat antippen öffnet die Vollansicht', async () => {
    mockList.mockResolvedValue({ page: { role: 'member', canWrite: true, canAnnounce: false, pinned: [], messages: [{ ...imageMessage, mine: false }] }, error: null });
    mockSign.mockResolvedValue(new Map([[PATH, 'https://signed/1']]));
    await open();
    await press('group-chat-image-0');
    expect(has('chat-image-viewer')).toBe(true);
  });
});
