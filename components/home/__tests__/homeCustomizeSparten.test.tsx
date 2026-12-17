import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { Text } from 'react-native';
import HomeCustomizeScreen from '@/app/home-customize';
import { DEFAULT_HOME_CONFIG, type HomeScreenConfig } from '@/stores/homeScreenConfig';

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'));
let mockProfile: { aktive_sparten: string[] } | null = null;
let mockConfig: HomeScreenConfig;
jest.mock('@/i18n', () => ({ useT: () => ({ t: (k: string, p?: { label?: string; active?: number }) => (p?.label ? `${k}:${p.label}` : p?.active !== undefined ? `${k}:${p.active}` : k) }) }));
jest.mock('@/hooks/useProfile', () => ({ useProfile: () => ({ profile: mockProfile }) }));
jest.mock('@/hooks/useSession', () => ({ useSession: () => ({ user: { id: 'u1' } }) }));
jest.mock('@/hooks/useDogs', () => ({ useDogs: () => ({ dogs: [] }) }));
jest.mock('@/features/home/useGreetingSound', () => ({ useGreetingSound: () => ({ enabled: false, setEnabled: jest.fn() }) }));
jest.mock('@/components/ui/UndoToast', () => ({ useUndoToast: () => jest.fn() }));
jest.mock('expo-router', () => ({ useRouter: () => ({ back: jest.fn(), push: jest.fn() }) }));
jest.mock('expo-image', () => ({ Image: 'Image' }));
jest.mock('@expo/vector-icons', () => ({ Ionicons: 'Ionicons' }));
jest.mock('@/components/dogs/DogAvatar', () => ({ DogAvatar: 'DogAvatar' }));
jest.mock('@/components/home/ActionListModal', () => ({ ActionListModal: () => null }));
jest.mock('@/stores/homeScreenConfig', () => ({
  ...jest.requireActual('@/stores/homeScreenConfig'), useHomeScreenConfig: () => mockConfig,
}));

function render(): ReactTestRenderer {
  let node!: ReactTestRenderer;
  act(() => { node = TestRenderer.create(<HomeCustomizeScreen />); });
  return node;
}
const hints = (node: ReactTestRenderer) =>
  node.root.findAllByType(Text).filter(t => t.props.children === 'home.quickSparteNotInProfile').length;

describe('Startbildschirm anpassen: Sparten', () => {
  beforeEach(() => { mockConfig = { ...DEFAULT_HOME_CONFIG, layout: 'grid', quickActions: ['add_dog', 'start_obedience', 'sparte_zughund'] }; });

  it('ohne geladenes Profil: kein falscher Hinweis', () => {
    mockProfile = null;
    expect(hints(render())).toBe(0);
  });
  it('Profil geladen: Hinweis nur bei der abgeschalteten Sparte, nie bei Unterordnung', () => {
    mockProfile = { aktive_sparten: ['IGP'] };
    expect(hints(render())).toBe(1);
  });
  it.each([['list', false], ['grid', true]] as const)('Layout %s: Pfeil hoch bei der einzigen Sparte gesperrt = %s', (layout, locked) => {
    mockProfile = { aktive_sparten: ['Zughundesport'] };
    mockConfig = { ...mockConfig, layout, quickActions: ['add_dog', 'sparte_zughund'] };
    const up = render().root.findAll(n => n.props.accessibilityLabel === 'home.moveUp:home.actionSparteZughund' && typeof n.props.onPress === 'function');
    expect(up.length).toBeGreaterThan(0);
    expect(!!up[0].props.disabled).toBe(locked);
  });
  it.each(['list', 'grid'] as const)('Layout %s: Zähler zählt nur allgemeine Kacheln, keine Sparten', layout => {
    mockProfile = { aktive_sparten: ['Zughundesport'] };
    mockConfig = { ...mockConfig, layout };
    const texts = render().root.findAllByType(Text).map(t => t.props.children);
    expect(texts).toContain('home.quickActionsHint:1');
  });
});
