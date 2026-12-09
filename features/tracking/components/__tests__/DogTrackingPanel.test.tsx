import React from 'react';
import { Alert } from 'react-native';
import TestRenderer, { act } from 'react-test-renderer';
import { DogTrackingPanel } from '../DogTrackingPanel';
import { TrackResumeCta } from '../TrackResumeCta';
import { TrackColorPicker } from '@/components/dogs/TrackColorPicker';

const mockGetTracks = jest.fn(), mockRemote = jest.fn(), mockUpdate = jest.fn(), mockRefresh = jest.fn(), mockPush = jest.fn();
let mockDog: Record<string, unknown> | null = { id: 'd', owner_id: 'u', track_overlay_color_key: 'violet' };
let mockActive: Record<string, unknown> | null = null;
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush }), useFocusEffect: (cb: () => void) => { const React = jest.requireActual('react'); React.useEffect(cb, [cb]); } }));
jest.mock('@expo/vector-icons', () => ({ Ionicons: () => null }));
jest.mock('@/i18n', () => ({ useT: () => ({ t: (k: string) => k, locale: 'de-CH' }) }));
jest.mock('@/features/tracking/hooks/useDogTrackColor', () => ({ useDogTrackColor: () => ({ dog: mockDog, color: '#A78BFA', colorKey: 'violet', storedKey: 'violet', loading: false, refresh: mockRefresh }) }));
const mockTrackSettings = { settings: { indication: 'down', handlerDistanceM: 10 }, loaded: true, userId: 'owner-1', reload: async () => {} };
jest.mock('@/features/tracking/hooks/useDogTrackSettings', () => ({ useDogTrackSettings: () => mockTrackSettings }));
jest.mock('@/features/tracking/hooks/useActiveFaehrte', () => ({ useDogActiveFaehrte: () => mockActive }));
jest.mock('@/features/tracking/services/dogTrackRecoveryService', () => ({ getDogRecoveryTracks: (...a: unknown[]) => mockGetTracks(...a) }));
jest.mock('@/features/tracking/services/trackService', () => ({ getTrackSessionById: (...a: unknown[]) => mockRemote(...a) }));
jest.mock('@/services/dogs', () => ({ updateDog: (...a: unknown[]) => mockUpdate(...a) }));
jest.mock('../TrackResumeCta', () => ({ TrackResumeCta: () => null }));
jest.mock('../ActiveFaehrteCard', () => ({ ActiveFaehrteCard: () => null }));
let view: any;
const pressToggle = async () => { await act(async () => { view.root.findAll((n: any) => n.props.testID === 'dog-tracking-toggle' && typeof n.props.onPress === 'function')[0].props.onPress(); }); };
// Standard: Panel aufgeklappt, damit die bestehenden Inhaltsprüfungen unverändert gelten.
const mount = async (open = true) => { await act(async () => { view = TestRenderer.create(<DogTrackingPanel userId="u" dogId="d" dogName="Malu" />); }); if (open) await pressToggle(); };
beforeEach(() => {
  jest.clearAllMocks(); mockActive = null; mockDog = { id: 'd', owner_id: 'u', track_overlay_color_key: 'violet' };
  mockGetTracks.mockResolvedValue([{ id: 's', date: '2026-10-08', cancelled: true }]);
  mockRemote.mockResolvedValue({ data: null }); mockUpdate.mockResolvedValue({ data: mockDog, error: null });
  mockRefresh.mockResolvedValue(undefined); jest.spyOn(Alert, 'alert').mockImplementation(() => {});
});
afterEach(() => { if (view) act(() => view.unmount()); jest.restoreAllMocks(); });
const byTestId = (id: string) => view.root.findAll((n: any) => n.props.testID === id && typeof n.props.onPress === 'function')[0];
const expandCancelled = async () => { await act(async () => { byTestId('dog-cancelled-toggle').props.onPress(); }); };
it('abgebrochene Fährten sind eingeklappt; nach Aufklappen Recovery der Original-Fährte, an Konto und Hund gebunden', async () => {
  await mount(); expect(mockGetTracks).toHaveBeenCalledWith('u', 'd');
  expect(view.root.findAllByType(TrackResumeCta)).toHaveLength(0);
  expect(byTestId('dog-cancelled-toggle').props.accessibilityState).toEqual({ expanded: false });
  expect(mockRemote).not.toHaveBeenCalled();
  await expandCancelled();
  expect(byTestId('dog-cancelled-toggle').props.accessibilityState).toEqual({ expanded: true });
  expect(view.root.findByType(TrackResumeCta).props).toMatchObject({ sessionId: 's', dogId: 'd', userId: 'u', hasRemoteSearchRun: false });
});
it('blocks recovery for a remotely completed search', async () => {
  mockRemote.mockResolvedValue({ data: { id: 's', dog_id: 'd', owner_id: 'u', runs: [{ ended_at: '2026-10-08' }] } });
  await mount(); await expandCancelled(); expect(view.root.findAllByType(TrackResumeCta)).toHaveLength(0);
});
it('retains offline recovery when the server is unavailable', async () => {
  mockRemote.mockRejectedValue(new Error('offline')); await mount(); await expandCancelled();
  expect(view.root.findByType(TrackResumeCta).props.sessionId).toBe('s');
});
const openColors = () => { const btn = view.root.findAll((n: any) => n.props.testID === 'dog-track-color-toggle')[0]; act(() => btn.props.onPress()); };
it('saves only the color field and refreshes the confirmed server value', async () => {
  await mount(); openColors(); await act(async () => { await view.root.findByType(TrackColorPicker).props.onChange('orange'); });
  expect(mockUpdate).toHaveBeenCalledWith('d', { track_overlay_color_key: 'orange' }); expect(mockRefresh).toHaveBeenCalledTimes(1);
});
it('does not pretend a failed color save succeeded', async () => {
  mockUpdate.mockResolvedValue({ error: new Error('offline') }); await mount(); openColors();
  await act(async () => { await view.root.findByType(TrackColorPicker).props.onChange('orange'); });
  expect(mockRefresh).not.toHaveBeenCalled(); expect(Alert.alert).toHaveBeenCalled();
  expect(view.root.findByType(TrackColorPicker).props.value).toBe('violet');
});
it('keeps color selection visible but disabled if the required server field is absent', async () => {
  mockDog = { id: 'd', owner_id: 'u' }; await mount(); openColors();
  expect(view.root.findByType(TrackColorPicker).props.disabled).toBe(true);
  await act(async () => { await view.root.findByType(TrackColorPicker).props.onChange('orange'); });
  expect(mockUpdate).not.toHaveBeenCalled();
});
it('ignores a late remote result from a previously selected track', async () => {
  let finish!: (v: unknown) => void;
  mockGetTracks.mockResolvedValue([{ id: 's', date: '2026-10-08' }, { id: 'older', date: '2026-09-01' }]);
  mockRemote.mockImplementation((id: string) => id === 's' ? new Promise(resolve => { finish = resolve; }) : Promise.resolve({ data: null }));
  await mount();
  act(() => view.root.findAll((n: any) => n.props.testID === 'dog-recovery-choose')[0].props.onPress());
  await act(async () => { view.root.findAll((n: any) => n.props.testID === 'dog-recovery-track-older')[0].props.onPress(); });
  await act(async () => { finish({ data: { id: 's', dog_id: 'd', owner_id: 'u', runs: [{ ended_at: 'done' }] } }); });
  expect(view.root.findByType(TrackResumeCta).props.sessionId).toBe('older');
});

