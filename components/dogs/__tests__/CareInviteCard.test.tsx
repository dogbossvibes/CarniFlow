import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { Share, Text } from 'react-native';
import { CareInviteCard } from '../CareInviteCard';
import { OwnerMessageButton } from '../OwnerMessageButton';

const mockCreate = jest.fn();
const mockConnection = jest.fn();
const mockPush = jest.fn();
jest.mock('@/i18n', () => ({ useT: () => ({ t: (k: string, p?: Record<string, unknown>) => (p ? `${k}:${JSON.stringify(p)}` : k) }) }));
jest.mock('@/services/contactService', () => ({ createContactCode: (...a: unknown[]) => mockCreate(...a), contactLink: (c: string) => `link:${c}` }));
jest.mock('@/services/sharedHealthDogs', () => ({ loadGrantConnectionId: (...a: unknown[]) => mockConnection(...a) }));
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush }) }));
jest.mock('@expo/vector-icons', () => ({ Ionicons: 'Icon' }));
jest.mock('expo-linear-gradient', () => ({ LinearGradient: 'LinearGradient' }));
jest.mock('@/lib/haptics', () => ({ haptic: { light: jest.fn() } }));

let view: ReactTestRenderer;
const texts = () => view.root.findAllByType(Text).map(n => [n.props.children].flat().join(''));
const byLabel = (label: string) => view.root.findAll(n => n.props.accessibilityLabel === label && typeof n.props.onPress === 'function')[0];
const flush = () => act(async () => { await Promise.resolve(); await Promise.resolve(); });

describe('Betreuung: Einladen im Ablauf und Nachricht an Besitzer:in (11.12.2026)', () => {
  beforeEach(() => { jest.clearAllMocks(); });

  test('Einladungslink nutzt den bestehenden Kontakt-Code und teilt ihn', async () => {
    mockCreate.mockResolvedValue({ code: 'ABC123', expiresAt: '2026-12-20T00:00:00Z' });
    const share = jest.spyOn(Share, 'share').mockResolvedValue({ action: 'sharedAction' } as never);
    act(() => { view = TestRenderer.create(<CareInviteCard />); });
    await act(async () => { byLabel('careHub.inviteButton').props.onPress(); });
    await flush();
    expect(mockCreate).toHaveBeenCalledWith('link');
    expect(share).toHaveBeenCalledWith({ message: 'contacts.shareMessage:{"link":"link:ABC123","code":"ABC123"}' });
  });

  test('Fehler beim Erstellen wird angezeigt, nichts wird geteilt', async () => {
    mockCreate.mockResolvedValue(null);
    const share = jest.spyOn(Share, 'share');
    act(() => { view = TestRenderer.create(<CareInviteCard />); });
    await act(async () => { byLabel('careHub.inviteButton').props.onPress(); });
    await flush();
    expect(texts()).toContain('careHub.inviteFailed');
    expect(share).not.toHaveBeenCalled();
  });

  const dog = { id: 'd1', name: 'Malu', ownerName: 'Sandra', permissions: [], grants: [{ grant_id: 'g1' }] } as never;

  test('öffnet den bestehenden Chat über die Verbindung der eigenen Freigabe', async () => {
    mockConnection.mockResolvedValue('c1');
    act(() => { view = TestRenderer.create(<OwnerMessageButton dog={dog} />); });
    await flush();
    expect(mockConnection).toHaveBeenCalledWith(['g1']);
    act(() => { byLabel('careHub.writeOwner').props.onPress(); });
    expect(mockPush).toHaveBeenCalledWith('/chat/c1?name=Sandra');
  });

  test('ohne gefundene Verbindung kein Knopf', async () => {
    mockConnection.mockResolvedValue(null);
    act(() => { view = TestRenderer.create(<OwnerMessageButton dog={dog} />); });
    await flush();
    expect(view.toJSON()).toBeNull();
  });
});
