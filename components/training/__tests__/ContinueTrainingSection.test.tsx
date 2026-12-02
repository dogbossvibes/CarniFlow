import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { Text, TouchableOpacity } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { ContinueTrainingSection } from '../ContinueTrainingSection';
import { keyForUser } from '@/stores/dogListCollapsed';

const mockPush = jest.fn();
const mockRefetch = jest.fn();
let mockDogs: { id: string; name: string }[] = [];
let mockState: Record<string, unknown> = {};
const mockRequestedDogs: (string | null | undefined)[] = [];
jest.mock('@expo/vector-icons', () => ({ Ionicons: 'Icon' }));
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush }) }));
jest.mock('@/i18n', () => ({ useT: () => ({ locale: 'de', t: (k: string, p?: Record<string, unknown>) => (p ? `${k}:${JSON.stringify(p)}` : k) }) }));
jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'));
let mockUserId: string | null = 'u-1';
jest.mock('@/hooks/useSession', () => ({ useSession: () => ({ user: mockUserId ? { id: mockUserId } : null }) }));
jest.mock('@/hooks/useDogs', () => ({ useDogs: () => ({ dogs: mockDogs }) }));
jest.mock('@/hooks/useDogTrainingSummary', () => ({
  useDogTrainingSummary: (dog: string | null | undefined) => { mockRequestedDogs.push(dog); return { refetch: mockRefetch, ...mockState }; },
}));

const summary = {
  last: { id: 'u1', source: 'unit', date: '2026-11-06', daysAgo: 3, disciplines: ['Unterordnung'],
    exercises: [{ name: 'Sitz', discipline: 'Unterordnung', level: 'festigen', legacyStars: null, trend: 'up' },
      { name: 'Platz', discipline: 'Unterordnung', level: null, legacyStars: 4, trend: null }] },
  previous: [{ id: 'old', source: 'session', date: '2026-11-01', disciplines: ['IGP'], exerciseCount: 1 }],
  openHint: { id: 'h1', text: 'Ruhiger Abschluss', date: '2026-11-06' },
};
let view: ReactTestRenderer;
const texts = () => view.root.findAllByType(Text).map(n => [n.props.children].flat().join(''));
const buttons = () => view.root.findAllByType(TouchableOpacity);
const toggle = () => buttons().find(b => b.props.accessibilityState);
// Zeilen/Chips = alle Hunde-Knöpfe ausser dem Umschalter.
const rows = () => buttons().filter(b => !b.props.accessibilityState);
const flush = () => act(async () => { await Promise.resolve(); await Promise.resolve(); });
const render = async () => { act(() => { view = TestRenderer.create(<ContinueTrainingSection />); }); await flush(); };
// Bisheriges Verhalten (ausgeklappt) für die Listen-Tests: gemerkte Wahl „expanded“.
const renderExpanded = async () => { await AsyncStorage.setItem(keyForUser(mockUserId), 'expanded'); await render(); };

beforeEach(async () => { await AsyncStorage.clear(); mockUserId = 'u-1'; mockPush.mockReset(); mockRefetch.mockReset(); mockRequestedDogs.length = 0; mockDogs = [{ id: 'd1', name: 'Yam' }, { id: 'd2', name: 'Malu' }]; mockState = { data: summary, isPending: false, isError: false }; });

// Etappe 3b „Ein Ort pro Hund“: nur noch eine Hundeliste; Details auf der Hundeseite.
describe('ContinueTrainingSection (T-184 Etappe 3b)', () => {
  test('eine Zeile pro Hund mit letztem Training und Hinweis; jede fragt ihren Hund ab', async () => {
    await renderExpanded();
    const all = texts();
    expect(all).toContain('dogTraining.listTitle');
    expect(all).toContain('dogTraining.listHint');
    expect(all.filter(x => x === 'Yam' || x === 'Malu')).toEqual(['Yam', 'Malu']);
    expect(all).toContain('continueTraining.lastLine:{"when":"continueTraining.daysAgo:{\\"count\\":3}","discipline":"Unterordnung"}');
    expect(all).toContain('continueTraining.openHint:{"text":"Ruhiger Abschluss"}');
    expect(new Set(mockRequestedDogs)).toEqual(new Set(['d1', 'd2']));
    expect(rows()).toHaveLength(2);
  });

  test('kein doppeltes letztes Training mehr: keine Übungsliste, kein Weiter, kein Verlauf-Link', async () => {
    await renderExpanded();
    const all = texts().join(' | ');
    expect(all).not.toContain('Sitz');
    expect(all).not.toContain('continueTraining.next');
    expect(all).not.toContain('continueTraining.history');
    expect(all).not.toContain('continueTraining.earlier');
  });

  test('Tipp auf einen Hund öffnet seine Trainingsseite', async () => {
    await renderExpanded();
    act(() => { rows().find(r => r.props.accessibilityLabel.startsWith('dogTraining.open:{"name":"Malu"}'))!.props.onPress(); });
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/unit/progress', params: { dogId: 'd2' } });
  });

  test('kein Training → Hinweis; Ladefehler → Fehlertext, Zeile bleibt antippbar; laden → kein falscher Leerzustand', async () => {
    mockState = { data: { last: null, previous: [], openHint: null }, isPending: false, isError: false };
    await renderExpanded();
    expect(texts()).toContain('continueTraining.none');
    mockState = { data: undefined, isPending: false, isError: true };
    await renderExpanded();
    expect(texts()).toContain('continueTraining.loadError');
    act(() => { rows()[0].props.onPress(); });
    expect(mockRefetch).toHaveBeenCalledTimes(1);
    expect(mockPush).not.toHaveBeenCalled();
    mockState = { data: undefined, isPending: true, isError: false };
    await renderExpanded();
    expect(texts()).not.toContain('continueTraining.none');
    expect(texts()).not.toContain('continueTraining.loadError');
    expect(rows()[0].props.accessibilityLabel).toBe('dogTraining.open:{"name":"Yam"}. common.loading');
  });

  test('sechs Hunde → sechs Zeilen, jede öffnet die richtige Seite; Hinweis im Screenreader-Text', async () => {
    mockDogs = Array.from({ length: 6 }, (_, i) => ({ id: `d${i}`, name: `Hund ${i}` }));
    await renderExpanded();
    expect(rows()).toHaveLength(6);
    act(() => { rows()[4].props.onPress(); });
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/unit/progress', params: { dogId: 'd4' } });
    expect(rows()[0].props.accessibilityLabel).toContain('continueTraining.openHint:{"text":"Ruhiger Abschluss"}');
  });

  test('ohne Hunde wird nichts angezeigt', async () => {
    mockDogs = [];
    await render();
    expect(view.toJSON()).toBeNull();
  });
});

