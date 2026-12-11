import { forwardRef, useImperativeHandle } from 'react';
import { PixelRatio, Platform } from 'react-native';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { MapSnapshot } from '../share/MapSnapshot';

// Der Rand für fitToCoordinates geht in Punkten an react-native-maps. Die Bibliothek rechnet
// auf Android selbst in Pixel um; ein zweiter Faktor im App-Code macht den Rand grösser als
// die Karte (Befund Review Charge 43).
const mockFit = jest.fn();
let mockReady: (() => void) | undefined;
const mockSnap = jest.fn(async (_o: { format: string }) => '');
const mockBounds = jest.fn(async () => null as unknown);
let mockMapTypes: string[] = [];
jest.mock('@/lib/monitoring', () => ({ captureError: jest.fn() }));

jest.mock('@/components/tracking/TrackMap', () => {
  const React = jest.requireActual('react') as { forwardRef: typeof forwardRef; useImperativeHandle: typeof useImperativeHandle };
  const MapView = React.forwardRef(function MockMapView(props: { onMapReady?: () => void; mapType?: string }, ref) {
    React.useImperativeHandle(ref, () => ({
      fitToCoordinates: mockFit,
      getMapBoundaries: () => mockBounds(),
      takeSnapshot: (o: { format: string }) => mockSnap(o),
    }));
    mockReady = props.onMapReady;
    if (props.mapType) mockMapTypes.push(props.mapType);
    return null;
  });
  return { MAPS_AVAILABLE: true, RNMaps: { default: MapView, PROVIDER_DEFAULT: undefined } };
});


const coords = [{ latitude: 47.1, longitude: 8.5 }, { latitude: 47.11, longitude: 8.51 }];
const padding = { top: 67, right: 25, bottom: 217, left: 25 };

describe.each(['ios', 'android'] as const)('MapSnapshot auf %s', os => {
  const original = Platform.OS;
  let ratio: jest.SpyInstance;
  beforeEach(() => {
    jest.useFakeTimers();
    mockFit.mockClear();
    mockReady = undefined;
    Platform.OS = os;
    ratio = jest.spyOn(PixelRatio, 'get').mockReturnValue(2.625);
  });
  afterEach(() => {
    Platform.OS = original;
    ratio.mockRestore();
    jest.useRealTimers();
  });

  it('gibt den Rand unverändert in Punkten weiter', () => {
    let r!: ReactTestRenderer;
    act(() => { r = TestRenderer.create(<MapSnapshot coords={coords} width={300} height={533} padding={padding} onResult={() => {}} />); });
    expect(mockReady).toBeDefined();
    act(() => { mockReady?.(); });
    expect(mockFit).toHaveBeenCalledTimes(1);
    expect(mockFit.mock.calls[0][1]).toEqual({ edgePadding: padding, animated: false });
    const p = mockFit.mock.calls[0][1].edgePadding;
    expect(p.top + p.bottom).toBeLessThan(533);
    expect(p.left + p.right).toBeLessThan(300);
    act(() => r.unmount());
  });
});

describe('MapSnapshot: leere Karte', () => {
  const original = Platform.OS;
  beforeEach(() => {
    jest.useFakeTimers();
    Platform.OS = 'ios';
    mockMapTypes = [];
    mockBounds.mockImplementation(async () => ({ northEast: { latitude: 47.2, longitude: 8.6 }, southWest: { latitude: 47.0, longitude: 8.4 } }));
  });
  afterEach(() => {
    Platform.OS = original;
    mockSnap.mockReset();
    mockSnap.mockImplementation(async () => '');
    mockBounds.mockReset();
    mockBounds.mockImplementation(async () => null);
    jest.useRealTimers();
  });

  const flush = async (ms: number) => { await act(async () => { jest.advanceTimersByTime(ms); }); for (let i = 0; i < 6; i++) await act(async () => { await Promise.resolve(); }); };

  it('versucht bei leerem Bild erneut und dann die nächste Kartenart; alles leer → null', async () => {
    // 1×1-PNG in Dunkelblau = leer
    const blank = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNQMK8GAAFNANPOJmXsAAAAAElFTkSuQmCC';
    mockSnap.mockImplementation(async (o: { format: string }) => (o.format === 'png' ? blank : '/9j/AAA'));
    const results: unknown[] = [];
    let r!: ReactTestRenderer;
    act(() => { r = TestRenderer.create(<MapSnapshot coords={coords} width={300} height={533} padding={padding} onResult={x => results.push(x)} />); });
    act(() => { mockReady?.(); });
    for (let i = 0; i < 8; i++) await flush(2600);
    expect(results).toEqual([null]);
    expect(new Set(mockMapTypes)).toEqual(new Set(['hybrid', 'standard', 'mutedStandard']));
    act(() => r.unmount());
  });

  it('echte Karte wird übernommen', async () => {
    mockSnap.mockImplementation(async (o: { format: string }) => (o.format === 'png' ? '' : '/9j/AAA'));
    const results: { uri: string }[] = [];
    let r!: ReactTestRenderer;
    act(() => { r = TestRenderer.create(<MapSnapshot coords={coords} width={300} height={533} padding={padding} onResult={x => results.push(x as { uri: string })} />); });
    act(() => { mockReady?.(); });
    await flush(1700);
    expect(results).toHaveLength(1);
    expect(results[0].uri).toBe('data:image/jpeg;base64,/9j/AAA');
    act(() => r.unmount());
  });
});
