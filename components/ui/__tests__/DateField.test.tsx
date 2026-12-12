import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { Keyboard, Platform } from 'react-native';
import { DateField } from '@/components/ui/DateField';

// Datum: Schnellwahl-Chips + eigener Monatskalender (Entscheid 12.12.2026), gleich auf iOS
// und Android. Zeit: weiterhin der native Picker.

const mockOpen = jest.fn();
jest.mock('@react-native-community/datetimepicker', () => ({
  __esModule: true,
  default: 'DateTimePicker',
  DateTimePickerAndroid: { open: (...a: unknown[]) => mockOpen(...a) },
}));

jest.mock('@expo/vector-icons', () => ({ Ionicons: 'Ionicons' }));

jest.mock('@/i18n', () => ({
  useT: () => ({ t: (k: string) => k, locale: 'de' }),
}));

type TestInstance = {
  props: Record<string, any>;
  findAll: (predicate: (n: TestInstance) => boolean) => TestInstance[];
};

const NOW = new Date(2026, 11, 12, 18, 30); // Sa, 12.12.2026

function byId(node: ReactTestRenderer, id: string): TestInstance | undefined {
  return (node.root as unknown as TestInstance).findAll(n => n.props.testID === id && typeof n.props.onPress === 'function')[0];
}
function texts(node: ReactTestRenderer): string[] {
  return (node.root as unknown as TestInstance).findAll(n => typeof n.props.children === 'string').map(n => n.props.children as string);
}
function render(props: Partial<React.ComponentProps<typeof DateField>> = {}) {
  let node!: ReactTestRenderer;
  act(() => {
    node = TestRenderer.create(<DateField value={null} onChange={jest.fn()} {...props} />);
  });
  return node;
}

beforeEach(() => { jest.useFakeTimers({ now: NOW, doNotFake: ['nextTick', 'setImmediate'] }); mockOpen.mockClear(); });
afterEach(() => { jest.useRealTimers(); jest.restoreAllMocks(); });

describe('DateField — Schnellwahl', () => {
  it('zeigt bei Vergangenheitsfeldern Heute/Gestern/Vorgestern und setzt den Tag mit einem Tipp', () => {
    const changed = jest.fn();
    const node = render({ onChange: changed, maximumDate: new Date() });
    expect(byId(node, 'date-quick-today')).toBeDefined();
    expect(byId(node, 'date-quick-tomorrow')).toBeUndefined();
    act(() => byId(node, 'date-quick-yesterday')!.props.onPress());
    const picked: Date = changed.mock.calls[0][0];
    expect([picked.getFullYear(), picked.getMonth(), picked.getDate()]).toEqual([2026, 11, 11]);
  });

  it('behält beim Wechsel des Tages die Uhrzeit des bisherigen Werts', () => {
    const changed = jest.fn();
    const value = new Date(2026, 11, 3, 7, 45, 12);
    const node = render({ value, onChange: changed, maximumDate: new Date() });
    act(() => byId(node, 'date-quick-today')!.props.onPress());
    const picked: Date = changed.mock.calls[0][0];
    expect([picked.getDate(), picked.getHours(), picked.getMinutes(), picked.getSeconds()]).toEqual([12, 7, 45, 12]);
    expect(value.getDate()).toBe(3); // Ausgangswert nicht verändert
  });

  it('zeigt bei Feldern mit nur Untergrenze Heute/Morgen', () => {
    const node = render({ minimumDate: new Date() });
    expect(byId(node, 'date-quick-tomorrow')).toBeDefined();
    expect(byId(node, 'date-quick-yesterday')).toBeUndefined();
  });

  it('blendet Chips ausserhalb der Grenzen aus', () => {
    const node = render({ minimumDate: new Date(2026, 11, 11), maximumDate: new Date() });
    expect(byId(node, 'date-quick-dayBefore')).toBeUndefined();
    expect(byId(node, 'date-quick-yesterday')).toBeDefined();
  });

  it('quick="none" zeigt nur das Feld und öffnet ohne Wert die Jahresauswahl', () => {
    const node = render({ quick: 'none', maximumDate: new Date() });
    expect(byId(node, 'date-quick-today')).toBeUndefined();
    act(() => byId(node, 'date-field')!.props.onPress());
    expect(byId(node, 'date-year-2026')).toBeDefined();
    expect(byId(node, 'date-year-2027')!.props.disabled).toBe(true);
  });

  it('zeigt den Platzhalter, solange nichts gewählt ist', () => {
    const node = render({ placeholder: 'Kein Termin', minimumDate: new Date() });
    expect(texts(node)).toContain('Kein Termin');
  });
});

