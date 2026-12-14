import React, { useState } from 'react';
import renderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { AddressInput } from '../AddressInput';
import { MapPlaceSearch } from '../MapPlaceSearch';
import { SuggestionList } from '../SuggestionList';

jest.mock('@expo/vector-icons', () => ({ Ionicons: 'Ionicons' }));
const mockSearch = jest.fn();
jest.mock('@/features/web/geocode', () => ({
  ...jest.requireActual('@/features/web/geocode'),
  searchPlaces: (...a: unknown[]) => mockSearch(...a),
  hasLiveAbroad: () => true,
}));

const WIL = { id: 'ch:1', label: 'Bahnhofstrasse 12', detail: '8196 Wil ZH', lat: 47.6, lng: 8.5, source: 'swisstopo', text: 'Bahnhofstrasse 12, 8196 Wil ZH', kind: 'address' };
const ROS = { id: 'ga:1', label: 'Kirchweg 3', detail: '83026 Rosenheim, Deutschland', lat: 47.8, lng: 12.1, source: 'geoapify', text: 'Kirchweg 3, 83026 Rosenheim', kind: 'address' };

function Form({ initial = '', max, onSave, mode }: { initial?: string; max?: number; onSave?: (v: string) => void; mode?: 'address' | 'locality' }) {
  const [v, setV] = useState(initial);
  onSave?.(v);
  return <AddressInput value={v} onChangeText={setV} maxLength={max} mode={mode} testID="f" />;
}
const input = (r: ReactTestRenderer, id = 'f') => r.root.findAll(n => n.props.testID === id && typeof n.props.onChangeText === 'function' && typeof n.props.onFocus === 'function')[0];
const texts = (r: ReactTestRenderer) => r.root.findAll(n => typeof n.props.children === 'string').map(n => n.props.children as string);

beforeEach(() => { jest.useFakeTimers(); mockSearch.mockReset(); });
afterEach(() => { jest.useRealTimers(); });

describe('AddressInput', () => {
  it('fragt erst nach dem Tippen, nicht für einen gespeicherten Wert', async () => {
    let r!: ReactTestRenderer;
    await act(async () => { r = renderer.create(<Form initial="Bahnhofstrasse 12, Wil" />); });
    await act(async () => { input(r).props.onFocus(); jest.advanceTimersByTime(1000); });
    expect(mockSearch).not.toHaveBeenCalled();
  });

  it('zeigt Vorschläge mit Quelle und übernimmt den Feldtext', async () => {
    mockSearch.mockResolvedValue([WIL, ROS]);
    let saved = '';
    let r!: ReactTestRenderer;
    await act(async () => { r = renderer.create(<Form onSave={v => { saved = v; }} />); });
    await act(async () => { input(r).props.onFocus(); input(r).props.onChangeText('Bahnhofstr 12 Wi'); });
    await act(async () => { jest.advanceTimersByTime(400); });
    expect(mockSearch).toHaveBeenCalledTimes(1);
    expect(mockSearch.mock.calls[0][1]).toMatchObject({ mode: 'address', full: false });
    const t = texts(r);
    expect(t).toContain('Bahnhofstrasse 12');
    expect(t).toContain('83026 Rosenheim, Deutschland');
    expect(t.some(x => x.includes('Geoapify'))).toBe(true);
    await act(async () => { r.root.find(n => n.props.testID === 'address-suggestion-ch:1' && n.props.onPress).props.onPress(); });
    expect(saved).toBe('Bahnhofstrasse 12, 8196 Wil ZH');
    expect(r.root.findAll(n => n.props.testID === 'f-suggestions')).toHaveLength(0);
  });

  it('«so übernehmen» lässt den getippten Text stehen und schliesst die Liste', async () => {
    mockSearch.mockResolvedValue([WIL]);
    let saved = '';
    let r!: ReactTestRenderer;
    await act(async () => { r = renderer.create(<Form onSave={v => { saved = v; }} />); });
    await act(async () => { input(r).props.onFocus(); input(r).props.onChangeText('Waldparkplatz Hof'); });
    await act(async () => { jest.advanceTimersByTime(400); });
    await act(async () => { r.root.find(n => n.props.testID === 'address-keep-typed' && n.props.onPress).props.onPress(); });
    expect(saved).toBe('Waldparkplatz Hof');
    expect(r.root.findAll(n => n.props.testID === 'f-suggestions')).toHaveLength(0);
  });

  it('kürzt nur den Vorschlag, nie einen getippten, längeren Altwert', async () => {
    mockSearch.mockResolvedValue([WIL]);
    let saved = '';
    let r!: ReactTestRenderer;
    const old = 'x'.repeat(30);
    await act(async () => { r = renderer.create(<Form initial={old} max={10} onSave={v => { saved = v; }} />); });
    await act(async () => { input(r).props.onFocus(); input(r).props.onChangeText(`${old}y`); });
    expect(saved).toBe(`${old}y`);
    await act(async () => { jest.advanceTimersByTime(400); });
    await act(async () => { r.root.find(n => n.props.testID === 'address-suggestion-ch:1' && n.props.onPress).props.onPress(); });
    expect(saved).toBe('Bahnhofstr');
  });

  it('Trainerprofil: nur Orte', async () => {
    mockSearch.mockResolvedValue([]);
    let r!: ReactTestRenderer;
    await act(async () => { r = renderer.create(<Form mode="locality" />); });
    await act(async () => { input(r).props.onFocus(); input(r).props.onChangeText('Winterthur'); });
    await act(async () => { jest.advanceTimersByTime(400); });
    expect(mockSearch.mock.calls[0][1]).toMatchObject({ mode: 'locality' });
  });
});

