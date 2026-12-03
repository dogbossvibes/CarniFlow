import TestRenderer, { act, type ReactTestRenderer, type ReactTestInstance } from 'react-test-renderer';
import { Text } from 'react-native';
import { QuickActionsWidget } from '@/components/home/QuickActionsWidget';

const mockPush = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush }) }));
jest.mock('@expo/vector-icons', () => ({ Ionicons: 'Ionicons' }));
jest.mock('@/i18n', () => ({ useT: () => ({ t: (k: string) => k }) }));
jest.mock('@/components/ui/AnimatedPressable', () => {
  const { Pressable } = jest.requireActual('react-native');
  return { AnimatedPressable: ({ children, onPress, accessibilityLabel }: { children: React.ReactNode; onPress?: () => void; accessibilityLabel?: string }) => (
    <Pressable onPress={onPress} accessibilityLabel={accessibilityLabel}>{children}</Pressable>
  ) };
});

function render(layout: 'grid' | 'list' | 'compact'): ReactTestRenderer {
  let node!: ReactTestRenderer;
  act(() => {
    node = TestRenderer.create(
      <QuickActionsWidget actions={['add_dog', 'start_timer', 'track_gps', 'document_training', 'lay_track', 'start_obedience']} layout={layout} dogs={[]} />,
    );
  });
  return node;
}
const texts = (node: ReactTestRenderer) => node.root.findAllByType(Text).map(t => t.props.children).flat();
const letters = (node: ReactTestRenderer) =>
  node.root.findAllByType(Text).map(t => t.props.children).filter((c: unknown) => c === 'F' || c === 'U');

describe('QuickActionsWidget – Gruppen (Idee 2)', () => {
  beforeEach(() => mockPush.mockReset());

  it('Raster: allgemeine Aktionen oben, Sparten-Aktionen darunter mit Buchstaben', () => {
    const node = render('grid');
    const t = texts(node);
    expect(t).toContain('home.quickSparten');
    const iSparten = t.indexOf('home.quickSparten');
    expect(t.indexOf('home.actionAddDog')).toBeLessThan(iSparten);
    expect(t.indexOf('home.actionDocumentTraining')).toBeLessThan(iSparten);
    expect(t.indexOf('home.actionTrackGps')).toBeGreaterThan(iSparten);
    expect(t.indexOf('home.actionStartObedience')).toBeGreaterThan(iSparten);
    expect(letters(node)).toEqual(['F', 'F', 'U']);
  });

  it('Sparten-Aktionen behalten ihre Route', () => {
    const node = render('compact');
    const btn = node.root.findAll((n: ReactTestInstance) => n.props.accessibilityLabel === 'home.actionStartObedience' && typeof n.props.onPress === 'function')[0];
    act(() => { btn.props.onPress(); });
    expect(mockPush).toHaveBeenCalledWith('/unit/document?discipline=unterordnung');
  });

  it('Liste: Reihenfolge bleibt, Sparten-Zeilen zeigen den Buchstaben', () => {
    const node = render('list');
    const t = texts(node);
    expect(t).not.toContain('home.quickSparten');
    expect(t.indexOf('home.actionTrackGps')).toBeLessThan(t.indexOf('home.actionDocumentTraining'));
    expect(letters(node)).toEqual(['F', 'F', 'U']);
  });
});
