import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { Text } from 'react-native';
import { HINT_STACK_TOP, LiveHint, LiveHintStack, LiveNotice, ViewToggleButton } from '../LiveHints';

jest.mock('@/components/ui/Glass', () => ({ Glass: () => null }));
jest.mock('@expo/vector-icons', () => ({ Ionicons: () => null }));
// Feste Antwort statt der asynchronen Systemabfrage: sonst rendert ein spätes
// setState nach dem Testende (CI: «require after the Jest environment has been torn down»).
jest.mock('@/hooks/useReduceMotion', () => ({ useReduceMotion: () => true }));

const mounted: ReactTestRenderer[] = [];
function mount(el: React.ReactElement): ReactTestRenderer {
  let r!: ReactTestRenderer;
  act(() => { r = TestRenderer.create(el); });
  mounted.push(r);
  return r;
}
afterEach(() => { act(() => { while (mounted.length) mounted.pop()!.unmount(); }); });
/** Natives Element (View/Pressable-Host) mit dieser testID. */
const byTestId = (r: ReactTestRenderer, id: string) => r.root.findAll(n => n.props.testID === id && typeof n.type === 'string')[0];
const texts = (r: ReactTestRenderer) => r.root.findAllByType(Text).map(n => String(n.props.children));

describe('LiveHints', () => {
  it('Stapel liegt unter der Knopfreihe (64–104 pt)', () => {
    expect(HINT_STACK_TOP).toBeGreaterThanOrEqual(104);
  });

  it('stapelt mehrere Hinweise statt sie zu überlagern', () => {
    const r = mount(
      <LiveHintStack top={HINT_STACK_TOP} testID="stack">
        <LiveHint key="a"><Text>Erster</Text></LiveHint>
        <LiveHint key="b"><Text>Zweiter</Text></LiveHint>
      </LiveHintStack>,
    );
    expect(texts(r)).toEqual(['Erster', 'Zweiter']);
    const style = [byTestId(r, 'stack').props.style].flat();
    expect(style).toEqual(expect.arrayContaining([expect.objectContaining({ top: HINT_STACK_TOP })]));
  });

  it('Warnung ist als Alarm markiert und weiss geschrieben (lesbar über Satellitenbild)', () => {
    const r = mount(<LiveNotice tone="bad" icon="alert" text="Du bist neben der Fährte" pulse testID="n" />);
    expect(byTestId(r, 'n').props.accessibilityRole).toBe('alert');
    const label = r.root.findAllByType(Text).find(n => n.props.children === 'Du bist neben der Fährte')!;
    expect([label.props.style].flat()).toEqual(expect.arrayContaining([expect.objectContaining({ color: '#ffffff' })]));
  });

  it('Karte/Skizze-Knopf nennt das Ziel und wechselt beim Tippen', () => {
    const onToggle = jest.fn();
    const r = mount(<ViewToggleButton view="map" onToggle={onToggle} mapLabel="Karte" sketchLabel="Skizze" />);
    expect(byTestId(r, 'view-toggle').props.accessibilityLabel).toBe('Skizze');
    act(() => { r.root.findAll(n => n.props.testID === 'view-toggle' && typeof n.props.onPress === 'function')[0].props.onPress(); });
    expect(onToggle).toHaveBeenCalledTimes(1);
    act(() => { r.update(<ViewToggleButton view="sketch" onToggle={onToggle} mapLabel="Karte" sketchLabel="Skizze" />); });
    expect(byTestId(r, 'view-toggle').props.accessibilityLabel).toBe('Karte');
  });
});