describe('MapPlaceSearch', () => {
  it('springt zum gewählten Ort und leert sich auf Wunsch', async () => {
    mockSearch.mockResolvedValue([WIL]);
    const onPick = jest.fn(), onClear = jest.fn();
    let r!: ReactTestRenderer;
    await act(async () => { r = renderer.create(<MapPlaceSearch onPick={onPick} onClear={onClear} testID="m" />); });
    await act(async () => { input(r, 'm').props.onFocus(); input(r, 'm').props.onChangeText('Bahnhofstr 12'); });
    await act(async () => { jest.advanceTimersByTime(400); });
    expect(mockSearch.mock.calls[0][1]).toMatchObject({ mode: 'map' });
    await act(async () => { r.root.find(n => n.props.testID === 'address-suggestion-ch:1' && n.props.onPress).props.onPress(); });
    expect(onPick).toHaveBeenCalledWith(WIL);
    expect(input(r, 'm').props.value).toBe('Bahnhofstrasse 12, 8196 Wil ZH');
    await act(async () => { r.root.find(n => n.props.testID === 'm-clear' && n.props.onPress).props.onPress(); });
    expect(onClear).toHaveBeenCalled();
    expect(input(r, 'm').props.value).toBe('');
  });
});

describe('Adresssuche: alte Treffer und Hinweis bei gesperrtem Geoapify', () => {
  it('zeigt nach einem gewählten Vorschlag beim Weitertippen keine alten Treffer', async () => {
    mockSearch.mockResolvedValueOnce([WIL]);
    let r!: ReactTestRenderer;
    await act(async () => { r = renderer.create(<Form />); });
    await act(async () => { input(r).props.onFocus(); input(r).props.onChangeText('Bahnhofstr 12 Wi'); });
    await act(async () => { jest.advanceTimersByTime(400); });
    await act(async () => { r.root.find(n => n.props.testID === 'address-suggestion-ch:1' && n.props.onPress).props.onPress(); });
    // Neue Suche antwortet noch nicht.
    mockSearch.mockReturnValueOnce(new Promise(() => {}));
    await act(async () => { input(r).props.onChangeText('Kirchweg 3 Rosenheim'); });
    expect(r.root.findAll(n => n.props.testID === 'address-suggestion-ch:1')).toHaveLength(0);
    await act(async () => { jest.advanceTimersByTime(400); });
    expect(r.root.findAll(n => n.props.testID === 'address-suggestion-ch:1')).toHaveLength(0);
    // Die Liste zeigt nur «Suche läuft» (Testsprache Englisch), keinen alten Treffer.
    expect(texts(r).some(x => x.startsWith('Searching'))).toBe(true);
    expect(texts(r)).not.toContain('Bahnhofstrasse 12');
  });

  it('SuggestionList: ohne Live-Suche im Ausland steht der Hinweis auf «Suchen»', async () => {
    const t = (k: string) => k;
    let live!: ReactTestRenderer, blocked!: ReactTestRenderer;
    await act(async () => {
      live = renderer.create(<SuggestionList places={[WIL as never]} searching={false} searched="typed" onPick={() => {}} t={t as never} abroadLive />);
      blocked = renderer.create(<SuggestionList places={[WIL as never]} searching={false} searched="typed" onPick={() => {}} t={t as never} abroadLive={false} />);
    });
    expect(texts(live)).not.toContain('moreAbroad');
    expect(texts(blocked)).toContain('moreAbroad');
    // Nichts gefunden: mit gesperrtem Geoapify der Text mit dem Hinweis auf «Suchen».
    let none!: ReactTestRenderer;
    await act(async () => { none = renderer.create(<SuggestionList places={[]} searching={false} searched="typed" onPick={() => {}} t={t as never} abroadLive={false} />); });
    expect(texts(none)).toContain('noHitMore');
  });
});
