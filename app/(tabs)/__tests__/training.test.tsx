import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { Text } from 'react-native';
import TrainingScreen from '@/app/(tabs)/training';
import { deCH } from '@/i18n/de-CH';
import { gswCH } from '@/i18n/gsw-CH';
import { fr } from '@/i18n/locales/fr';
import { it as itLocale } from '@/i18n/locales/it';
import { en } from '@/i18n/locales/en';

const mockPush = jest.fn();
let mockCurrentLabels: Record<string, string> = {};

jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush }) }));

jest.mock('@expo/vector-icons', () => ({ Ionicons: 'Ionicons' }));
// Sparten-Liste (Fährte, Mantrailing, Profil-Sparten) hat eigene Tests
// (components/training/__tests__/SpartenList.test.tsx); hier nur Platzhalter.
let mockDragChange: ((dragging: boolean) => void) | undefined;
jest.mock('@/components/training/SpartenList', () => {
  const { Text } = jest.requireActual('react-native');
  return { SpartenList: ({ onDragChange }: { onDragChange?: (d: boolean) => void }) => { mockDragChange = onDragChange; return <Text testID="spartenList">SPARTEN_LISTE</Text>; } };
});
// T-184 Etappe 2: Abschnitt „Weitermachen“ hat eigene Tests.
jest.mock('@/components/training/ContinueTrainingSection', () => ({ ContinueTrainingSection: () => null }));

jest.mock('react-native-safe-area-context', () => {
  const { View } = jest.requireActual('react-native');
  return {
    SafeAreaView: ({ children }: { children?: React.ReactNode }) => <View>{children}</View>,
    useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
  };
});
// useTabContentBottomInset liest das laufende Training; ohne Mock lädt der Store Supabase.
jest.mock('@/stores/activeTraining', () => ({ useActiveTraining: () => ({ unitId: null }) }));

jest.mock('@/components/ui/AnimatedPressable', () => {
  const { Pressable: RNPressable } = jest.requireActual('react-native');
  return {
    AnimatedPressable: ({ children, onPress, style, accessibilityRole, accessibilityLabel }: { children: React.ReactNode; onPress?: () => void; style?: unknown; accessibilityRole?: 'button'; accessibilityLabel?: string }) => (
      <RNPressable testID="trainingCard" onPress={onPress} style={style} accessibilityRole={accessibilityRole} accessibilityLabel={accessibilityLabel}>{children}</RNPressable>
    ),
  };
});

jest.mock('@/components/training/HeroImage', () => {
  const { View } = jest.requireActual('react-native');
  return { HeroImage: ({ children }: { children?: React.ReactNode }) => <View>{children}</View> };
});

jest.mock('@/i18n', () => ({
  useT: () => ({ t: (key: string) => mockCurrentLabels[key] ?? key }),
}));

type CardInstance = { props: { onPress?: () => void } };

function render(labels: Record<string, string>): ReactTestRenderer {
  mockCurrentLabels = labels;
  let node!: ReactTestRenderer;
  act(() => { node = TestRenderer.create(<TrainingScreen />); });
  return node;
}

function allStrings(node: ReactTestRenderer): string[] {
  const texts = (node.root as unknown as { findAllByType: (t: unknown) => { props: { children: unknown } }[] }).findAllByType(Text);
  return texts
    .flatMap((t) => (Array.isArray(t.props.children) ? t.props.children : [t.props.children]))
    .filter((x): x is string => typeof x === 'string');
}

function cards(node: ReactTestRenderer): CardInstance[] {
  return (node.root as unknown as { findAll: (pred: (n: { props: { testID?: string; onPress?: () => void } }) => boolean) => CardInstance[] })
    .findAll((n) => n.props.testID === 'trainingCard');
}

function textOf(card: CardInstance): string {
  const texts = (card as unknown as { findAllByType: (t: unknown) => { props: { children: unknown } }[] }).findAllByType(Text);
  return texts
    .flatMap((t) => (Array.isArray(t.props.children) ? t.props.children : [t.props.children]))
    .filter((x): x is string => typeof x === 'string')
    .join(' ');
}

function pressableTexts(node: ReactTestRenderer): string[] {
  return Array.from(new Set(cards(node).map(textOf)));
}

function cardContaining(node: ReactTestRenderer, needle: string): CardInstance | undefined {
  return cards(node).find((card) => textOf(card).includes(needle));
}

