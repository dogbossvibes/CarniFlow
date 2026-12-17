import React from 'react';
import renderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { StyleSheet, type StyleProp, type ViewStyle } from 'react-native';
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
jest.mock('@/stores/homeScreenConfig', () => ({ useHomeScreenConfig: () => ({}), visibleWidgets: () => [], backpackWidgetDogIds: () => [] }));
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

let tree: ReactTestRenderer;
afterEach(() => { act(() => tree?.unmount()); });
it('keeps greeting, statistics and slogan in distinct growing flow blocks', () => {
  act(() => { tree = renderer.create(<HomeScreen />); });
  type Node = {
    type: string;
    props: { style?: StyleProp<ViewStyle>; allowFontScaling?: boolean; maxFontSizeMultiplier?: number; numberOfLines?: number };
    children: (Node | string)[] | null;
  };
  const children = (n: Node): Node[] => (n.children ?? []).filter((v): v is Node => typeof v !== 'string');
  const texts = (n: Node): string[] => (n.children ?? []).flatMap(v => typeof v === 'string' ? [v] : texts(v));
  const all = (n: Node): Node[] => [n, ...children(n).flatMap(all)];
  const nodes = all(tree.toJSON() as Node);
  const slogan = nodes.find(n => n.type === 'View' && texts(n).join('|') === 'TRAIN.|ANALYZE.|IMPROVE.')!;
  const stats = nodes.find(n => n.type === 'View' && texts(n).join('|') === '1|home.statDogs|0|home.statUnits|0|home.statStreak')!;
  const hero = nodes.find(n => children(n).includes(slogan) && children(n).includes(stats))!;
  const heroStyle = StyleSheet.flatten(hero.props.style)!;
  expect(heroStyle.height).toBeUndefined();
  expect(heroStyle.maxHeight).toBeUndefined();
  expect(StyleSheet.flatten(slogan.props.style)!.position).not.toBe('absolute');
  expect(StyleSheet.flatten(stats.props.style)!.position).not.toBe('absolute');
  const blocks = children(hero);
  // Slogan steht dezent unter der Statistik, damit nichts über dem Hundebild liegt.
  expect(blocks.findIndex(n => all(n).some(v => v.type === 'HomeDayGreeting'))).toBeLessThan(blocks.indexOf(stats));
  expect(blocks.indexOf(stats)).toBeLessThan(blocks.indexOf(slogan));
  for (const n of [...all(slogan), ...all(stats)].filter(n => n.type === 'Text')) {
    expect(n.props.allowFontScaling).not.toBe(false);
    expect(n.props.maxFontSizeMultiplier).toBeUndefined();
    expect(n.props.numberOfLines).toBeUndefined();
  }
  expect(texts(stats)).toEqual(['1', 'home.statDogs', '0', 'home.statUnits', '0', 'home.statStreak']);
});
