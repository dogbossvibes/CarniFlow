import { forwardRef, useImperativeHandle } from 'react';
import { PixelRatio, Platform } from 'react-native';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { MapSnapshot } from '../share/MapSnapshot';

// Der Rand für fitToCoordinates geht in Punkten an react-native-maps. Die Bibliothek rechnet
// auf Android selbst in Pixel um; ein zweiter Faktor im App-Code macht den Rand grösser als
// die Karte (Befund Review Charge 43).
const mockFit = jest.fn();
let mockReady: (() => void) | undefined;

jest.mock('@/components/tracking/TrackMap', () => {
  const React = jest.requireActual('react') as { forwardRef: typeof forwardRef; useImperativeHandle: typeof useImperativeHandle };
  const MapView = React.forwardRef(function MockMapView(props: { onMapReady?: () => void }, ref) {
    React.useImperativeHandle(ref, () => ({
      fitToCoordinates: mockFit,
      getMapBoundaries: async () => null,
      takeSnapshot: async () => '',
    }));
    mockReady = props.onMapReady;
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