describe('DateField — Kalender', () => {
  it('öffnet unter dem Feld, schliesst die Tastatur und übernimmt einen Tag', () => {
    const dismiss = jest.spyOn(Keyboard, 'dismiss').mockImplementation(() => {});
    const changed = jest.fn();
    const node = render({ onChange: changed, maximumDate: new Date() });
    act(() => byId(node, 'date-field')!.props.onPress());
    expect(dismiss).toHaveBeenCalled();
    expect(changed).not.toHaveBeenCalled();
    expect(byId(node, 'date-day-12')!.props.disabled).toBe(false);
    expect(byId(node, 'date-day-13')!.props.disabled).toBe(true); // Zukunft gesperrt
    expect(byId(node, 'date-calendar-next')!.props.disabled).toBe(true);
    act(() => byId(node, 'date-day-8')!.props.onPress());
    const picked: Date = changed.mock.calls[0][0];
    expect([picked.getMonth(), picked.getDate()]).toEqual([11, 8]);
    expect(byId(node, 'date-day-8')).toBeUndefined(); // wieder zu
  });

  it('springt über Jahr und Monat zu alten Daten (Geburtsdatum)', () => {
    const changed = jest.fn();
    const node = render({ quick: 'none', onChange: changed, maximumDate: new Date() });
    act(() => byId(node, 'date-field')!.props.onPress());
    act(() => byId(node, 'date-calendar-prev')!.props.onPress()); // 2004–2015
    act(() => byId(node, 'date-year-2015')!.props.onPress());
    act(() => byId(node, 'date-month-3')!.props.onPress()); // April
    act(() => byId(node, 'date-day-20')!.props.onPress());
    const picked: Date = changed.mock.calls[0][0];
    expect([picked.getFullYear(), picked.getMonth(), picked.getDate()]).toEqual([2015, 3, 20]);
  });

  it('öffnet bei vorhandenem Wert dessen Monat, auch weit zurück', () => {
    const node = render({ value: new Date(2010, 4, 6), quick: 'none' });
    act(() => byId(node, 'date-field')!.props.onPress());
    expect(texts(node).join(' ')).toMatch(/Mai 2010/);
    expect(byId(node, 'date-day-31')).toBeDefined();
  });

  it('Löschen ist eigenes Ziel und öffnet keinen Kalender', () => {
    const clear = jest.fn();
    const changed = jest.fn();
    const node = render({ value: new Date(2026, 11, 1), onClear: clear, onChange: changed, label: 'Ende' });
    const btn = (node.root as unknown as TestInstance).findAll(n => n.props.accessibilityRole === 'button' && String(n.props.accessibilityLabel).startsWith('common.delete'))[0];
    expect(btn.props.accessibilityLabel).toBe('common.delete: Ende: 01.12.2026');
    act(() => btn.props.onPress({ stopPropagation: () => {} }));
    expect(clear).toHaveBeenCalledTimes(1);
    expect(changed).not.toHaveBeenCalled();
    expect(byId(node, 'date-day-1')).toBeUndefined();
  });
});

describe('DateField — Zeit bleibt nativ', () => {
  const realOS = Platform.OS;
  afterEach(() => { Platform.OS = realOS; });

  it('Android: Uhr-Dialog mit display default', () => {
    Platform.OS = 'android';
    const node = render({ mode: 'time' });
    act(() => byId(node, 'date-field')!.props.onPress());
    expect(mockOpen.mock.calls[0][0]).toEqual(expect.objectContaining({ mode: 'time', display: 'default' }));
  });

  it('iOS: Walze unter dem Feld, Grenzen unverändert durchgereicht', () => {
    Platform.OS = 'ios';
    const node = render({ mode: 'time' });
    act(() => byId(node, 'date-field')!.props.onPress());
    const picker = node.root.findByType('DateTimePicker' as never);
    expect(picker.props.mode).toBe('time');
    expect(picker.props.maximumDate).toBeUndefined();
  });

  it.each(['ios', 'android'] as const)('schliesst auf %s zuerst die Tastatur', os => {
    Platform.OS = os;
    const dismiss = jest.spyOn(Keyboard, 'dismiss').mockImplementation(() => {});
    const node = render({ mode: 'time' });
    act(() => byId(node, 'date-field')!.props.onPress());
    expect(dismiss).toHaveBeenCalled();
    if (os === 'android') expect(dismiss.mock.invocationCallOrder.at(-1)).toBeLessThan(mockOpen.mock.invocationCallOrder.at(-1)!);
  });
});

describe('DateField mit ungültigem Datum (Review Charge 56)', () => {
  it('stürzt bei Invalid Date nicht ab und zeigt das Feld wie leer', () => {
    jest.useFakeTimers().setSystemTime(NOW);
    const onChange = jest.fn();
    let node!: ReactTestRenderer;
    expect(() => { node = render({ value: new Date(Number.NaN), onChange, maximumDate: new Date('x') }); }).not.toThrow();
    expect(texts(node).some(t => t.includes('NaN'))).toBe(false);
    expect(onChange).not.toHaveBeenCalled();
    jest.useRealTimers();
  });

  it('Zeitfeld stürzt bei Invalid Date ebenfalls nicht ab', () => {
    expect(() => render({ mode: 'time', value: new Date(Number.NaN) })).not.toThrow();
  });
});