// Mockup «Deine Hunde einklappbar»: ab zwei Hunden eingeklappt als Chips.
describe('ContinueTrainingSection – einklappbar', () => {
  const noHint = { ...summary, openHint: null };

  test('Standard ab zwei Hunden: eingeklappt, Chips mit Anfangsbuchstabe und Name, kein Untertitel', async () => {
    await render();
    const all = texts();
    expect(all).toContain('dogTraining.showAll');
    expect(all).not.toContain('dogTraining.listHint');
    expect(all).not.toContain('continueTraining.openHint:{"text":"Ruhiger Abschluss"}');
    expect(all).toEqual(expect.arrayContaining(['Y', 'Yam', 'M', 'Malu']));
    expect(rows()).toHaveLength(2);
    expect(toggle()!.props.accessibilityRole).toBe('button');
    expect(toggle()!.props.accessibilityLabel).toBe('dogTraining.showAllA11y');
    expect(toggle()!.props.accessibilityState).toEqual({ expanded: false });
  });

  test('Tipp auf einen Chip öffnet direkt das Training dieses Hundes', async () => {
    await render();
    act(() => { rows()[1].props.onPress(); });
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/unit/progress', params: { dogId: 'd2' } });
  });

  test('mint Punkt nur bei offenem Hinweis, Hinweis im Screenreader-Text', async () => {
    await render();
    expect(view.root.findAll(n => n.props.testID === 'dog-chip-hint-dot').length).toBeGreaterThan(0);
    expect(rows()[0].props.accessibilityLabel).toBe('dogTraining.open:{"name":"Yam"}. continueTraining.openHint:{"text":"Ruhiger Abschluss"}');
    mockState = { data: noHint, isPending: false, isError: false };
    await render();
    expect(view.root.findAll(n => n.props.testID === 'dog-chip-hint-dot')).toHaveLength(0);
    expect(rows()[0].props.accessibilityLabel).toBe('dogTraining.open:{"name":"Yam"}');
  });

  test('Umschalten zeigt die Zeilen, Kopf «Einklappen», und speichert die Wahl pro Konto', async () => {
    await render();
    act(() => { toggle()!.props.onPress(); });
    expect(texts()).toContain('dogTraining.collapse');
    expect(texts()).toContain('dogTraining.listHint');
    expect(toggle()!.props.accessibilityState).toEqual({ expanded: true });
    expect(toggle()!.props.accessibilityLabel).toBe('dogTraining.collapseA11y');
    await flush();
    expect(await AsyncStorage.getItem(keyForUser('u-1'))).toBe('expanded');
    act(() => { toggle()!.props.onPress(); });
    await flush();
    expect(texts()).toContain('dogTraining.showAll');
    expect(await AsyncStorage.getItem(keyForUser('u-1'))).toBe('collapsed');
  });

  test('gemerkte Wahl eines anderen Kontos gilt nicht; kaputter Wert → Standard', async () => {
    await AsyncStorage.setItem(keyForUser('u-2'), 'expanded');
    await render();
    expect(texts()).toContain('dogTraining.showAll');
    await AsyncStorage.setItem(keyForUser('u-1'), '{kaputt');
    await render();
    expect(texts()).toContain('dogTraining.showAll');
  });

  test('ein Hund: ausgeklappt wie heute, ohne Umschalter', async () => {
    mockDogs = [{ id: 'd1', name: 'Yam' }];
    await AsyncStorage.setItem(keyForUser('u-1'), 'collapsed');
    await render();
    expect(toggle()).toBeUndefined();
    expect(texts()).toContain('dogTraining.listHint');
    expect(texts()).not.toContain('dogTraining.showAll');
  });

  test('viele Hunde: Chips brechen um (flexWrap)', async () => {
    mockDogs = Array.from({ length: 8 }, (_, i) => ({ id: `d${i}`, name: `Hund ${i}` }));
    await render();
    expect(rows()).toHaveLength(8);
    const wrap = view.root.findAll(n => typeof n.type === 'string' && [n.props.style].flat(5).some((st: { flexWrap?: string } | undefined) => st?.flexWrap === 'wrap'));
    expect(wrap.length).toBeGreaterThan(0);
  });
});
