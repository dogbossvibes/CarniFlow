import TestRenderer, { act, type ReactTestRenderer, type ReactTestInstance } from 'react-test-renderer';
import { Text } from 'react-native';
import { DisciplineGridCard } from '@/components/training/DisciplineGridCard';
import { getDiscipline, type Discipline } from '@/constants/disciplines';

jest.mock('@expo/vector-icons', () => ({ Ionicons: 'Ionicons' }));
jest.mock('@/lib/haptics', () => ({ tapHaptic: jest.fn() }));
jest.mock('@/i18n', () => ({ useT: () => ({ t: (k: string, p?: Record<string, string>) => (p ? `${k}:${p.name}` : k) }) }));

const uo = getDiscipline('unterordnung')!;
const custom: Discipline = { ...uo, key: 'custom:c1', label: 'Fitness', accent: '#F472B6', icon: 'barbell', exercises: ['Liegestütze'] };

function render(el: React.ReactElement): ReactTestRenderer {
  let node!: ReactTestRenderer;
  act(() => { node = TestRenderer.create(el); });
  return node;
}
const press = (node: ReactTestRenderer, pred: (n: ReactTestInstance) => boolean) => {
  const n = node.root.findAll(x => pred(x) && typeof x.props.onPress === 'function')[0];
  act(() => { n.props.onPress(); });
};
const texts = (node: ReactTestRenderer) => node.root.findAllByType(Text).map(t => t.props.children);

describe('DisciplineGridCard – Klappkarte', () => {
  it('Antippen der Kopfzeile klappt auf (feste Sparte)', () => {
    const onToggle = jest.fn();
    const node = render(<DisciplineGridCard discipline={uo} onPress={jest.fn()} onToggle={onToggle} />);
    press(node, n => n.props.accessibilityLabel === 'Unterordnung');
    expect(onToggle).toHaveBeenCalled();
    expect(texts(node)).not.toContain('Sitz');
  });

  it('aufgeklappt: gewählte Übungen werden übergeben, ohne Wahl startet die Sparte', () => {
    const onPress = jest.fn();
    const onStartWith = jest.fn();
    const node = render(<DisciplineGridCard discipline={uo} open onPress={onPress} onStartWith={onStartWith} onToggle={jest.fn()} />);
    press(node, n => n.props.testID === 'discipline-start-unterordnung');
    expect(onPress).toHaveBeenCalledTimes(1);
    press(node, n => n.props.accessibilityLabel === 'Sitz');
    press(node, n => n.props.accessibilityLabel === 'Apport');
    press(node, n => n.props.testID === 'discipline-start-unterordnung');
    expect(onStartWith).toHaveBeenCalledWith(['Sitz', 'Apport']);
  });

  it('eigene Kategorie klappt nicht auf, sondern ruft wie bisher die Übungsauswahl', () => {
    const onPress = jest.fn();
    const onToggle = jest.fn();
    const node = render(<DisciplineGridCard discipline={custom} onPress={onPress} onToggle={onToggle} open />);
    press(node, n => n.props.accessibilityLabel === 'Fitness starten');
    expect(onPress).toHaveBeenCalled();
    expect(onToggle).not.toHaveBeenCalled();
    expect(texts(node)).not.toContain('Liegestütze');
  });
});