it('a late color save cannot refresh the previous account/dog context', async () => {
  let finish!: (result: unknown) => void;
  mockUpdate.mockImplementation(() => new Promise(resolve => { finish = resolve; }));
  await mount(); openColors();
  let promise!: Promise<boolean>;
  act(() => { promise = view.root.findByType(TrackColorPicker).props.onChange('#ABCDEF'); });
  mockDog = { id: 'other', owner_id: 'other-user', track_overlay_color_key: 'orange' };
  await act(async () => { view.update(<DogTrackingPanel userId="other-user" dogId="other" dogName="Other" />); });
  await act(async () => { finish({ error: null }); await promise; });
  expect(mockUpdate).toHaveBeenCalledWith('d', { track_overlay_color_key: '#ABCDEF' });
  expect(mockRefresh).not.toHaveBeenCalled(); expect(Alert.alert).not.toHaveBeenCalled();
});

it('verlinkt die Fährten-Einstellungen des Hundes mit Kurzübersicht', async () => {
  await act(async () => { view = TestRenderer.create(<DogTrackingPanel userId="owner-1" dogId="dog-1" dogName="Aron" />); });
  await pressToggle();
  const link = view.root.find((n: any) => n.props?.testID === 'dog-track-settings-link' && typeof n.props.onPress === 'function');
  const shown = view.root.findAll((n: any) => typeof n.children?.[0] === 'string').map((n: any) => n.children[0]);
  expect(shown).toContain('track.settings.indication.down · 10 m');
  expect(shown).toContain('track.settings.indication.down · 10 m · track.profile.cancelledCount');
  act(() => { link.props.onPress(); });
  expect(mockPush).toHaveBeenCalledWith({ pathname: '/dog-track-settings/[id]', params: { id: 'dog-1', name: 'Aron' } });
});

