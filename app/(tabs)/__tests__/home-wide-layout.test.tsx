import React from 'react';
import renderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import HomeScreen from '../home';

jest.mock('@/features/partners/components/PartnerHomeCard', () => ({ PartnerHomeCard: 'PartnerHomeCard' }));
jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn() }), useFocusEffect: jest.fn() }));
jest.mock('@expo/vector-icons', () => ({ Ionicons: 'Icon' }));
jest.mock('expo-image', () => ({ Image: 'Image' }));
jest.mock('expo-linear-gradient', () => ({ LinearGradient: 'Gradient' }));
jest.mock('react-native-safe-area-context', () => ({ SafeAreaView: 'SafeArea', useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }) }));
// useTabContentBottomInset liest das laufende Training; ohne Mock lädt der Store Supabase.
jest.mock('@/stores/activeTraining', () => ({ useActiveTraining: () => ({ unitId: null }) }));
jest.mock('@/i18n', () => ({ useT: () => ({ t: (key: string) => key }) }));
jest.mock('@/hooks/useSession', () => ({ useSession: () => ({ user: { id: 'owner' } }) }));
jest.mock('@/hooks/useProfile', () => ({ useProfile: () => ({ profile: { id: 'owner', full_name: 'Example' }, loading: false }) }));
jest.mock('@/hooks/useDogs', () => ({ useDogs: () => ({ dogs: [{ id: 'dog' }], loading: false, refresh: jest.fn() }) }));
jest.mock('@/hooks/useTrainingFeed', () => ({ useTrainingFeed: () => ({ feed: [], loading: false, refresh: jest.fn() }) }));
jest.mock('@/hooks/useFeedDelete', () => ({ useFeedDelete: () => ({ onDelete: jest.fn(), toast: null }) }));
jest.mock('@/stores/homeScreenConfig', () => ({ useHomeScreenConfig: () => ({}), visibleWidgets: () => ['club', 'trainings', 'connect'], backpackWidgetDogIds: () => [] }));
jest.mock('@/stores/liveBarScroll', () => ({ reportScroll: jest.fn() }));
jest.mock('@/components/home/HomeDayGreeting', () => ({ HomeDayGreeting: 'HomeDayGreeting' }));
jest.mock('@/components/dogs/DogCard', () => ({ DogCard: 'DogCard' }));
jest.mock('@/components/dogs/ActiveDogSwitcher', () => ({ ActiveDogSwitcher: 'ActiveDogSwitcher' }));
jest.mock('@/components/ui/AnimatedPressable', () => ({ AnimatedPressable: 'AnimatedPressable' }));
jest.mock('@/components/training/UnitListCard', () => ({ UnitListCard: 'UnitListCard' }));
jest.mock('@/components/training/SwipeableTrainingItem', () => ({ SwipeableTrainingItem: 'SwipeableTrainingItem' }));
jest.mock('@/components/subscription/ActiveTrialGate', () => ({ ActiveTrialGate: 'ActiveTrialGate' }));
jest.mock('@/components/home/QuickActionsWidget', () => ({ QuickActionsWidget: 'QuickActionsWidget' }));
jest.mock('@/components/home/DogBackpackWidget', () => ({ DogBackpackWidget: 'DogBackpackWidget' }));
jest.mock('@/components/help/HelpButton', () => ({ HelpButton: 'HelpButton' }));
jest.mock('@/components/calendar/HomeTimelineCard', () => ({ HomeTimelineCard: 'HomeTimelineCard' }));
jest.mock('@/features/ai/components/AiCoachCard', () => ({ AiCoachCard: 'AiCoachCard' }));
jest.mock('@/components/dogs/HomeHeatCard', () => ({ HomeHeatCard: 'HomeHeatCard' }));
jest.mock('@/components/dogs/CaringDogsCard', () => ({ CaringDogsCard: 'CaringDogsCard' }));
jest.mock('@/components/home/HomeDueCard', () => ({ HomeDueCard: 'HomeDueCard' }));
jest.mock('@/features/home/useHomeDue', () => ({ useHomeDue: () => ({ items: [], soonCount: 0, loading: false, failed: false, refetch: jest.fn() }) }));
jest.mock('@/stores/dogLifestyle', () => ({ useDogLifestyle: () => ({ lifestyle: null, hydrated: true }) }));
jest.mock('@/features/sync/components/OfflineBanner', () => ({ OfflineBanner: 'OfflineBanner' }));
jest.mock('@/features/subscription/components/YearlyOfferCard', () => ({ YearlyOfferCard: 'YearlyOfferCard' }));
jest.mock('@/components/ui/Glass', () => ({ Glass: 'Glass', isGlass: false }));
jest.mock('@/features/anyvo-connect/useConnectOverview', () => ({ useConnectOverview: () => ({ overview: null, failed: false, loading: false, reload: jest.fn() }) }));
jest.mock('@/features/anyvo-connect/ConnectHeaderButton', () => ({ ConnectHeaderButton: 'ConnectHeaderButton' }));
jest.mock('@/features/club-hub/ClubHomeWidget', () => ({ ClubHomeWidget: 'ClubHomeWidget' }));
jest.mock('@/features/anyvo-connect/ConnectHomeWidget', () => ({ ConnectHomeWidget: 'ConnectHomeWidget' }));
jest.mock('@/features/trainings/TrainingsHomeWidget', () => ({ TrainingsHomeWidget: 'TrainingsHomeWidget' }));
jest.mock('@/features/gassi/GassiHomeCard', () => ({ GassiHomeCard: 'GassiHomeCard' }));
jest.mock('@/features/gassi/useGassiWeek', () => ({ useGassiWeek: () => ({ walks: [], goals: {}, loaded: true, at: 0, refresh: jest.fn() }) }));

