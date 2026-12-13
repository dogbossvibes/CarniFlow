// Bedientests für app/onboarding.tsx (Einführung beim ersten Start).
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { Text, TextInput } from 'react-native';
import OnboardingScreen from '@/app/onboarding';

const mockAddDog = jest.fn();
const mockReplace = jest.fn();
const mockPush = jest.fn();
const mockComplete = jest.fn();
const mockMarkHelpSeen = jest.fn();
const mockRegisterForPush = jest.fn();
const mockProfileUpdate = jest.fn();

jest.mock('expo-router', () => ({
  useRouter: () => ({ replace: (...a: unknown[]) => mockReplace(...a), push: (...a: unknown[]) => mockPush(...a) }),
  Redirect: () => null,
}));
jest.mock('expo-image', () => ({ Image: 'Image' }));
jest.mock('@expo/vector-icons', () => ({ Ionicons: 'Ionicons' }));
jest.mock('expo-linear-gradient', () => ({ LinearGradient: 'LinearGradient' }));
jest.mock('react-native-safe-area-context', () => {
  const { View } = jest.requireActual('react-native');
  return {
    SafeAreaView: ({ children }: { children?: React.ReactNode }) => <View>{children}</View>,
    useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
  };
});
jest.mock('@/hooks/useSession', () => ({ useSession: () => ({ session: { user: { id: 'owner-1' } }, loading: false }) }));
jest.mock('@/services/dogs', () => ({ addDog: (...a: unknown[]) => mockAddDog(...a) }));
jest.mock('@/lib/haptics', () => ({ haptic: { light: jest.fn(), success: jest.fn(), error: jest.fn(), warning: jest.fn() } }));
jest.mock('@/lib/push', () => ({ registerForPush: (...a: unknown[]) => mockRegisterForPush(...a) }));
jest.mock('@/lib/queryClient', () => ({ queryClient: { invalidateQueries: jest.fn() } }));
jest.mock('@/lib/supabase', () => ({
  supabase: { from: () => ({ update: (v: unknown) => { mockProfileUpdate(v); return { eq: () => Promise.resolve({ error: null }) }; } }) },
}));
jest.mock('@/i18n', () => ({ useT: () => ({ t: (key: string) => key, locale: 'de' }) }));
jest.mock('@/components/ui/DateField', () => ({ DateField: () => null }));
jest.mock('@/stores/helpSeen', () => ({ useHelpSeen: () => [], markHelpSeen: (...a: unknown[]) => mockMarkHelpSeen(...a) }));
jest.mock('@/stores/onboarding', () => ({ completeOnboarding: (...a: unknown[]) => mockComplete(...a) }));
const mockSetLifestyle = jest.fn();
const mockSetHomeConfig = jest.fn();
jest.mock('@/stores/dogLifestyle', () => ({
  ...jest.requireActual('@/stores/dogLifestyle'),
  setDogLifestyle: (...a: unknown[]) => mockSetLifestyle(...a),
}));
jest.mock('@/stores/homeScreenConfig', () => ({
  // Erste Startseite: der Test prüft, was aus dem Standard gemacht würde.
  setInitialHomeScreenConfig: (uid: string, make: (b: unknown) => unknown) =>
    mockSetHomeConfig(uid, make({ widgetOrder: ['week', 'dogs'], hiddenWidgets: ['connect', 'due'] })),
}));

type Node = { props: { onPress?: () => void | Promise<void>; children?: unknown }; findAllByType: (t: unknown) => Node[] };

function render(): ReactTestRenderer {
  let node!: ReactTestRenderer;
  act(() => { node = TestRenderer.create(<OnboardingScreen />); });
  return node;
}
// Immer frisch abfragen (keine Referenz über einen State-Wechsel hinweg halten).
function pressable(node: ReactTestRenderer, label: string) {
  const hits = (node.root as unknown as { findAll: (p: (c: Node) => boolean) => Node[] })
    .findAll((c) => typeof c.props.onPress === 'function' && c.findAllByType(Text).some((t) => t.props.children === label));
  return hits[hits.length - 1];
}
async function press(node: ReactTestRenderer, label: string) {
  await act(async () => { await pressable(node, label).props.onPress!(); });
}
function all(node: ReactTestRenderer, type: unknown) {
  return (node.root as unknown as Node).findAllByType(type);
}
function hasText(node: ReactTestRenderer, label: string) {
  return all(node, Text).some((t) => t.props.children === label);
}
function typeName(node: ReactTestRenderer, value: string) {
  const field = all(node, TextInput)[0] as unknown as { props: { onChangeText: (v: string) => void } };
  act(() => { field.props.onChangeText(value); });
}

beforeEach(() => {
  jest.clearAllMocks();
  jest.useFakeTimers();
  mockAddDog.mockResolvedValue({ data: { id: 'dog-1' }, error: null });
});
afterEach(() => { jest.useRealTimers(); });

