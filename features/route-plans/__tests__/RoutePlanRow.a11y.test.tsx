import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { TouchableOpacity } from 'react-native';
import { RoutePlanRow } from '../RoutePlanPicker';
import type { RoutePlan } from '../model';

jest.mock('@expo/vector-icons', () => ({ Ionicons: 'Ionicons' }));
jest.mock('expo-router', () => ({ useFocusEffect: jest.fn() }));
jest.mock('../RoutePlanThumb', () => ({ RoutePlanThumb: 'RoutePlanThumb' }));
jest.mock('../storage', () => ({ listRoutePlans: jest.fn(async () => []) }));

const plan = { id: 'p1', name: 'Hunderunde Bach', shape: 'loop', points: [{ lat: 47, lng: 8 }, { lat: 47.001, lng: 8.001 }] } as unknown as RoutePlan;
const t = ((key: string, params?: Record<string, string | number>) => (params?.name ? `${key}:${params.name}` : key)) as never;

function rowOf(node: ReactTestRenderer) {
  return node.root.findAll(n => n.type === TouchableOpacity && n.props.testID === 'row')[0];
}

describe('RoutePlanRow Bedienhilfen (Review Charge 71 S1)', () => {
  it('bietet «bearbeiten» als Bedienhilfen-Aktion der Zeile an und ruft onEdit', () => {
    const onEdit = jest.fn(); const onPress = jest.fn();
    let node!: ReactTestRenderer;
    act(() => { node = create(<RoutePlanRow plan={plan} active={false} onPress={onPress} onEdit={onEdit} t={t} comma paceSecPerKm={null} testID="row" />); });
    const row = rowOf(node);
    expect(row.props.accessibilityActions).toEqual([{ name: 'edit', label: 'editA11y:Hunderunde Bach' }]);
    act(() => { row.props.onAccessibilityAction({ nativeEvent: { actionName: 'edit' } }); });
    expect(onEdit).toHaveBeenCalledTimes(1);
    expect(onPress).not.toHaveBeenCalled();
    act(() => { row.props.onAccessibilityAction({ nativeEvent: { actionName: 'activate' } }); });
    expect(onEdit).toHaveBeenCalledTimes(1);
  });

  it('ohne onEdit keine Aktion (Auswahl ohne Stift bleibt wie bisher)', () => {
    let node!: ReactTestRenderer;
    act(() => { node = create(<RoutePlanRow plan={plan} active onPress={jest.fn()} t={t} comma paceSecPerKm={null} testID="row" />); });
    const row = rowOf(node);
    expect(row.props.accessibilityActions).toBeUndefined();
    expect(row.props.onAccessibilityAction).toBeUndefined();
  });
});
