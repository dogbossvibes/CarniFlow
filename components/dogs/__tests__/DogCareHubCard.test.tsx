import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { Text } from 'react-native';
import { DogCareHubCard, type DogCareHubState } from '../DogCareHubCard';

jest.mock('@/i18n', () => ({ useT: () => ({ t: (k: string, p?: Record<string, unknown>) => (p ? `${k}:${JSON.stringify(p)}` : k) }) }));
jest.mock('@/i18n/format', () => ({ formatDate: (d: Date) => d.toISOString().slice(0, 10) }));
jest.mock('@expo/vector-icons', () => ({ Ionicons: 'Icon' }));
jest.mock('@/features/help/guideShare/GuideEntryCard', () => ({ GuideEntryCard: () => null }));

let view: ReactTestRenderer;
const handlers = () => ({ onStart: jest.fn(), onOpenSheet: jest.fn(), onOpenEmergency: jest.fn(), onOpenShares: jest.fn() });
const render = (state: Partial<DogCareHubState>, h = handlers()) => {
  act(() => { view = TestRenderer.create(<DogCareHubCard state={{ loading: false, error: false, care: null, emergencyActive: false, ...state }} {...h} />); });
  return h;
};
const texts = () => view.root.findAllByType(Text).map(n => [n.props.children].flat().join(''));
const press = (label: string) => act(() => view.root.findAll(n => typeof n.props.onPress === 'function' && String(n.props.accessibilityLabel ?? '').startsWith(label))[0].props.onPress());
const grant = (over = {}) => ({ id: 'g', personName: 'Lisa', role: 'caregiver', startsAt: '2026-12-11T00:00:00.000Z', expiresAt: '2026-12-14T00:00:00.000Z', status: 'active', ...over }) as never;

describe('DogCareHubCard (Betreuung im Hundeprofil, 09.12.2026)', () => {
  test('zugeklappt nur eine Zeile: niemand betreut', () => {
    render({});
    expect(texts()).toEqual(['careHub.title', 'careHub.none']);
  });

  test('zeigt laufende Betreuung mit Enddatum', () => {
    render({ care: grant() });
    expect(texts()).toContain('careHub.activeUntil:{"name":"Lisa","date":"2026-12-14"}');
  });

  test('geplante Betreuung und Ladefehler werden ehrlich angezeigt', () => {
    render({ care: grant({ status: 'future' }) });
    expect(texts()).toContain('careHub.planned:{"name":"Lisa","date":"2026-12-11"}');
    render({ error: true });
    expect(texts()).toContain('careHub.unavailable');
  });

  test('aufgeklappt führen die Knöpfe zu den bestehenden Bildschirmen', () => {
    const h = render({ care: grant(), emergencyActive: true });
    press('careHub.title');
    expect(texts()).toContain('careHub.emergencyActive');
    press('careHub.start'); expect(h.onStart).toHaveBeenCalledTimes(1);
    press('careHub.sheet'); expect(h.onOpenSheet).toHaveBeenCalledTimes(1);
    press('emergency.open'); expect(h.onOpenEmergency).toHaveBeenCalledTimes(1);
    press('careHub.allShares'); expect(h.onOpenShares).toHaveBeenCalledTimes(1);
  });

  test('vom Hundeprofil gesteuert: Tippen meldet nur onToggle, offen nur mit expanded', () => {
    const onToggle = jest.fn();
    const h = handlers();
    const state = { loading: false, error: false, care: null, emergencyActive: false };
    act(() => { view = TestRenderer.create(<DogCareHubCard state={state} {...h} expanded={false} onToggle={onToggle} />); });
    press('careHub.title');
    expect(onToggle).toHaveBeenCalledTimes(1);
    expect(texts()).toEqual(['careHub.title', 'careHub.none']);
    act(() => { view.update(<DogCareHubCard state={state} {...h} expanded onToggle={onToggle} />); });
    expect(texts()).toContain('careHub.start');
    act(() => { view.update(<DogCareHubCard state={state} {...h} expanded={false} onToggle={onToggle} />); });
    expect(texts()).not.toContain('careHub.start');
  });
  test('Vor der Abgabe: fehlende Punkte führen zur richtigen Stelle (11.12.2026)', () => {
    const h = handlers();
    const onOpenHealth = jest.fn();
    act(() => { view = TestRenderer.create(<DogCareHubCard state={{ loading: false, error: false, care: null, emergencyActive: false, prep: { sheetFilled: false, activeMeds: 2 } }} {...h} onOpenHealth={onOpenHealth} />); });
    press('careHub.title');
    expect(texts()).toEqual(expect.arrayContaining(['careHub.prepTitle', 'careHub.prepSheetTodo', 'careHub.prepEmergencyTodo', 'careHub.prepMeds:{"count":2}']));
    press('careHub.prepSheetTodo'); expect(h.onOpenSheet).toHaveBeenCalledTimes(1);
    press('careHub.prepEmergencyTodo'); expect(h.onOpenEmergency).toHaveBeenCalledTimes(1);
    press('careHub.prepMeds'); expect(onOpenHealth).toHaveBeenCalledTimes(1);
  });

  test('Vor der Abgabe: Erledigtes abgehakt, Unbekanntes weggelassen, bei laufender Betreuung ausgeblendet', () => {
    render({ emergencyActive: true, prep: { sheetFilled: true, activeMeds: 0 } });
    press('careHub.title');
    expect(texts()).toEqual(expect.arrayContaining(['careHub.prepSheetDone', 'careHub.prepEmergencyDone']));
    expect(texts().some(x => x.startsWith('careHub.prepMeds'))).toBe(false);
    render({ prep: { sheetFilled: null, activeMeds: null } });
    press('careHub.title');
    expect(texts()).not.toContain('careHub.prepSheetTodo');
    expect(texts()).toContain('careHub.prepEmergencyTodo');
    render({ care: grant(), prep: { sheetFilled: false, activeMeds: 1 } });
    press('careHub.title');
    expect(texts()).not.toContain('careHub.prepTitle');
    render({ error: true, prep: { sheetFilled: false, activeMeds: 1 } });
    press('careHub.title');
    expect(texts()).not.toContain('careHub.prepTitle');
  });
});