describe('Einführung beim ersten Start', () => {
  it('„Später einrichten" beendet sofort, ohne etwas anzulegen oder nach Mitteilungen zu fragen', async () => {
    const node = render();
    await press(node, 'onboarding.later');
    expect(mockAddDog).not.toHaveBeenCalled();
    expect(mockProfileUpdate).not.toHaveBeenCalled();
    expect(mockRegisterForPush).not.toHaveBeenCalled();
    expect(mockComplete).toHaveBeenCalledWith({ pushDeclined: true });
    expect(mockMarkHelpSeen).toHaveBeenCalledWith('home');
    expect(mockReplace).toHaveBeenCalledWith('/(tabs)/home');
  });

  it('ohne Namen wird kein Hund angelegt; Überspringen führt weiter', async () => {
    const node = render();
    await press(node, 'onboarding.start');
    expect(hasText(node, 'onboarding.dogTitle')).toBe(true);
    await press(node, 'common.next');
    expect(mockAddDog).not.toHaveBeenCalled();
    expect(hasText(node, 'dog.nameRequired')).toBe(true);
    await press(node, 'onboarding.skip');
    expect(hasText(node, 'lifestyle.title')).toBe(true);
    await press(node, 'onboarding.skip');
    expect(hasText(node, 'onboarding.spartenTitle')).toBe(true);
    expect(mockSetLifestyle).not.toHaveBeenCalled();
  });

  it('legt genau einen Hund an, speichert Sparten und startet den gewählten ersten Schritt', async () => {
    const node = render();
    await press(node, 'onboarding.start');
    typeName(node, '  Yam ');
    await press(node, 'common.next');
    expect(mockAddDog).toHaveBeenCalledTimes(1);
    expect(mockAddDog.mock.calls[0][0]).toBe('owner-1');
    expect(mockAddDog.mock.calls[0][1]).toMatchObject({ name: 'Yam', breed: 'Mischling', photo_url: null, is_favorite: false });

    expect(hasText(node, 'lifestyle.titleDog')).toBe(true);
    await press(node, 'lifestyle.sport');
    await press(node, 'common.next');
    expect(mockSetLifestyle).toHaveBeenCalledWith('owner-1', 'sport');
    // Hundesport ändert die Startseite nicht.
    expect(mockSetHomeConfig).not.toHaveBeenCalled();

    await press(node, 'Mantrailing');
    await press(node, 'common.next');
    expect(mockProfileUpdate).toHaveBeenCalledTimes(1);
    expect((mockProfileUpdate.mock.calls[0][0] as { aktive_sparten: string[] }).aktive_sparten).toContain('Mantrailing');

    expect(hasText(node, 'onboarding.readyTitleDog')).toBe(true);
    await press(node, 'onboarding.pushAllow');
    expect(mockRegisterForPush).toHaveBeenCalledWith('owner-1');
    await press(node, 'onboarding.optTrack');
    expect(mockComplete).toHaveBeenCalledWith({ pushDeclined: false });
    expect(mockReplace).toHaveBeenCalledWith('/(tabs)/home');
    act(() => { jest.runAllTimers(); });
    expect(mockPush).toHaveBeenCalledWith('/track');
  });

  it('Speicherfehler bleibt sichtbar, hängt nicht und lässt sich überspringen', async () => {
    mockAddDog.mockRejectedValueOnce(new Error('offline'));
    const node = render();
    await press(node, 'onboarding.start');
    typeName(node, 'Yam');
    await press(node, 'common.next');
    expect(hasText(node, 'dog.saveError')).toBe(true);
    expect(hasText(node, 'onboarding.dogTitle')).toBe(true);
    await press(node, 'onboarding.skip');
    expect(hasText(node, 'lifestyle.title')).toBe(true);
  });

  it('«Alltag mit Hund»: keine Sparten-Frage, Trainings-Widgets ausgeblendet, erster Schritt Gesundheit', async () => {
    const node = render();
    await press(node, 'onboarding.start');
    typeName(node, 'Malu');
    await press(node, 'common.next');
    await press(node, 'lifestyle.alltag');
    await press(node, 'common.next');
    expect(mockSetLifestyle).toHaveBeenCalledWith('owner-1', 'alltag');
    // Nur die erste Startseite: Trainings-Widgets aus, «Als Nächstes» an (nichts gelöscht).
    expect(mockSetHomeConfig.mock.calls[0][0]).toBe('owner-1');
    const cfg = mockSetHomeConfig.mock.calls[0][1] as { widgetOrder: string[]; hiddenWidgets: string[] };
    expect(cfg.widgetOrder).toEqual(['week', 'dogs']);
    expect(cfg.hiddenWidgets).toEqual(expect.arrayContaining(['connect', 'week', 'track_weather', 'smart_analysis', 'quick_actions', 'recent_sessions', 'badges']));
    expect(cfg.hiddenWidgets).not.toContain('dogs');
    expect(cfg.hiddenWidgets).not.toContain('due');
    // Sparten übersprungen, direkt zum letzten Schritt.
    expect(hasText(node, 'onboarding.spartenTitle')).toBe(false);
    expect(mockProfileUpdate).not.toHaveBeenCalled();
    expect(hasText(node, 'onboarding.optTrack')).toBe(false);
    // Gassi-Modus als erster Schritt ist dabei.
    expect(hasText(node, 'onboarding.optWalk')).toBe(true);
    await press(node, 'onboarding.optVaccination');
    act(() => { jest.runAllTimers(); });
    expect(mockPush).toHaveBeenCalledWith('/dog-health-record/dog-1');
  });

  it('«Alltag» ohne angelegten Hund bietet «Hund anlegen» an', async () => {
    const node = render();
    await press(node, 'onboarding.start');
    await press(node, 'onboarding.skip');
    await press(node, 'lifestyle.alltag');
    await press(node, 'common.next');
    expect(hasText(node, 'onboarding.optVaccination')).toBe(false);
    await press(node, 'onboarding.optAddDog');
    act(() => { jest.runAllTimers(); });
    expect(mockPush).toHaveBeenCalledWith('/add-dog');
  });

  it('«Weiter» bleibt ohne Wahl gesperrt', async () => {
    const node = render();
    await press(node, 'onboarding.start');
    await press(node, 'onboarding.skip');
    const next = pressable(node, 'common.next') as unknown as { props: { disabled?: boolean; accessibilityState?: { disabled?: boolean } } } | undefined;
    expect(next?.props.disabled ?? next?.props.accessibilityState?.disabled).toBe(true);
  });
});
