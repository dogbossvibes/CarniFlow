import { forwardRef, useImperativeHandle } from 'react';
import { PixelRatio, Platform } from 'react-native';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { MapSnapshot } from '../share/MapSnapshot';

// Der Rand für fitToCoordinates geht in Punkten an react-native-maps. Die Bibliothek rechnet
// auf Android selbst in Pixel um; ein zweiter Faktor im App-Code macht den Rand grösser als
// die Karte (Befund Review Charge 43).
const mockFit = jest.fn();
let mockReady: (() => void) | undefined;
const mockSnap = jest.fn(async (_o: { format: string; region?: unknown }) => '');
const mockBounds = jest.fn(async () => null as unknown);
let mockMapTypes: string[] = [];
const mockCapture = jest.fn();
jest.mock('@/lib/monitoring', () => ({ captureError: (...a: unknown[]) => mockCapture(...a) }));

jest.mock('@/components/tracking/TrackMap', () => {
  const React = jest.requireActual('react') as { forwardRef: typeof forwardRef; useImperativeHandle: typeof useImperativeHandle };
  const MapView = React.forwardRef(function MockMapView(props: { onMapReady?: () => void; mapType?: string }, ref) {
    React.useImperativeHandle(ref, () => ({
      fitToCoordinates: mockFit,
      getMapBoundaries: () => mockBounds(),
      takeSnapshot: (o: { format: string; region?: unknown }) => mockSnap(o),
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

  const fit = {
    bounds: { north: 47.2, south: 47.0, east: 8.6, west: 8.4 },
    region: { latitude: 47.1, longitude: 8.5, latitudeDelta: 0.2, longitudeDelta: 0.2 },
  };

  it('iOS mit eigenem Ausschnitt: fotografiert genau diese Region, ohne fitToCoordinates; Zeilenumbrüche raus', async () => {
    mockFit.mockClear();
    mockSnap.mockImplementation(async (o: { format: string }) => (o.format === 'png' ? '' : '/9j/\r\nAAA'));
    const results: { uri: string; bounds: unknown }[] = [];
    let r!: ReactTestRenderer;
    act(() => { r = TestRenderer.create(<MapSnapshot coords={coords} width={300} height={533} padding={padding} fit={fit} onResult={x => results.push(x as { uri: string; bounds: unknown })} />); });
    act(() => { mockReady?.(); });
    await flush(1700);
    expect(mockFit).not.toHaveBeenCalled();
    expect(mockBounds).not.toHaveBeenCalled();
    expect(mockSnap.mock.calls.every(c => (c[0] as { region?: unknown }).region === fit.region)).toBe(true);
    expect(results).toEqual([{ uri: 'data:image/jpeg;base64,/9j/AAA', bounds: fit.bounds }]);
    act(() => r.unmount());
  });

  it('Luftbild fast einfarbig mit Beschriftung gilt als leer → Standardkarte, Meldung ans Ausweichen', async () => {
    mockCapture.mockClear();
    // 10×10 Dunkelblau mit 1 hellem Pixel (Beschriftung): 99 % einer Farbe.
    const { deflateSync } = jest.requireActual('zlib') as typeof import('zlib');
    const row = (y: number) => [0, ...Array.from({ length: 10 }, (_, x) => (x === 3 && y === 4 ? [240, 240, 240] : [32, 55, 123])).flat()];
    const raw = Buffer.from(Array.from({ length: 10 }, (_, y) => row(y)).flat());
    const chunk = (type: string, data: Buffer) => {
      const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
      return Buffer.concat([len, Buffer.from(type), data, Buffer.alloc(4)]);
    };
    const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(10, 0); ihdr.writeUInt32BE(10, 4); ihdr[8] = 8; ihdr[9] = 2;
    const navy = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]).toString('base64');
    let call = 0;
    mockSnap.mockImplementation(async (o: { format: string }) => {
      if (o.format !== 'png') return '/9j/AAA';
      call += 1;
      return call <= 2 ? navy : '';   // Luftbild zweimal leer, Standardkarte echt
    });
    const results: unknown[] = [];
    let r!: ReactTestRenderer;
    act(() => { r = TestRenderer.create(<MapSnapshot coords={coords} width={300} height={533} padding={padding} fit={fit} onResult={x => results.push(x)} />); });
    act(() => { mockReady?.(); });
    for (let i = 0; i < 4; i++) await flush(2600);
    expect(results).toHaveLength(1);
    expect(mockMapTypes).toContain('standard');
    expect(mockCapture).toHaveBeenCalledWith(expect.any(Error), expect.objectContaining({ scope: 'zughund-share-map-fallback', used: 'standard' }));
    act(() => r.unmount());
  });
});
