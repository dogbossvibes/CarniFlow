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
      <QuickActionsWidget actions={['add_dog', 'start_timer', 'track_gps', 'document_training', 'start_obedience']} layout={layout} dogs={[]} />,
    );
  });
  return node;
}
const texts = (node: ReactTestRenderer) => node.root.findAllByType(Text).map(t => t.props.children).flat();
const letters = (node: ReactTestRenderer) =>
  node.root.findAll((n: ReactTestInstance) => typeof n.props.testID === 'string' && n.props.testID.startsWith('sparte-badge-') && typeof n.type === 'string')
    .map(n => n.props.testID.replace('sparte-badge-', ''));

describe('QuickActionsWidget – Gruppen (Idee 2)', () => {
  beforeEach(() => mockPush.mockReset());

  it('Raster: allgemeine Aktionen oben, Sparten-Aktionen darunter mit Sparten-Icon', () => {
    const node = render('grid');
    const t = texts(node);
    expect(t).toContain('home.quickSparten');
    const iSparten = t.indexOf('home.quickSparten');
    expect(t.indexOf('home.actionAddDog')).toBeLessThan(iSparten);
    expect(t.indexOf('home.actionDocumentTraining')).toBeLessThan(iSparten);
    expect(t.indexOf('home.actionTrackGps')).toBeGreaterThan(iSparten);
    expect(t.indexOf('home.actionStartObedience')).toBeGreaterThan(iSparten);
    expect(letters(node)).toEqual(['faehrte', 'unterordnung']);
  });

  it('Sparten-Aktionen behalten ihre Route', () => {
    const node = render('compact');
    const btn = node.root.findAll((n: ReactTestInstance) => n.props.accessibilityLabel === 'home.actionStartObedience' && typeof n.props.onPress === 'function')[0];
    act(() => { btn.props.onPress(); });
    expect(mockPush).toHaveBeenCalledWith('/unit/document?discipline=unterordnung');
  });

  it('Liste: Reihenfolge bleibt, Sparten-Zeilen zeigen das Sparten-Icon', () => {
    const node = render('list');
    const t = texts(node);
    expect(t).not.toContain('home.quickSparten');
    expect(t.indexOf('home.actionTrackGps')).toBeLessThan(t.indexOf('home.actionDocumentTraining'));
    expect(letters(node)).toEqual(['faehrte', 'unterordnung']);
  });

  it('neue Sparten (z. B. Zughundesport) erscheinen im Sparten-Block und öffnen ihre Seite', () => {
    let node!: ReactTestRenderer;
    act(() => {
      node = TestRenderer.create(
        <QuickActionsWidget actions={['add_dog', 'track_gps', 'sparte_zughund', 'sparte_agility']} layout="grid" dogs={[]} />,
      );
    });
    expect(letters(node)).toEqual(['faehrte', 'zughund', 'agility']);
    const btn = node.root.findAll((n: ReactTestInstance) => n.props.accessibilityLabel === 'home.actionSparteZughund' && typeof n.props.onPress === 'function')[0];
    act(() => { btn.props.onPress(); });
    expect(mockPush).toHaveBeenCalledWith('/zughund');
  });

  it('gewählte Sparte, die im Profil nicht mehr aktiv ist, wird ausgeblendet (nicht gelöscht)', () => {
    let node!: ReactTestRenderer;
    act(() => {
      node = TestRenderer.create(
        <QuickActionsWidget actions={['add_dog', 'track_gps', 'sparte_zughund']} layout="grid" dogs={[]} availableSparten={['track_gps', 'start_obedience']} />,
      );
    });
    expect(letters(node)).toEqual(['faehrte']);
  });
});
