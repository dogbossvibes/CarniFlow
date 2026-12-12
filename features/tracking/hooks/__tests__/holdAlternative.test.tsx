import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { Alert, Pressable, Text } from 'react-native';
import { useHoldAction } from '@/features/tracking/hooks/useHoldAction';
import { __resetTapInsteadOfHoldForTests, setTapInsteadOfHold } from '@/features/tracking/holdAlternative';

jest.mock('@react-native-async-storage/async-storage', () => ({ getItem: jest.fn(() => Promise.resolve(null)), setItem: jest.fn(() => Promise.resolve()) }));

type Node = { props: { onPress: () => void; onPressIn: () => void; onPressOut: () => void; accessibilityActions: { name: string }[];
  onAccessibilityAction: (e: { nativeEvent: { actionName: string } }) => void } };

function Harness({ onHold }: { onHold: () => void }) {
  const hold = useHoldAction(onHold, 1800, { confirmTitle: 'Lauf beenden' });
  return <Pressable testID="h" {...hold}><Text>Stopp</Text></Pressable>;
}
const find = (tree: ReactTestRenderer) => (tree.root as unknown as { findByProps: (p: object) => Node }).findByProps({ testID: 'h' });
const confirmLast = () => {
  const call = (Alert.alert as jest.Mock).mock.calls.at(-1)!;
  const buttons = call[2] as { text: string; onPress?: () => void; style?: string }[];
  buttons.find(b => b.style === 'destructive')!.onPress!();
};

describe('Tippen statt Halten / Bedienungshilfen', () => {
  beforeEach(() => { jest.useFakeTimers(); __resetTapInsteadOfHoldForTests(); jest.spyOn(Alert, 'alert').mockImplementation(() => undefined); });
  afterEach(() => { jest.useRealTimers(); jest.restoreAllMocks(); });

  it('ohne Einstellung bleibt ein kurzer Tipp wirkungslos (keine Rückfrage)', () => {
    const onHold = jest.fn();
    let tree!: ReactTestRenderer;
    act(() => { tree = TestRenderer.create(<Harness onHold={onHold} />); });
    act(() => { find(tree).props.onPressIn(); find(tree).props.onPressOut(); find(tree).props.onPress(); });
    expect(Alert.alert).not.toHaveBeenCalled();
    expect(onHold).not.toHaveBeenCalled();
    act(() => tree.unmount());
  });

  it('mit Einstellung: Tipp → Rückfrage → erst Bestätigen löst einmal aus', () => {
    const onHold = jest.fn();
    act(() => setTapInsteadOfHold(true));
    let tree!: ReactTestRenderer;
    act(() => { tree = TestRenderer.create(<Harness onHold={onHold} />); });
    act(() => { find(tree).props.onPressIn(); find(tree).props.onPressOut(); find(tree).props.onPress(); });
    expect(Alert.alert).toHaveBeenCalledTimes(1);
    expect((Alert.alert as jest.Mock).mock.calls[0][0]).toBe('Lauf beenden');
    expect(onHold).not.toHaveBeenCalled();
    act(() => confirmLast());
    expect(onHold).toHaveBeenCalledTimes(1);
    act(() => confirmLast());   // zweite Bestätigung derselben Rückfrage: nichts mehr
    expect(onHold).toHaveBeenCalledTimes(1);
    act(() => tree.unmount());
  });

  it('mit Einstellung: echtes Halten löst wie bisher aus, ohne Rückfrage danach', () => {
    const onHold = jest.fn();
    act(() => setTapInsteadOfHold(true));
    let tree!: ReactTestRenderer;
    act(() => { tree = TestRenderer.create(<Harness onHold={onHold} />); });
    act(() => find(tree).props.onPressIn());
    act(() => jest.advanceTimersByTime(1800));
    act(() => { find(tree).props.onPressOut(); find(tree).props.onPress(); });
    expect(onHold).toHaveBeenCalledTimes(1);
    expect(Alert.alert).not.toHaveBeenCalled();
    act(() => tree.unmount());
  });

  it('Bedienungshilfe «aktivieren» öffnet die Rückfrage auch ohne Einstellung; Abbrechen löst nichts aus', () => {
    const onHold = jest.fn();
    let tree!: ReactTestRenderer;
    act(() => { tree = TestRenderer.create(<Harness onHold={onHold} />); });
    expect(find(tree).props.accessibilityActions).toEqual([{ name: 'activate' }]);
    act(() => find(tree).props.onAccessibilityAction({ nativeEvent: { actionName: 'activate' } }));
    expect(Alert.alert).toHaveBeenCalledTimes(1);
    const buttons = (Alert.alert as jest.Mock).mock.calls[0][2] as { style?: string; onPress?: () => void }[];
    expect(buttons.find(b => b.style === 'cancel')?.onPress).toBeUndefined();
    expect(onHold).not.toHaveBeenCalled();
    act(() => confirmLast());
    expect(onHold).toHaveBeenCalledTimes(1);
    act(() => tree.unmount());
  });
});
