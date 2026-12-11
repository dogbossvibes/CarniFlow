import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { Text } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { SpartenList, availableSparten } from '@/components/training/SpartenList';
import { layoutKey } from '@/lib/spartenLayout';
import { SPARTEN_STIL } from '@/constants/spartenStil';
import { DISCIPLINES } from '@/constants/disciplines';

const mockPush = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush }) }));
jest.mock('@expo/vector-icons', () => ({ Ionicons: 'Ionicons' }));
jest.mock('expo-linear-gradient', () => {
  const { View } = jest.requireActual('react-native');
  return { LinearGradient: ({ children, style }: { children?: React.ReactNode; style?: unknown }) => <View style={style}>{children}</View> };
});

let mockSparten: string[] | null = null;
jest.mock('@/hooks/useProfile', () => ({ useProfile: () => ({ profile: mockSparten ? { aktive_sparten: mockSparten } : null }) }));
jest.mock('@/hooks/useSession', () => ({ useSession: () => ({ session: { user: { id: 'u1' } } }) }));
jest.mock('@/hooks/useReduceMotion', () => ({ useReduceMotion: () => true }));
jest.mock('@/lib/haptics', () => ({ haptic: { light: jest.fn(), selection: jest.fn() }, tapHaptic: jest.fn() }));
jest.mock('@/i18n', () => ({
  useT: () => ({ t: (key: string, p?: Record<string, string | number>) => (p ? `${key}:${Object.values(p).join(',')}` : key) }),
}));

type UndoOpts = { message: string; onUndo: () => void; onCommit?: () => void };
const mockUndo = jest.fn<void, [UndoOpts]>();
jest.mock('@/components/ui/UndoToast', () => ({ useUndoToast: () => mockUndo }));

// Wischzeile: Antippen, lange drücken und die Wisch-Knöpfe direkt auslösbar.
jest.mock('@/components/ui/AnyvoSwipeRow', () => {
  const { Pressable, Text: T, View } = jest.requireActual('react-native');
  return {
    AnyvoSwipeRow: ({ children, onPress, onLongPress, testID, leftActions = [], rightActions = [] }: {
      children: React.ReactNode; onPress?: () => void; onLongPress?: () => void; testID?: string;
      leftActions?: { key: string; onPress: () => void }[]; rightActions?: { key: string; onPress: () => void }[];
    }) => (
      <View>
        <Pressable testID={testID} onPress={onPress} onLongPress={onLongPress}>{children}</Pressable>
        {[...leftActions, ...rightActions].map(a => (
          <Pressable key={a.key} testID={`${testID}-swipe-${a.key}`} onPress={a.onPress}><T>{a.key}</T></Pressable>
        ))}
      </View>
    ),
  };
});
jest.mock('@/components/ui/AnyvoActionMenu', () => {
  const { Pressable, Text: T, View } = jest.requireActual('react-native');
  return {
    AnyvoActionMenu: ({ visible, actions, onClose }: { visible: boolean; onClose: () => void; actions: { key: string; label: string; onPress: () => void }[] }) =>
      visible ? (
        <View testID="menu">
          {actions.map(a => <Pressable key={a.key} testID={`menu-${a.key}`} onPress={() => { onClose(); a.onPress(); }}><T>{a.label}</T></Pressable>)}
        </View>
      ) : null,
  };
});

async function render(): Promise<ReactTestRenderer> {
  let node!: ReactTestRenderer;
  await act(async () => { node = TestRenderer.create(<SpartenList />); });
  return node;
}
const byId = (node: ReactTestRenderer, id: string) => node.root.findAll(n => n.props.testID === id && typeof n.props.onPress === 'function')[0];
const rowOrder = (node: ReactTestRenderer) =>
  node.root.findAll(n => typeof n.props.testID === 'string' && /^sparte-handle-/.test(n.props.testID) && n.props.accessible)
    .map(n => (n.props.testID as string).replace('sparte-handle-', ''))
    .filter((k, i, a) => a.indexOf(k) === i);
const texts = (node: ReactTestRenderer) => node.root.findAllByType(Text).map(t => t.props.children).flat().filter(x => typeof x === 'string');

