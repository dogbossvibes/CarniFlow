import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { Text } from 'react-native';

// Offline-Karten: NEWBIE speichert höchstens 1 Gebiet (Entscheid der Nutzerin 2026-12-08).
// Bestehende Gebiete bleiben sichtbar, fortsetzbar und löschbar; gesperrt ist nur ein weiteres.

const mockPush = jest.fn();
jest.mock('expo-router', () => ({ useRouter: () => ({ push: mockPush }) }));
jest.mock('@expo/vector-icons', () => ({ Ionicons: 'Ionicons' }));
jest.mock('react-native-safe-area-context', () => {
  const { View } = jest.requireActual('react-native');
  return { SafeAreaView: View };
});
jest.mock('expo-crypto', () => ({ randomUUID: () => 'r-new' }));
jest.mock('expo-keep-awake', () => ({ activateKeepAwakeAsync: jest.fn(async () => undefined), deactivateKeepAwake: jest.fn() }));
jest.mock('react-i18next', () => ({ useTranslation: () => ({ t: (k: string) => k }) }));
jest.mock('@/components/tracking/TrackMap', () => ({ MAPS_AVAILABLE: false, RNMaps: null }));
jest.mock('@/features/contacts/ContactScreenHeader', () => ({ ContactScreenHeader: () => null }));
jest.mock('@/components/ui/AnyvoButton', () => {
  const { Text: T, TouchableOpacity } = jest.requireActual('react-native');
  return { AnyvoButton: ({ label, onPress, disabled }: any) => <TouchableOpacity onPress={onPress} disabled={disabled}><T>{label}</T></TouchableOpacity> };
});
jest.mock('../i18n', () => ({ OFFLINE_MAPS_NS: 'offlineMaps' }));
jest.mock('../storage', () => ({ expoTileFs: { freeBytes: async () => 10_000_000_000 }, sourceCachePath: () => 'file:///tiles/' }));
const mockDownload = jest.fn(async (_i?: unknown) => ({ outcome: 'complete' }));
jest.mock('../downloader', () => ({
  planRegion: () => ({ ok: true, tileCount: 10, estimatedBytes: 1000, minZoom: 10, maxZoom: 16 }),
  downloadRegion: (i: unknown) => mockDownload(i),
  deleteRegionTiles: jest.fn(async () => undefined),
}));
let mockRegions: unknown[] = [];
jest.mock('../regions', () => ({
  OFFLINE_MAPS_MAX_BYTES: 500 * 1024 * 1024, OFFLINE_REGIONS_MAX: 20,
  useOfflineRegions: () => mockRegions,
  loadOfflineRegions: async () => mockRegions,
  saveOfflineRegions: jest.fn(async () => undefined),
  upsertOfflineRegion: jest.fn(async () => undefined),
  usedBytes: () => 0,
}));
let mockIsPro = false;
jest.mock('@/hooks/useCapabilities', () => ({ useCapabilities: () => ({ isPro: mockIsPro, loading: false }) }));

import OfflineMapsScreen from '../OfflineMapsScreen';

const region = { id: 'r1', name: 'Gebiet 1', sourceId: 'basemap-de', bounds: { north: 1, south: 0, east: 1, west: 0 }, minZoom: 10, maxZoom: 16,
  tileCount: 10, downloadedTiles: 10, bytes: 1000, status: 'complete', createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z' };
const texts = (r: ReactTestRenderer) => r.root.findAllByType(Text).map(n => n.props.children).flat().filter((x: unknown) => typeof x === 'string') as string[];
const press = (r: ReactTestRenderer, label: string) => {
  const n = r.root.findAll(x => typeof x.props.onPress === 'function' && x.findAllByType(Text).some(tx => tx.props.children === label))[0];
  if (!n) throw new Error(`Knopf fehlt: ${label}`);
  return act(async () => { await n.props.onPress(); });
};
const render = async () => {
  let r!: ReactTestRenderer;
  await act(async () => { r = TestRenderer.create(<OfflineMapsScreen />); });
  await act(async () => { for (let i = 0; i < 5; i++) await Promise.resolve(); });
  return r;
};

beforeEach(() => { jest.clearAllMocks(); mockRegions = []; mockIsPro = false; });

it('Newbie ohne Gebiet: darf das erste Gebiet laden', async () => {
  const r = await render();
  expect(texts(r)).toContain('download');
  expect(texts(r)).not.toContain('newbieLimit');
  await press(r, 'download');
  expect(mockDownload).toHaveBeenCalled();
  r.unmount();
});

it('Newbie mit einem Gebiet: kein weiteres, Weg zu Active; das Gebiet bleibt in der Liste', async () => {
  mockRegions = [region];
  const r = await render();
  expect(texts(r)).toContain('newbieLimit');
  expect(texts(r)).not.toContain('download');
  expect(texts(r)).toContain('Gebiet 1');
  await press(r, 'newbieUpgrade');
  expect(mockPush).toHaveBeenCalledWith('/premium');
  expect(mockDownload).not.toHaveBeenCalled();
  r.unmount();
});

it('Active: beliebig viele Gebiete', async () => {
  mockIsPro = true;
  mockRegions = [region, { ...region, id: 'r2', name: 'Gebiet 2' }];
  const r = await render();
  expect(texts(r)).toContain('download');
  expect(texts(r)).not.toContain('newbieLimit');
  r.unmount();
});