describe('Training-Tab — Trainingstagebuch-Karte', () => {
  beforeEach(() => { mockPush.mockReset(); });

  it('zeigt die Karte sichtbar (DE)', () => {
    const node = render(deCH as unknown as Record<string, string>);
    const s = allStrings(node);
    expect(s).toContain(deCH['training.journal']);
    expect(s).toContain(deCH['training.journalSub']);
  });

  it('korrekte Position: nach "Training dokumentieren", danach folgt die Sparten-Liste', () => {
    const node = render(deCH as unknown as Record<string, string>);
    const texts = pressableTexts(node);
    const idx = texts.findIndex((t) => t.includes(deCH['training.journal']));
    expect(idx).toBeGreaterThan(-1);
    expect(texts[idx - 1]).toContain(deCH['training.document']);
    expect(idx).toBe(texts.length - 1);
    const all = allStrings(node);
    expect(all.indexOf('SPARTEN_LISTE')).toBeGreaterThan(all.indexOf(deCH['training.journalSub']));
  });

  it('Navigation öffnet /training-journal', () => {
    const node = render(deCH as unknown as Record<string, string>);
    const journalCard = cardContaining(node, deCH['training.journal']);
    expect(journalCard).toBeDefined();
    act(() => { journalCard?.props.onPress?.(); });
    expect(mockPush).toHaveBeenCalledWith('/training-journal');
  });

  it.each([
    ['DE', deCH as unknown as Record<string, string>],
    ['gsw-CH', gswCH as unknown as Record<string, string>],
    ['FR', fr as unknown as Record<string, string>],
    ['IT', itLocale as unknown as Record<string, string>],
    ['EN', en as unknown as Record<string, string>],
  ])('zeigt korrekte Übersetzung (%s) ohne rohe Keys', (_label, labels) => {
    const node = render(labels);
    const s = allStrings(node).filter((x) => x !== 'SPARTEN_LISTE');
    expect(s).toContain(labels['training.journal']);
    expect(s).toContain(labels['training.journalSub']);
    const rawKeys = s.filter((x) => /^[a-z]+\.(?:[a-zA-Z0-9]+\.?)+$/.test(x));
    expect(rawKeys).toEqual([]);
  });
});

describe('Training-Tab — überarbeitete Darstellung ohne neue Geschäftslogik', () => {
  beforeEach(() => { mockPush.mockReset(); });

  it.each([
    ['Timer', 'training.startTimer', '/unit/timer'],
    ['Dokumentation', 'training.document', '/unit/document'],
    ['Journal', 'training.journal', '/training-journal'],
  ])('behält die Navigation für %s bei', (_name, key, route) => {
    const labels = deCH as unknown as Record<string, string>;
    const node = render(labels);
    const card = cardContaining(node, labels[key]);
    expect(card).toBeDefined();
    act(() => { card?.props.onPress?.(); });
    expect(mockPush).toHaveBeenCalledWith(route);
  });

  it('bietet den Timer-Hinweis übersetzt und die drei Aktionskarten als Buttons an', () => {
    const labels = deCH as unknown as Record<string, string>;
    const node = render(labels);
    expect(allStrings(node)).toContain(labels['training.timerHint']);
    // React Native's Pressable may expose several renderer nodes per single button.
    // Count distinct visible actions, not testID occurrences in the Fiber tree.
    expect(pressableTexts(node)).toHaveLength(3);
    for (const key of ['training.startTimer', 'training.document', 'training.journal']) {
      const accessible = cards(node).some((card) =>
        textOf(card).includes(labels[key]) &&
        (card as unknown as { props: { accessibilityRole?: string } }).props.accessibilityRole === 'button');
      expect(accessible).toBe(true);
    }
  });

  it('öffnet die Trainingsstatistik über ihren eigenen Button', () => {
    const labels = deCH as unknown as Record<string, string>;
    const node = render(labels);
    const stats = node.root.findAll((n) => n.props.accessibilityLabel === labels['training.stats'])[0];
    expect(stats).toBeDefined();
    act(() => { stats.props.onPress?.(); });
    expect(mockPush).toHaveBeenCalledWith('/unit/stats');
  });
});

describe('Training-Tab — Sparten-Liste', () => {
  beforeEach(() => { mockPush.mockReset(); mockDragChange = undefined; });

  it('zeigt die Sparten-Liste statt der früheren Einzelkarten Fährten/Mantrailing', () => {
    const node = render(deCH as unknown as Record<string, string>);
    expect(node.root.findAll((n) => n.props.testID === 'spartenList').length).toBeGreaterThan(0);
    expect(cardContaining(node, deCH['training.faehrteGps'])).toBeUndefined();
    expect(cardContaining(node, deCH['mantrail.entryTitle'])).toBeUndefined();
  });

  it('sperrt das Scrollen, solange eine Sparte gezogen wird', () => {
    const node = render(deCH as unknown as Record<string, string>);
    const { ScrollView } = jest.requireActual('react-native');
    const scroll = () => node.root.findByType(ScrollView);
    expect(scroll().props.scrollEnabled).toBe(true);
    act(() => { mockDragChange?.(true); });
    expect(scroll().props.scrollEnabled).toBe(false);
    act(() => { mockDragChange?.(false); });
    expect(scroll().props.scrollEnabled).toBe(true);
  });
});