let mockWide = false;
jest.mock('@/hooks/useWideLayout', () => ({
  ...jest.requireActual('@/hooks/useWideLayout'),
  useWideLayout: () => ({ wide: mockWide, width: mockWide ? 884 : 393, height: 800 }),
}));

let tree: ReactTestRenderer;
afterEach(() => { act(() => tree?.unmount()); });

type Node = { type: string; children: (Node | string)[] | null };
const kids = (n: Node): Node[] => (n.children ?? []).filter((v): v is Node => typeof v !== 'string');
const all = (n: Node): Node[] => [n, ...kids(n).flatMap(all)];
const parentOf = (root: Node, type: string) => all(root).find(n => kids(n).some(c => c.type === type))!;
// Jedes Widget steckt seit dem Bearbeiten-Modus (12.12.2026) in einer Hülle für
// das lange Drücken: die Spalte ist darum die Hülle der Hülle.
const columnOf = (root: Node, type: string) => {
  const wrapper = parentOf(root, type);
  return all(root).find(n => kids(n).includes(wrapper))!;
};
const widgetTypes = (col: Node) => kids(col).map(w => (w.type === 'View' ? kids(w)[0]?.type : w.type));

it('Handy: Widgets in einer Spalte wie bisher', () => {
  mockWide = false;
  act(() => { tree = renderer.create(<HomeScreen />); });
  const root = tree.toJSON() as Node;
  const p = columnOf(root, 'ClubHomeWidget');
  expect(widgetTypes(p)).toEqual(expect.arrayContaining(['ClubHomeWidget', 'TrainingsHomeWidget', 'ConnectHomeWidget']));
});

it('Breiter Bildschirm: zwei Spalten, Reihenfolge bleibt', () => {
  mockWide = true;
  act(() => { tree = renderer.create(<HomeScreen />); });
  const root = tree.toJSON() as Node;
  const left = columnOf(root, 'ClubHomeWidget');
  const right = columnOf(root, 'ConnectHomeWidget');
  expect(left).not.toBe(right);
  expect(widgetTypes(left)).toEqual(['ClubHomeWidget', 'TrainingsHomeWidget']);
  expect(widgetTypes(right)).toEqual(['ConnectHomeWidget']);
});
