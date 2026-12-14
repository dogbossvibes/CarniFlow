import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { Text } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { TrainingCockpit } from '../TrainingCockpit';

const mockPush = jest.fn();
jest.mock('expo-router', () => ({
  useRouter: () => ({ push: (...a: unknown[]) => mockPush(...a) }),
  useFocusEffect: (effect: () => void) => { const React = jest.requireActual('react'); React.useEffect(() => effect(), [effect]); },
}));
jest.mock('@expo/vector-icons', () => ({ Ionicons: 'Ionicons' }));
jest.mock('@/i18n', () => ({ useT: () => ({ t: (key: string) => key, locale: 'de' }) }));
jest.mock('../i18n', () => ({
  useCockpitT: () => (key: string, p?: Record<string, unknown>) => (p ? `${key}(${Object.values(p).join('|')})` : key),
  ASSESSMENT_KEY: { sehr_gut: 'assessmentSehrGut', gut: 'assessmentGut', durchzogen: 'assessmentDurchzogen', schwierig: 'assessmentSchwierig' },
}));
jest.mock('@/hooks/useSession', () => ({ useSession: () => ({ session: { user: { id: 'me' } } }) }));
let mockDogs: { id: string; name: string }[] = [];
let mockDogsError: string | null = null;
const mockRefreshDogs = jest.fn();
jest.mock('@/hooks/useDogs', () => ({ useDogs: () => ({ dogs: mockDogs, loading: false, error: mockDogsError, refresh: mockRefreshDogs }) }));
jest.mock('@/hooks/useCustomCategories', () => ({ useCustomCategories: () => ({ categories: [] }) }));
jest.mock('@/components/training/SparteBadge', () => ({ SparteBadge: () => null, sparteKeyVonLabel: () => null }));
jest.mock('@/components/ui/AnimatedPressable', () => {
  const { Pressable } = jest.requireActual('react-native');
  return { AnimatedPressable: (p: Record<string, unknown>) => <Pressable {...p} /> };
});
jest.mock('@/lib/haptics', () => ({ tapHaptic: jest.fn() }));
jest.mock('@/features/gassi/GassiHomeCard', () => ({ MultiRing: () => null, KIND_COLORS: { training: '#a78bfa' } }));
let mockGoals: Record<string, { training?: number | null }> = {};
jest.mock('@/features/gassi/useGassiWeek', () => ({ useGassiWeek: () => ({ goals: mockGoals }) }));
const today = (() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; })();
const unit = (id: string, dog: string, exercise: string, notes: string | null) => ({
  id, owner_id: 'me', dog_id: dog, session_date: today, created_at: `${today}T10:00:00Z`, source: 'unit', status: 'completed', notes: null,
  photos: [], videos: [], audio_files: [],
  exercises: [{ discipline: 'Unterordnung', exercise_name: exercise, rating: null, notes, duration_sec: null, seq_index: 0 }],
});
let mockFeed: unknown[] = [];
jest.mock('@/hooks/useTrainingFeed', () => ({ useTrainingFeed: () => ({ feed: mockFeed, loading: false, error: null, refresh: jest.fn() }) }));
let mockFocuses: unknown[] = [];
jest.mock('@/components/training/ServerTrainingFocusList', () => ({
  useServerTrainingFocuses: (_o: string, dogId?: string) => ({ rows: (mockFocuses as { dog_id: string }[]).filter(f => f.dog_id === dogId), loading: false, error: false, limited: false }),
}));

const strings = (node: ReactTestRenderer) => node.root.findAllByType(Text)
  .flatMap(t => (Array.isArray(t.props.children) ? t.props.children : [t.props.children]))
  .filter((c): c is string => typeof c === 'string').join(' ');
async function render() {
  let node!: ReactTestRenderer;
  await act(async () => { node = TestRenderer.create(<TrainingCockpit />); });
  await act(async () => { await Promise.resolve(); });
  return node;
}

beforeEach(async () => {
  await AsyncStorage.clear(); mockPush.mockReset();
  mockDogs = [{ id: 'yam', name: 'Yam' }, { id: 'malu', name: 'Malu' }];
  mockDogsError = null; mockRefreshDogs.mockClear();
  mockFeed = [unit('u-yam', 'yam', 'Fussarbeit', 'Yam ruhig'), unit('u-malu', 'malu', 'Platz', 'Malu verspielt')];
  mockFocuses = [{ id: 'f1', owner_id: 'me', dog_id: 'malu', discipline_key: 'system:unterordnung', source_unit_id: 'u-malu',
    source_unit_snapshot_id: 'u-malu', source_date_snapshot: today, exercise_name_snapshot: 'Platz', text: 'Platz länger halten', status: 'open', revision: 1 }];
  mockGoals = { malu: { training: 2 } };
});

it('zeigt beim Hundewechsel die Einheiten, den Fokus und den Ring des richtigen Hundes', async () => {
  const node = await render();
  let text = strings(node);
  expect(text).toContain('Fussarbeit');
  expect(text).not.toContain('Platz');
  expect(text).toContain('focusEmpty(Yam)');          // Leerzustand, keine erfundene Empfehlung
  expect(text).toContain('ringCountOne');             // Anzahl, aber kein Ziel
  expect(text).toContain('ringNoGoal');
  expect(text).not.toMatch(/ringOf/);

  const malu = node.root.findAll(n => n.props.accessibilityLabel === 'dogA11y(Malu)' && typeof n.props.onPress === 'function')[0];
  await act(async () => { malu.props.onPress(); });
  text = strings(node);
  expect(text).toContain('Platz länger halten');
  expect(text).toContain('Malu verspielt');
  expect(text).not.toContain('Yam ruhig');
  expect(text).toContain('ringOf(1|2)');
  expect(await AsyncStorage.getItem('training_cockpit_dog_v1:me')).toBe('malu');
});

it('öffnet die Erfassung mit vorgewähltem Hund und die Einheit aus dem Verlauf', async () => {
  const node = await render();
  const capture = node.root.findAll(n => n.props.accessibilityLabel === 'captureA11y(Yam)' && typeof n.props.onPress === 'function')[0];
  act(() => capture.props.onPress());
  expect(mockPush).toHaveBeenCalledWith({ pathname: '/unit/document', params: { dogId: 'yam' } });
  const entry = node.root.findAll(n => typeof n.props.accessibilityLabel === 'string' && n.props.accessibilityLabel.startsWith('openA11y') && typeof n.props.onPress === 'function')[0];
  act(() => entry.props.onPress());
  expect(mockPush).toHaveBeenCalledWith({ pathname: '/unit/detail', params: { id: 'u-yam' } });
});

it('ohne Hund: Hinweis und Hund anlegen', async () => {
  mockDogs = [];
  const node = await render();
  expect(strings(node)).toContain('noDog');
});

it('Hunde nicht ladbar (z. B. ohne Netz): eigener Hinweis mit «Erneut versuchen», nicht «Hund anlegen»', async () => {
  mockDogs = [];
  mockDogsError = 'network';
  const node = await render();
  expect(strings(node)).toContain('dogsError');
  expect(strings(node)).not.toContain('noDog');
  const retry = node.root.findAll(n => n.props.testID === 'cockpit-dogs-retry' && typeof n.props.onPress === 'function')[0];
  act(() => retry.props.onPress());
  expect(mockRefreshDogs).toHaveBeenCalledTimes(1);
});