describe('abgebrochene Fährte «abgeschlossen»', () => {
  const texts = () => view.root.findAll((n: any) => n.type === 'Text').map((n: any) => [].concat(n.props.children).join(''));
  it('nur noch Eintrag «Datum · Abgebrochen» mit Link zur Fährte; keine Karte, kein «Wiederaufnahme prüfen»', async () => {
    mockGetTracks.mockResolvedValue([{ id: 'c', date: '2026-11-27T17:00:00.000Z', cancelled: true, closed: true }]);
    await mount();
    expect(view.root.findAll((n: any) => n.props.testID === 'dog-closed-track-c')).toHaveLength(0);   // eingeklappt
    await expandCancelled();
    expect(view.root.findAllByType(TrackResumeCta)).toHaveLength(0);
    expect(texts()).not.toContain('track.profile.details');
    expect(mockRemote).not.toHaveBeenCalled();   // nichts mehr offen → keine Prüfung
    const row = view.root.findAll((n: any) => n.props.testID === 'dog-closed-track-c' && typeof n.props.onPress === 'function')[0];
    expect(texts()).toContain('27.11.2026 · track.profile.cancelled');
    act(() => row.props.onPress());
    expect(mockPush).toHaveBeenCalledWith('/track/c');
  });
  it('aufgeklappt: noch nicht abgeschlossene Abgebrochene vorausgewählt mit Karte, abgeschlossene nur als Eintrag', async () => {
    mockGetTracks.mockResolvedValue([
      { id: 'c', date: '2026-11-27T17:00:00.000Z', cancelled: true, closed: true },
      { id: 'o', date: '2026-11-20T17:00:00.000Z', cancelled: true, closed: false },
    ]);
    await mount();
    expect(texts()).toContain('track.profile.cancelledToggle (2)');
    expect(texts()).toContain('track.profile.noOpen');
    await expandCancelled();
    expect(view.root.findByType(TrackResumeCta).props.sessionId).toBe('o');
    expect(texts()).toContain('track.profile.details');
    expect(view.root.findAll((n: any) => n.props.testID === 'dog-closed-track-c').length).toBeGreaterThan(0);
  });
  it('offene (nicht abgebrochene) Fährte bleibt direkt sichtbar und vorausgewählt; Abgebrochene eingeklappt daneben', async () => {
    mockGetTracks.mockResolvedValue([
      { id: 'x', date: '2026-11-27T17:00:00.000Z', cancelled: true, closed: false },
      { id: 'r', date: '2026-11-20T17:00:00.000Z', cancelled: false, closed: false },
    ]);
    await mount();
    expect(view.root.findByType(TrackResumeCta).props.sessionId).toBe('r');
    expect(texts()).not.toContain('track.profile.noOpen');
    expect(texts()).toContain('track.profile.cancelledToggle (1)');
    expect(view.root.findAll((n: any) => n.props.testID === 'dog-recovery-track-x')).toHaveLength(0);
    await expandCancelled();
    expect(view.root.findAll((n: any) => n.props.testID === 'dog-recovery-track-x').length).toBeGreaterThan(0);
    expect(view.root.findAllByType(TrackResumeCta)).toHaveLength(1);   // nur die ausgewählte offene
  });
  it('zuklappen versteckt die Karte wieder, nichts wird geschrieben', async () => {
    await mount(); await expandCancelled();
    expect(view.root.findAllByType(TrackResumeCta)).toHaveLength(1);
    await expandCancelled();
    expect(view.root.findAllByType(TrackResumeCta)).toHaveLength(0);
    expect(mockUpdate).not.toHaveBeenCalled();
  });
  it('nach «Abschliessen» lädt das Profil die Liste neu, Bereich bleibt aufgeklappt', async () => {
    await mount(); await expandCancelled();
    expect(mockGetTracks).toHaveBeenCalledTimes(1);
    mockGetTracks.mockResolvedValue([{ id: 's', date: '2026-10-08', cancelled: true, closed: true }]);
    await act(async () => { view.root.findByType(TrackResumeCta).props.onClosed(); });
    expect(mockGetTracks).toHaveBeenCalledTimes(2);
    expect(view.root.findAllByType(TrackResumeCta)).toHaveLength(0);
    expect(view.root.findAll((n: any) => n.props.testID === 'dog-closed-track-s').length).toBeGreaterThan(0);
  });
});