describe('SpartenList', () => {
  beforeEach(async () => { mockPush.mockReset(); mockUndo.mockReset(); mockSparten = null; await AsyncStorage.clear(); });

  it('jede feste Sparte hat einen Kartenstil und einen Buchstaben; Eigene zeigt den Stern', () => {
    for (const d of DISCIPLINES) expect(SPARTEN_STIL[d.key]).toBeDefined();
    expect(SPARTEN_STIL.eigene.buchstabe).toBeUndefined();
    expect(['faehrte', 'mantrailing', 'unterordnung', 'mondioring', 'agility', 'schutzdienst', 'obedience', 'rally']
      .map(k => SPARTEN_STIL[k].buchstabe)).toEqual(['F', 'MT', 'U', 'MD', 'A', 'SD', 'O', 'RO']);
  });

  it('zeigt Fährte immer, Profil-Sparten, Mantrailing nur wenn eingeschaltet, Eigene zuletzt', async () => {
    expect(availableSparten(['Unterordnung']).map(d => d.key)).toEqual(['faehrte', 'unterordnung', 'eigene']);
    mockSparten = ['Agility', 'Mantrailing'];
    const node = await render();
    expect(rowOrder(node)).toEqual(['faehrte', 'agility', 'mantrailing', 'eigene']);
  });

  it('Antippen öffnet Fährten-Tool, Mantrailing-Übersicht bzw. den Timer mit Sparte', async () => {
    mockSparten = ['Unterordnung', 'Mantrailing'];
    const node = await render();
    act(() => { byId(node, 'sparte-row-faehrte').props.onPress(); });
    expect(mockPush).toHaveBeenLastCalledWith('/track');
    act(() => { byId(node, 'sparte-row-mantrailing').props.onPress(); });
    expect(mockPush).toHaveBeenLastCalledWith('/mantrail');
    act(() => { byId(node, 'sparte-row-unterordnung').props.onPress(); });
    expect(mockPush).toHaveBeenLastCalledWith({ pathname: '/unit/timer', params: { discipline: 'Unterordnung' } });
    act(() => { byId(node, 'sparte-row-eigene').props.onPress(); });
    expect(mockPush).toHaveBeenLastCalledWith('/unit/start');
  });

  it('Wischen «Starten» startet den Timer mit der Sparte', async () => {
    const node = await render();
    act(() => { byId(node, 'sparte-row-faehrte-swipe-start').props.onPress(); });
    expect(mockPush).toHaveBeenLastCalledWith({ pathname: '/unit/timer', params: { discipline: 'Fährte' } });
  });

  it('Ausblenden versteckt nur die Karte, Rückgängig holt sie zurück, gespeichert erst nach Frist', async () => {
    mockSparten = ['Unterordnung'];
    const node = await render();
    act(() => { byId(node, 'sparte-row-unterordnung-swipe-hide').props.onPress(); });
    expect(rowOrder(node)).toEqual(['faehrte', 'eigene']);
    expect(mockUndo).toHaveBeenCalledTimes(1);
    expect(await AsyncStorage.getItem(layoutKey('u1'))).toBeNull();
    act(() => { mockUndo.mock.calls[0][0].onUndo(); });
    expect(rowOrder(node)).toEqual(['faehrte', 'unterordnung', 'eigene']);
  });

  it('nach Ablauf der Frist wird gespeichert; ausgeblendete lassen sich wieder einblenden', async () => {
    mockSparten = ['Unterordnung'];
    const node = await render();
    act(() => { byId(node, 'sparte-row-unterordnung-swipe-hide').props.onPress(); });
    await act(async () => { mockUndo.mock.calls[0][0].onCommit?.(); });
    expect(JSON.parse((await AsyncStorage.getItem(layoutKey('u1'))) ?? '{}').hidden).toEqual(['unterordnung']);
    expect(texts(node)).toContain('training.spartenHiddenCount:1');
    const hiddenBtn = node.root.findAll(n => n.props.accessibilityRole === 'button' && typeof n.props.onPress === 'function'
      && n.findAllByType(Text).some(t => t.props.children === 'training.spartenHiddenCount:1'))[0];
    act(() => { hiddenBtn.props.onPress(); });
    act(() => { byId(node, 'menu-show-unterordnung').props.onPress(); });
    expect(rowOrder(node)).toEqual(['faehrte', 'unterordnung', 'eigene']);
  });

  it('lange drücken öffnet das Schnellmenü; «Ganz nach oben» sortiert um und speichert', async () => {
    mockSparten = ['Unterordnung', 'Agility'];
    const node = await render();
    act(() => { byId(node, 'sparte-row-agility').props.onLongPress(); });
    act(() => { byId(node, 'menu-top').props.onPress(); });
    expect(rowOrder(node)).toEqual(['agility', 'faehrte', 'unterordnung', 'eigene']);
    await act(async () => {});
    expect(JSON.parse((await AsyncStorage.getItem(layoutKey('u1'))) ?? '{}').order[0]).toBe('agility');
  });

  it('Bedienhilfe: der Griff verschiebt per Aktion nach unten', async () => {
    mockSparten = ['Unterordnung'];
    const node = await render();
    const handle = node.root.findAll(n => n.props.testID === 'sparte-handle-faehrte' && n.props.onAccessibilityAction)[0];
    act(() => { handle.props.onAccessibilityAction({ nativeEvent: { actionName: 'increment' } }); });
    expect(rowOrder(node)).toEqual(['unterordnung', 'faehrte', 'eigene']);
  });

  it('lädt eine gespeicherte Reihenfolge', async () => {
    mockSparten = ['Unterordnung'];
    await AsyncStorage.setItem(layoutKey('u1'), JSON.stringify({ order: ['eigene', 'unterordnung'], hidden: [] }));
    const node = await render();
    expect(rowOrder(node)).toEqual(['eigene', 'unterordnung', 'faehrte']);
  });
});
