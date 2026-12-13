jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'));
jest.mock('@expo/vector-icons', () => ({ Ionicons: 'Icon' }));
jest.mock('react-native-safe-area-context', () => ({ SafeAreaView: 'SafeArea', useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }) }));
jest.mock('@/i18n', () => ({ useT: () => ({ t: (key: string, p?: Record<string, string>) => (p?.label ? `${key}:${p.label}` : key) }) }));
jest.mock('@/components/ui/UndoToast', () => ({ useUndoToast: () => jest.fn() }));
jest.mock('@/lib/haptics', () => ({ haptic: { selection: jest.fn(), light: jest.fn(), medium: jest.fn() } }));

import React from 'react';
import { Text } from 'react-native';
import renderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { HomeEditMode } from '../HomeEditMode';
import {
  DEFAULT_HOME_CONFIG, sanitizeHomeScreenConfig, setHomeScreenConfig, visibleWidgets, type HomeScreenConfig, type HomeWidgetId,
} from '@/stores/homeScreenConfig';

// Ansicht «Karten» (13.12.2026): echte Karten, Bedienungshilfe-Aktionen, Umschalter zur Liste.

let tree: ReactTestRenderer;
afterEach(() => { act(() => tree?.unmount()); });

const base = (): HomeScreenConfig => sanitizeHomeScreenConfig({ ...DEFAULT_HOME_CONFIG, widgetOrder: ['connect', 'club', 'week'], hiddenWidgets: [] });
const card = (id: HomeWidgetId) => <Text testID={`card-${id}`}>{id}</Text>;

function mount(config: HomeScreenConfig) {
  act(() => { tree = renderer.create(<GestureHandlerRootView><HomeEditMode config={config} onDone={jest.fn()} renderCard={card} /></GestureHandlerRootView>); });
}

it('zeigt die echten Karten mit Inhalt und den Umschalter Karten/Liste', () => {
  mount(base());
  expect(tree.root.findAll(n => n.props.testID === 'card-connect').length).toBeGreaterThan(0);
  expect(tree.root.findAll(n => typeof n.type === 'string' && n.props.accessibilityRole === 'tab').length).toBe(2);
});

it('Bedienungshilfe: «nach unten» und «ausblenden» ändern nur Reihenfolge/Sichtbarkeit', () => {
  const cfg = base();
  setHomeScreenConfig(cfg);
  const calls: HomeScreenConfig[] = [];
  const spy = jest.spyOn(require('@/stores/homeScreenConfig'), 'setHomeScreenConfig').mockImplementation((...args: unknown[]) => { calls.push(args[0] as HomeScreenConfig); });
  mount(cfg);
  const first = tree.root.findAll(n => typeof n.type === 'string' && n.props.accessibilityHint === 'home.dragHint' && typeof n.props.onAccessibilityAction === 'function')[0];
  act(() => first.props.onAccessibilityAction({ nativeEvent: { actionName: 'moveDown' } }));
  const firstId = visibleWidgets(cfg)[0];
  expect(visibleWidgets(calls[0]).indexOf(firstId)).toBe(1);
  act(() => first.props.onAccessibilityAction({ nativeEvent: { actionName: 'hide' } }));
  expect(calls[1].hiddenWidgets).toContain(firstId);
  expect([...calls[1].widgetOrder].sort()).toEqual([...cfg.widgetOrder].sort());
  spy.mockRestore();
});

it('der Inhalt der Karten ist im Bearbeiten-Modus nicht antippbar', () => {
  mount(base());
  const content = tree.root.findAll(n => n.props.pointerEvents === 'none' && n.props.importantForAccessibility === 'no-hide-descendants');
  expect(content.length).toBeGreaterThan(0);
});

it('ohne renderCard gibt es nur die Liste (kein Umschalter)', () => {
  act(() => { tree = renderer.create(<GestureHandlerRootView><HomeEditMode config={base()} onDone={jest.fn()} /></GestureHandlerRootView>); });
  expect(tree.root.findAll(n => typeof n.type === 'string' && n.props.accessibilityRole === 'tab').length).toBe(0);
});