describe('einklappbarer Fährten-Bereich (2026-12-09)', () => {
  const ids = (id: string) => view.root.findAll((n: any) => n.props.testID === id);
  it('standardmässig eingeklappt: nur Kopfzeile mit Zusammenfassung, Inhalt erst nach Tippen', async () => {
    await mount(false);
    expect(ids('dog-tracking-toggle')[0].props.accessibilityState).toEqual({ expanded: false });
    expect(ids('dog-tracking-body')).toHaveLength(0);
    expect(ids('dog-track-settings-link')).toHaveLength(0);
    expect(ids('dog-cancelled-toggle')).toHaveLength(0);
    await pressToggle();
    expect(ids('dog-tracking-toggle')[0].props.accessibilityState).toEqual({ expanded: true });
    expect(ids('dog-track-settings-link').length).toBeGreaterThan(0);
    await pressToggle();
    expect(ids('dog-tracking-body')).toHaveLength(0);
    expect(mockUpdate).not.toHaveBeenCalled();
  });
  it('offen gespeicherte Fährte bleibt eingeklappt direkt fortsetzbar (nicht doppelt beim Aufklappen)', async () => {
    mockGetTracks.mockResolvedValue([{ id: 'r', date: '2026-11-20T17:00:00.000Z', cancelled: false }]);
    await mount(false);
    expect(ids('dog-tracking-collapsed-resume').length).toBeGreaterThan(0);
    expect(view.root.findByType(TrackResumeCta).props).toMatchObject({ sessionId: 'r', dogId: 'd', userId: 'u' });
    await pressToggle();
    expect(ids('dog-tracking-collapsed-resume')).toHaveLength(0);
    expect(view.root.findAllByType(TrackResumeCta)).toHaveLength(1);
  });
  it('nur abgebrochene Fährten: eingeklappt kein Fortsetzen-Knopf', async () => {
    await mount(false);
    expect(ids('dog-tracking-collapsed-resume')).toHaveLength(0);
    expect(view.root.findAllByType(TrackResumeCta)).toHaveLength(0);
  });
  it('laufende Fährte bleibt eingeklappt sichtbar', async () => {
    const { ActiveFaehrteCard } = jest.requireMock('../ActiveFaehrteCard');
    mockActive = { sessionId: 'live', dogId: 'd', status: 'resting' };
    await mount(false);
    expect(view.root.findAllByType(ActiveFaehrteCard)).toHaveLength(1);
    await pressToggle();
    expect(view.root.findAllByType(ActiveFaehrteCard)).toHaveLength(1);
  });
  it('gesteuert vom Hundeprofil: Tippen meldet onToggle, expanded bestimmt die Anzeige', async () => {
    const onToggle = jest.fn();
    await act(async () => { view = TestRenderer.create(<DogTrackingPanel userId="u" dogId="d" dogName="Malu" expanded={false} onToggle={onToggle} />); });
    await pressToggle();
    expect(onToggle).toHaveBeenCalledTimes(1);
    expect(ids('dog-tracking-body')).toHaveLength(0);
    await act(async () => { view.update(<DogTrackingPanel userId="u" dogId="d" dogName="Malu" expanded onToggle={onToggle} />); });
    expect(ids('dog-tracking-body').length).toBeGreaterThan(0);
  });
});
